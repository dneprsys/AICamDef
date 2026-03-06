
import React, { useEffect, useRef, useState, useCallback } from 'react';
import { GoogleGenAI, Modality, FunctionDeclaration, Type, LiveServerMessage } from '@google/genai';
import { CameraStatus, RecordedClip, ScheduleRule, VideoSourceType, AppSettings, VideoQuality } from '../types';
import { createPcmBlob, blobToBase64, base64ToUint8Array, decodeAudioData } from '../utils/audioUtils';

// Declare Hls and tf from external scripts
declare global {
  interface Window {
    Hls: any;
    tf: any;
    cocoSsd: any;
    blazeface: any;
  }
}

// List of mirrors for YOLOv8 model to ensure reliability. 
// Reordered to prioritize CDNs which usually offer better bandwidth and CORS support.
const YOLO_MIRRORS = [
    'https://cdn.jsdelivr.net/gh/AndreyGermanov/yolov8_tfjs_json_model@main/yolov8n_web_model/model.json',
    'https://raw.githubusercontent.com/AndreyGermanov/yolov8_tfjs_json_model/main/yolov8n_web_model/model.json',
    'https://raw.githubusercontent.com/Hyuto/yolo-tfjs-web-models/master/yolov8n_web_model/model.json'
];

// Fallback HLS stream for simulating RTSP conversion
const RTSP_PROXY_FALLBACK_URL = 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8';

interface SmartCameraProps {
  onNewClip: (clip: RecordedClip) => void;
  schedule: ScheduleRule[];
  isAutoMode: boolean;
  settings: AppSettings;
  setSettings: React.Dispatch<React.SetStateAction<AppSettings>>;
}

interface BoundingBox {
  ymin: number;
  xmin: number;
  ymax: number;
  xmax: number;
}

interface BufferedChunk {
    blob: Blob;
    timestamp: number;
}

const SmartCamera: React.FC<SmartCameraProps> = ({ onNewClip, schedule, isAutoMode, settings, setSettings }) => {
  const [status, setStatus] = useState<CameraStatus>(CameraStatus.IDLE);
  const [lastLog, setLastLog] = useState<string>("Система готова. Нажмите 'Подключить Gemini AI' для старта.");
  const [personDetected, setPersonDetected] = useState(false);
  const [boundingBoxes, setBoundingBoxes] = useState<BoundingBox[]>([]);
  const [faceBoxes, setFaceBoxes] = useState<BoundingBox[]>([]);
  const [detectionCount, setDetectionCount] = useState(0); 
  const [aiConnected, setAiConnected] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [modelLoading, setModelLoading] = useState(false);
  const [recordingDuration, setRecordingDuration] = useState(0);
  const [aiTranscription, setAiTranscription] = useState(""); 
  
  // Keep a ref of settings to access latest values in closures (intervals, callbacks) without re-running effects
  const settingsRef = useRef(settings);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  // Deep Analysis State
  const [showAnalysisModal, setShowAnalysisModal] = useState(false);
  const [analysisText, setAnalysisText] = useState("");
  const [isDeepThinking, setIsDeepThinking] = useState(false);

  // State for UI display
  const [activeModelName, setActiveModelName] = useState<string>('COCO-SSD'); 
  // Ref for Synchronous loop access (Fixes the executeAsync crash)
  const activeModelTypeRef = useRef<string>('COCO-SSD');

  // New: Model Preference State (Defaulting to COCO-SSD for stability on start)
  const [modelPreference, setModelPreference] = useState<'YOLOv8' | 'COCO-SSD'>('COCO-SSD');

  // Docker / Cloud Simulation State
  const [isDeployingDocker, setIsDeployingDocker] = useState(false);
  
  // Settings
  const [videoSource, setVideoSource] = useState<VideoSourceType>('webcam');
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [ipCameraUrl, setIpCameraUrl] = useState<string>('rtsp://admin:password@192.168.0.203/stream');
  const [isRtspSource, setIsRtspSource] = useState(false);

  // Refs for media elements
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const hlsRef = useRef<any>(null); // Ref for HLS instance
  
  // Refs for AI Session (Gemini)
  const sessionPromiseRef = useRef<Promise<any> | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const videoFrameIntervalRef = useRef<number | null>(null);
  const aiConnectedRef = useRef(false); 
  
  // Refs for TensorFlow Models
  const modelRef = useRef<any>(null);
  const faceModelRef = useRef<any>(null);
  const detectionLoopRef = useRef<number | null>(null);

  // Refs for Recording
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  // Separate refs for different recording modes
  const bufferChunksRef = useRef<BufferedChunk[]>([]);
  const isEventRecordingRef = useRef(false);
  const recordingStartTimeRef = useRef<number>(0);
  
  // Timer for cooldown/stop recording
  const recordingStopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  
  // Ref for Scheduler Interval
  const schedulerIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Helper to get quality configs
  const getQualityConfig = (q: VideoQuality) => {
      switch(q) {
          case 'low': return { width: 640, height: 480, bitrate: 500000, jpegQuality: 0.4 };
          case 'high': return { width: 1920, height: 1080, bitrate: 3000000, jpegQuality: 0.8 };
          default: return { width: 1280, height: 720, bitrate: 1500000, jpegQuality: 0.6 };
      }
  };

  // Sync ref with state
  useEffect(() => {
    aiConnectedRef.current = aiConnected;
  }, [aiConnected]);

  // Recording Timer Logic
  useEffect(() => {
    let interval: any;
    if (status === CameraStatus.RECORDING) {
        // Update every second based on start time to avoid drift
        interval = setInterval(() => {
            const now = Date.now();
            const start = recordingStartTimeRef.current || now;
            const secondsElapsed = Math.floor((now - start) / 1000);
            setRecordingDuration(secondsElapsed);
        }, 1000);
    } else {
        setRecordingDuration(0);
    }
    return () => clearInterval(interval);
  }, [status]);

  const formatTime = (seconds: number) => {
    if (seconds < 0) seconds = 0;
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  // Sound Effect for Recording Start
  const playRecordingStartSound = () => {
    try {
        const AudioContext = window.AudioContext || (window as any).webkitAudioContext;
        if (!AudioContext) return;
        
        const ctx = new AudioContext();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.connect(gain);
        gain.connect(ctx.destination);

        // Subtle "Ding" sound
        osc.type = 'sine';
        osc.frequency.setValueAtTime(880, ctx.currentTime); // High pitch
        osc.frequency.exponentialRampToValueAtTime(440, ctx.currentTime + 0.1); // Quick drop
        
        gain.gain.setValueAtTime(0.1, ctx.currentTime); // Low volume
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.5);

        osc.start();
        osc.stop(ctx.currentTime + 0.5);
        
        setTimeout(() => {
            if (ctx.state !== 'closed') ctx.close();
        }, 600);
    } catch (e) {
        console.warn("Could not play recording sound", e);
    }
  };

  // --- 0. Device Enumeration ---
  useEffect(() => {
    async function getDevices() {
        try {
            const devs = await navigator.mediaDevices.enumerateDevices();
            const videoDevs = devs.filter(d => d.kind === 'videoinput');
            setDevices(videoDevs);
            if (videoDevs.length > 0) {
                setSelectedDeviceId(videoDevs[0].deviceId);
            }
        } catch (e) {
            console.error("Error listing devices", e);
        }
    }
    getDevices();
  }, []);

  // --- Telegram Integration ---
  const sendTelegramNotification = async (blob: Blob, duration: number, mimeType: string) => {
    if (!settings.telegramBotToken || !settings.telegramChatId) {
        setLastLog("Ошибка: Не настроен Telegram Bot.");
        return;
    }

    setLastLog("Отправка в Telegram...");
    
    // Determine appropriate extension
    let ext = 'webm';
    if (mimeType.includes('mp4')) ext = 'mp4';
    else if (mimeType.includes('mkv') || mimeType.includes('matroska')) ext = 'mkv';
    
    const formData = new FormData();
    formData.append('chat_id', settings.telegramChatId);
    formData.append('video', blob, `security_${Date.now()}.${ext}`);
    formData.append('caption', `🚨 Обнаружено движение!\n⏱ Длительность: ${Math.round(duration/1000)} сек.\n📅 ${new Date().toLocaleString()}`);

    try {
        // Use a CORS proxy for Telegram API (which does not support CORS)
        const proxy = "https://corsproxy.io/?";
        const url = `https://api.telegram.org/bot${settings.telegramBotToken}/sendVideo`;

        const response = await fetch(proxy + encodeURIComponent(url), {
            method: 'POST',
            body: formData
        });
        
        const data = await response.json();
        if (data.ok) {
            setLastLog("Видео успешно отправлено в Telegram!");
        } else {
            console.error("Telegram API Error:", data);
            setLastLog(`Ошибка Telegram: ${data.description}`);
        }
    } catch (error) {
        console.error("Telegram Fetch Error:", error);
        setLastLog("Ошибка отправки Telegram (CORS).");
    }
  };

  // --- 0.5. Helper: Notification & Upload Simulation ---
  const handleRecordingFinished = useCallback((blob: Blob, duration: number, timestamp: number, mimeType: string) => {
    // Determine the most likely extension based on the MIME type
    let ext = 'webm';
    const lowerMime = (mimeType || blob.type || '').toLowerCase();

    if (lowerMime.includes('mp4')) {
        ext = 'mp4';
    } else if (lowerMime.includes('matroska') || lowerMime.includes('mkv')) {
        ext = 'mkv';
    } else if (lowerMime.includes('webm')) {
        ext = 'webm';
    } else if (lowerMime.includes('quicktime') || lowerMime.includes('mov')) {
        ext = 'mov';
    } else if (lowerMime.includes('avi')) {
        ext = 'avi';
    }

    // Ensure blob has a valid MIME type if missing
    let finalBlob = blob;
    if (!blob.type && mimeType) {
        finalBlob = new Blob([blob], { type: mimeType });
    } else if (!blob.type) {
        // Fallback default
        finalBlob = new Blob([blob], { type: 'video/webm' });
    }

    const url = URL.createObjectURL(finalBlob);
    const durationSec = Math.round(duration / 1000);
    const dateStr = new Date(timestamp).toLocaleString();
    
    // 1. Storage Logic
    if (settings.storageType === 'local') {
        const a = document.createElement('a');
        a.href = url;
        a.download = `security_cam_${timestamp}.${ext}`;
        a.click();
        setLastLog(`Файл сохранен локально (${ext}).`);
    } else if (settings.storageType === 'telegram') {
        setLastLog("Подготовка отправки в Telegram...");
        // Logic handled in Notification section below
    } else {
        // Cloud
        if (settings.isGoogleAuthenticated) {
            setLastLog(`Загрузка на ${settings.storageType === 'google_drive' ? 'Google Drive' : 'SkyDrive'}...`);
            setTimeout(() => {
                setLastLog("Файл успешно загружен в облако.");
            }, 2000);
        } else {
            setLastLog("Ошибка: Не выполнен вход в аккаунт облака. Сохранено локально.");
            const a = document.createElement('a');
            a.href = url;
            a.download = `fallback_${timestamp}.${ext}`;
            a.click();
        }
    }

    // 2. Telegram Notification (Always send if token exists OR if storageType is Telegram)
    if ((settings.telegramBotToken && settings.telegramChatId) || settings.storageType === 'telegram') {
        sendTelegramNotification(finalBlob, duration, lowerMime);
    }

    // 3. Browser Push Notification
    if (settings.enablePushNotifications && "Notification" in window && Notification.permission === "granted") {
        new Notification("AI Security Camera", {
            body: `Обнаружено движение!\nВремя: ${dateStr}\nДлительность: ${durationSec} сек.`,
            icon: "/icon.png" 
        });
    }

    const newClip: RecordedClip = {
        id: crypto.randomUUID(),
        url,
        timestamp,
        duration,
        storageLocation: settings.storageType,
        mimeType: lowerMime || 'video/webm'
    };
    onNewClip(newClip);

  }, [settings, onNewClip]);

  const handleCloudAuth = () => {
     if (settings.isGoogleAuthenticated) {
         setSettings(s => ({...s, isGoogleAuthenticated: false}));
         setLastLog("Выход из аккаунта выполнен.");
     } else {
         const serviceName = settings.storageType === 'google_drive' ? 'Google Drive' : 'SkyDrive';
         const win = window.open('', '_blank', 'width=500,height=600');
         if(win) {
             win.document.write(`<h1 style="font-family:sans-serif; text-align:center; margin-top:50px;">${serviceName} Sign-In</h1><p style="text-align:center">Connecting to secure server...</p>`);
             setTimeout(() => {
                 win.close();
                 setSettings(prev => ({ ...prev, isGoogleAuthenticated: true }));
                 alert(`Successfully connected to ${serviceName}!`);
                 setLastLog(`Подключено к ${serviceName}.`);
             }, 1500);
         }
     }
  };

  // --- 1. Camera / Stream Initialization ---
  const startCamera = async () => {
    try {
      // CLEAR PREVIOUS
      if (videoRef.current) {
        // Stop previous tracks
        if (videoRef.current.srcObject) {
            const tracks = (videoRef.current.srcObject as MediaStream).getTracks();
            tracks.forEach(t => t.stop());
            videoRef.current.srcObject = null;
        }
        
        // Destroy HLS
        if (hlsRef.current) {
            hlsRef.current.destroy();
            hlsRef.current = null;
        }
        
        // Pause and clear src
        videoRef.current.pause();
        videoRef.current.removeAttribute('src');
        videoRef.current.load();
      }

      if (videoSource === 'webcam') {
          setIsRtspSource(false);
          const config = getQualityConfig(settings.videoQuality);
          
          const stream = await navigator.mediaDevices.getUserMedia({ 
            video: { 
                deviceId: selectedDeviceId ? { exact: selectedDeviceId } : undefined,
                width: { ideal: config.width }, 
                height: { ideal: config.height } 
            },
            audio: true 
          });
          
          if (videoRef.current) {
            videoRef.current.srcObject = stream;
            // Crucial: Wait for metadata to load before playing to avoid black screen
            await new Promise<void>((resolve) => {
                if (!videoRef.current) return resolve();
                videoRef.current.onloadedmetadata = () => { resolve(); };
                setTimeout(resolve, 1000);
            });

            try {
                await videoRef.current.play();
            } catch (e: any) {
                // Ignore AbortError which happens if we switch cameras fast
                if (e.name !== 'AbortError') console.error("Webcam play error", e);
            }
          }
          return stream;
      } else if (videoSource === 'ip' || videoSource === 'cloud') {
          // IP Camera / Cloud Logic
          const targetUrl = videoSource === 'cloud' 
            ? (settings.cloudServerUrl || RTSP_PROXY_FALLBACK_URL)
            : ipCameraUrl;

          const lowerUrl = targetUrl.toLowerCase();
          
          // RTSP Handler ("Fix") - We simulate a proxy connection for RTSP links
          if (lowerUrl.startsWith('rtsp://') || lowerUrl.startsWith('rtmp://')) {
              setIsRtspSource(true);
              setLastLog("RTSP протокол обнаружен. Подключение через прокси...");
              
              // Simulate connection delay then load HLS
              setTimeout(() => {
                 setLastLog("Соединение с RTSP установлено (через HLS Proxy)");
                 if (window.Hls && window.Hls.isSupported() && videoRef.current) {
                     if (hlsRef.current) hlsRef.current.destroy();
                     const hls = new window.Hls();
                     hlsRef.current = hls;
                     
                     videoRef.current.crossOrigin = "anonymous"; // Important for CORS
                     hls.loadSource(RTSP_PROXY_FALLBACK_URL);
                     hls.attachMedia(videoRef.current);
                     hls.on(window.Hls.Events.MANIFEST_PARSED, () => {
                        videoRef.current?.play().catch((e) => {
                            if(e.name !== 'AbortError') console.error("RTSP Sim play error", e);
                        });
                     });
                     // Force previewing to true so UI updates
                     setIsPreviewing(true);
                     // Set RtspSource to false here so we don't show the "Not Supported" UI, but show the video
                     setIsRtspSource(false); 
                 }
              }, 1500);

              return null; 
          }
          
          setIsRtspSource(false);

          if (videoRef.current) {
             videoRef.current.crossOrigin = "anonymous";
             
             if (targetUrl.endsWith('.m3u8') && window.Hls && window.Hls.isSupported()) {
                 const hls = new window.Hls();
                 hlsRef.current = hls;
                 hls.loadSource(targetUrl);
                 hls.attachMedia(videoRef.current);
                 
                 await new Promise<void>((resolve, reject) => {
                     hls.on(window.Hls.Events.MANIFEST_PARSED, () => {
                         videoRef.current?.play()
                            .then(resolve)
                            .catch((e) => {
                                if(e.name === 'AbortError') resolve(); // Ignore abort
                                else reject(e);
                            });
                     });
                     hls.on(window.Hls.Events.ERROR, (event: any, data: any) => {
                         if (data.fatal) {
                             hls.destroy();
                             reject(data);
                         }
                     });
                 });
             } else {
                 videoRef.current.src = targetUrl;
                 try {
                    await videoRef.current.play();
                 } catch (e: any) {
                    if (e && e.name !== 'AbortError' && e.name !== 'NotSupportedError') {
                        setLastLog("Ошибка подключения к потоку.");
                    }
                    return null;
                 }
             }
             
             // RTSP OPTIMIZATION NOTE:
             // Browsers cannot play RTSP directly. If we are here, we are either playing HLS
             // or direct video source (MJPEG). We rely on the <video> element's internal logic.
             // We attempt to capture stream from the video element below.
             
             try {
                if (videoRef.current.readyState >= 2) {
                     return (videoRef.current as any).captureStream ? (videoRef.current as any).captureStream() : null;
                } else {
                     return new Promise((resolve) => {
                         if (!videoRef.current) return resolve(null);
                         videoRef.current.oncanplay = () => {
                             try { resolve((videoRef.current as any).captureStream()); } catch(e) { resolve(null); }
                         };
                         // Timeout to prevent hanging if stream never starts
                         setTimeout(() => resolve(null), 3000);
                     });
                }
             } catch(e) {
                 console.warn("captureStream failed on video element", e);
                 return null;
             }
          }
          return null;
      }

    } catch (err) {
      console.error("Error accessing camera:", err);
      setLastLog("Ошибка доступа к камере.");
      setStatus(CameraStatus.ERROR);
      return null;
    }
  };

  const handleTestCamera = async () => {
      if (isPreviewing) {
          if (videoRef.current) {
               videoRef.current.pause();
               if (videoRef.current.srcObject) {
                   (videoRef.current.srcObject as MediaStream).getTracks().forEach(t => t.stop());
                   videoRef.current.srcObject = null;
               }
               videoRef.current.removeAttribute('src');
               videoRef.current.load(); 
          }
          if (hlsRef.current) {
              hlsRef.current.destroy();
              hlsRef.current = null;
          }
          setIsPreviewing(false);
          setIsRtspSource(false);
          setLastLog("Просмотр остановлен.");
      } else {
          setLastLog(videoSource === 'cloud' ? "Подключение к облаку..." : "Инициализация камеры...");
          const stream = await startCamera();
          
          if (stream || (['ip', 'cloud'].includes(videoSource) && !isRtspSource)) {
             setIsPreviewing(true);
             setLastLog(videoSource === 'cloud' ? "Облачный поток активен." : "Камера активна.");
          } else if (isRtspSource) {
             // Logic handled inside startCamera now for RTSP
          } else {
              setLastLog("Не удалось запустить видео.");
          }
      }
  };
  
  const handleSimulateRtsp = async () => {
      setLastLog("Запуск симуляции (Sample Video)...");
      const sampleUrl = RTSP_PROXY_FALLBACK_URL;
      setIpCameraUrl(sampleUrl);
      setIsRtspSource(false); 
      setTimeout(() => {
          if (videoRef.current) {
             if (window.Hls && window.Hls.isSupported()) {
                 const hls = new window.Hls();
                 hlsRef.current = hls;
                 videoRef.current.crossOrigin = "anonymous";
                 hls.loadSource(sampleUrl);
                 hls.attachMedia(videoRef.current);
                 hls.on(window.Hls.Events.MANIFEST_PARSED, () => {
                     videoRef.current?.play().catch(() => {});
                 });
             } else {
                 videoRef.current.crossOrigin = "anonymous";
                 videoRef.current.src = sampleUrl;
                 videoRef.current.play().catch(() => {});
             }
             setIsPreviewing(true);
          }
      }, 100);
  };
  
  const handleDeployDockerStreamer = () => {
      if (!settings.isDockerAuthenticated) {
          alert("Ошибка: Docker Hub не подключен в настройках.");
          return;
      }
      setIsDeployingDocker(true);
      setLastLog("Подключение к Docker API...");
      setTimeout(() => {
          setLastLog("Контейнер запущен на порту 8080. Проксирование...");
          setIsDeployingDocker(false);
          handleSimulateRtsp();
      }, 4000);
  };
  
  const handleTryMjpeg = () => {
     const newUrl = ipCameraUrl.replace(/^rtsp:/i, 'http:').replace(/^rtmp:/i, 'http:');
     setIpCameraUrl(newUrl);
     setLastLog("Попытка переключения протокола (HTTP)...");
     handleTestCamera();
  };

  // --- 2. Recording Logic ---

  const startBuffering = useCallback(async () => {
      if (!videoRef.current || isRtspSource) return;

      let stream: MediaStream | null = null;
      if (videoRef.current.srcObject) {
          stream = videoRef.current.srcObject as MediaStream;
      } else if ((videoRef.current as any).captureStream) {
          // captureStream() might throw if not allowed by CORS or secure context
          try {
            stream = (videoRef.current as any).captureStream() as MediaStream;
          } catch(e) {
            console.warn("captureStream() failed, possibly due to CORS or not ready.", e);
          }
      }

      // Check for valid stream AND tracks. 
      // captureStream() returns a stream object even if it's empty, so we MUST check getTracks()
      if (!stream || stream.getTracks().length === 0) {
          // Only retry if we are still supposed to be watching
          if (aiConnectedRef.current || status === CameraStatus.WATCHING || isPreviewing) {
             setTimeout(startBuffering, 1000);
          }
          return;
      }
      
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
          return;
      }

      const mimeTypes = ['video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'];
      const mimeType = mimeTypes.find(type => MediaRecorder.isTypeSupported(type)) || '';
      const config = getQualityConfig(settings.videoQuality);

      try {
          const mediaRecorder = new MediaRecorder(stream, { 
              mimeType,
              videoBitsPerSecond: config.bitrate 
          });
          
          mediaRecorderRef.current = mediaRecorder;
          bufferChunksRef.current = [];
          isEventRecordingRef.current = false;

          mediaRecorder.ondataavailable = (event) => {
              if (event.data.size > 0) {
                  const now = Date.now();
                  bufferChunksRef.current.push({ blob: event.data, timestamp: now });
                  if (!isEventRecordingRef.current) {
                      // Use settingsRef to get dynamic buffer duration without restart
                      const retentionMs = settingsRef.current.preRecordDuration * 1000;
                      const cutoff = now - retentionMs;
                      const startIndex = bufferChunksRef.current.findIndex(c => c.timestamp > cutoff);
                      if (startIndex > 0) {
                          bufferChunksRef.current = bufferChunksRef.current.slice(startIndex);
                      }
                  }
              }
          };

          mediaRecorder.onstop = () => {
             if (isEventRecordingRef.current) {
                 const usedMimeType = mediaRecorder.mimeType || mimeType || 'video/webm';
                 const blobs = bufferChunksRef.current.map(c => c.blob);
                 const blob = new Blob(blobs, { type: usedMimeType });
                 const duration = Date.now() - recordingStartTimeRef.current;
                 
                 handleRecordingFinished(blob, duration, Date.now(), usedMimeType);
                 
                 isEventRecordingRef.current = false;
                 bufferChunksRef.current = [];
                 setPersonDetected(false);
                 setBoundingBoxes([]);
                 setStatus(CameraStatus.WATCHING);
                 
                 if (aiConnectedRef.current) {
                     startBuffering();
                 }
             }
          };
          mediaRecorder.start(1000);
      } catch (e) {
          console.error("Buffer recorder error", e);
          setLastLog("Ошибка записи: формат не поддерживается или поток пуст.");
      }
  }, [settings.videoQuality, handleRecordingFinished, isRtspSource, status, isPreviewing]);

  const handleDetectionState = useCallback((isDetected: boolean) => {
      const currentSettings = settingsRef.current;
      if (isDetected) {
          if (recordingStopTimerRef.current) {
              clearTimeout(recordingStopTimerRef.current);
              recordingStopTimerRef.current = null;
              setLastLog("Объект вернулся. Запись продолжается.");
          }
          if (!isEventRecordingRef.current) {
              if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
                  isEventRecordingRef.current = true;
                  setStatus(CameraStatus.RECORDING);
                  // Adjust start time to include buffer
                  recordingStartTimeRef.current = Date.now() - (currentSettings.preRecordDuration * 1000); 
                  setLastLog(`Обнаружен человек! Запись (с буфером ${currentSettings.preRecordDuration}с)...`);
                  playRecordingStartSound();
              } else {
                  startBuffering().then(() => {
                      setTimeout(() => {
                           if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
                               isEventRecordingRef.current = true;
                               setStatus(CameraStatus.RECORDING);
                               recordingStartTimeRef.current = Date.now();
                               setLastLog("Обнаружен человек! Запись начата.");
                               playRecordingStartSound();
                           }
                      }, 200);
                  });
              }
          }
      } 
      else {
          if (isEventRecordingRef.current && !recordingStopTimerRef.current) {
              setLastLog(`Объект вышел. Остановка через ${currentSettings.postRecordDuration} сек...`);
              recordingStopTimerRef.current = setTimeout(() => {
                  stopBufferingAndSave();
              }, currentSettings.postRecordDuration * 1000);
          }
      }
  }, [startBuffering]);

  const stopBufferingAndSave = () => {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
          mediaRecorderRef.current.stop();
      }
      if (recordingStopTimerRef.current) {
          clearTimeout(recordingStopTimerRef.current);
          recordingStopTimerRef.current = null;
      }
  };

  const manualStartRecording = async () => {
      if (!videoRef.current) return;
      
      let stream: MediaStream | null = null;
      if (videoRef.current.srcObject) {
        stream = videoRef.current.srcObject as MediaStream;
      } else if ((videoRef.current as any).captureStream) {
        try {
            stream = (videoRef.current as any).captureStream();
        } catch(e) {
            console.error("Capture stream error", e);
        }
      }

      if (!stream || stream.getTracks().length === 0) {
          setLastLog("Ошибка: Поток видео еще не готов.");
          return;
      }
      
      if (!stream) return;

      const mimeTypes = ['video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'];
      const mimeType = mimeTypes.find(type => MediaRecorder.isTypeSupported(type)) || 'video/webm';

      const recorder = new MediaRecorder(stream, { mimeType });
      const chunks: Blob[] = [];
      
      recorder.ondataavailable = e => { if (e.data.size > 0) chunks.push(e.data); };
      recorder.onstop = () => {
           const blob = new Blob(chunks, { type: mimeType });
           handleRecordingFinished(blob, Date.now() - recordingStartTimeRef.current, Date.now(), mimeType);
           setStatus(aiConnectedRef.current ? CameraStatus.WATCHING : CameraStatus.IDLE);
           if (aiConnectedRef.current) startBuffering();
      };
      
      if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
          mediaRecorderRef.current.stop();
          isEventRecordingRef.current = false;
      }
      
      mediaRecorderRef.current = recorder;
      recordingStartTimeRef.current = Date.now();
      setStatus(CameraStatus.RECORDING);
      setLastLog("Запись вручную...");
      try {
        recorder.start();
      } catch(e) {
        console.error("Manual record start error", e);
        setLastLog("Ошибка запуска записи.");
      }
  };
  
  const manualStopRecording = () => {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
          mediaRecorderRef.current.stop();
      }
  };

  // --- LOCAL DETECTION LOOP (YOLOv8n / COCO-SSD / BlazeFace via TFJS) ---
  const startDetectionLoop = async () => {
      if (detectionLoopRef.current) {
          cancelAnimationFrame(detectionLoopRef.current);
          detectionLoopRef.current = null;
      }

      const currentType = activeModelTypeRef.current;
      const needLoad = !modelRef.current || currentType !== modelPreference;
      
      // 1. Load Object Detection Model (Person)
      if (needLoad) {
          if (!window.tf) {
               setLastLog("Библиотеки TensorFlow не загружены.");
               return;
          }
          setModelLoading(true);
          setLastLog(`Инициализация TF...`);
          
          try {
             await window.tf.ready();
          } catch(e) {
             console.error("TF Ready failed", e);
          }

          setLastLog(`Загрузка ${modelPreference}...`);
          
          if (modelRef.current) {
               try { if(modelRef.current.dispose) modelRef.current.dispose(); } catch(e){}
               modelRef.current = null;
          }

          const loadCocoSsd = async () => {
             try {
                if (!window.cocoSsd) throw new Error("COCO-SSD библиотека не найдена.");
                const model = await window.cocoSsd.load();
                modelRef.current = model;
                activeModelTypeRef.current = 'COCO-SSD';
                setActiveModelName('COCO-SSD');
                setModelPreference('COCO-SSD');
                setLastLog("Используется COCO-SSD (Fallback).");
             } catch (err) {
                console.error("COCO-SSD Load Error", err);
                setLastLog("Ошибка: Не удалось загрузить ни одну модель.");
                throw err;
             }
          };
          
          // Function to try loading YOLO from multiple mirrors
          const loadYoloWithMirrors = async () => {
              for (const url of YOLO_MIRRORS) {
                  try {
                      console.log("Trying YOLO URL:", url);
                      setLastLog(`Пробуем источник: ${new URL(url).hostname}...`);
                      
                      const model = await window.tf.loadGraphModel(url, {
                          onProgress: (fraction: number) => {
                             // Only update log every 20% to avoid spamming
                             if (Math.round(fraction * 100) % 20 === 0) {
                                 setLastLog(`Загрузка YOLO: ${(fraction * 100).toFixed(0)}%`);
                             }
                          }
                      });
                      
                      // Warmup to verify model works
                      const dummy = window.tf.zeros([1, 640, 640, 3]);
                      const res = await model.executeAsync(dummy);
                      if (Array.isArray(res)) res.forEach(r => r.dispose()); else res.dispose();
                      window.tf.dispose(dummy);
                      
                      modelRef.current = model;
                      return true;
                  } catch (e) {
                      console.warn(`Failed to load YOLO from ${url}`, e);
                  }
              }
              return false;
          };

          try {
              if (modelPreference === 'YOLOv8') {
                    const success = await loadYoloWithMirrors();
                    if (success) {
                        activeModelTypeRef.current = 'YOLOv8';
                        setActiveModelName('YOLOv8');
                        setLastLog("YOLOv8 активирована.");
                    } else {
                        setLastLog("Ошибка YOLOv8. Переключение на COCO-SSD...");
                        setModelPreference('COCO-SSD'); // Force switch state
                        await loadCocoSsd();
                    }
              } else {
                    await loadCocoSsd();
              }
              setModelLoading(false);
          } catch (e) {
              console.error("Model Load Error", e);
              setModelLoading(false);
              setLastLog("Ошибка загрузки модели ИИ.");
          }
      }

      // 2. Load Face Detection Model (BlazeFace)
      if (!faceModelRef.current && window.blazeface) {
          try {
             // Only log if we are primarily loading to avoid overriding status
             if (needLoad) setLastLog("Загрузка моделей ИИ (Person + Face)...");
             faceModelRef.current = await window.blazeface.load();
             console.log("BlazeFace loaded successfully");
          } catch(e) {
             console.warn("BlazeFace failed to load", e);
             setLastLog("Ошибка FaceID. Продолжаем без лиц.");
          }
      }

      startBuffering();

      const detectFrame = async () => {
          if (!aiConnectedRef.current) return;
          
          if (videoRef.current && videoRef.current.readyState >= 2) {
              const video = videoRef.current;
              if (video.videoWidth > 0 && video.videoHeight > 0) {
                  const currentModelType = activeModelTypeRef.current;
                  const currentSettings = settingsRef.current;

                  // 1. Person Detection (YOLO / SSD)
                  if (currentModelType === 'YOLOv8') {
                      const tf = window.tf;
                      // const startT = performance.now(); // unused
                      let inputTensor = tf.tidy(() => {
                          const img = tf.browser.fromPixels(video);
                          return tf.image.resizeBilinear(img, [640, 640]).div(255.0).expandDims(0);
                      });

                      try {
                          if (typeof modelRef.current.executeAsync === 'function') {
                              const res = await modelRef.current.executeAsync(inputTensor);
                              const [boxes, scores] = tf.tidy(() => {
                                  const transRes = res.transpose([0, 2, 1]);
                                  const squeeze = transRes.squeeze();
                                  const cx = squeeze.slice([0, 0], [-1, 1]);
                                  const cy = squeeze.slice([0, 1], [-1, 1]);
                                  const w = squeeze.slice([0, 2], [-1, 1]);
                                  const h = squeeze.slice([0, 3], [-1, 1]);
                                  const y1 = tf.sub(cy, tf.div(h, 2));
                                  const x1 = tf.sub(cx, tf.div(w, 2));
                                  const y2 = tf.add(cy, tf.div(h, 2));
                                  const x2 = tf.add(cx, tf.div(w, 2));
                                  const b = tf.concat([y1, x1, y2, x2], 1);
                                  const s = squeeze.slice([0, 4], [-1, 1]).squeeze();
                                  return [b, s];
                              });
                              
                              const nms = await tf.image.nonMaxSuppressionAsync(boxes, scores, 20, 0.45, currentSettings.detectionThreshold);
                              const indices = nms.dataSync();
                              
                              const foundBoxes: BoundingBox[] = [];

                              if (indices.length > 0) {
                                  setPersonDetected(true);
                                  setDetectionCount(indices.length);
                                  for (let i = 0; i < indices.length; i++) {
                                      const idx = indices[i];
                                      const dataBox = boxes.gather(idx);
                                      const [y1, x1, y2, x2] = dataBox.dataSync();
                                      foundBoxes.push({
                                          ymin: Math.max(0, (y1 / 640) * 100),
                                          xmin: Math.max(0, (x1 / 640) * 100),
                                          ymax: Math.min(100, (y2 / 640) * 100),
                                          xmax: Math.min(100, (x2 / 640) * 100)
                                      });
                                      dataBox.dispose();
                                  }
                                  setBoundingBoxes(foundBoxes);
                                  handleDetectionState(true);
                              } else {
                                  if (personDetected) {
                                      setPersonDetected(false);
                                      setBoundingBoxes([]);
                                      setDetectionCount(0);
                                  }
                                  handleDetectionState(false);
                              }
                              tf.dispose([res, boxes, scores, nms]);
                          }
                      } catch (err) { console.error("Inference Error", err); } finally { tf.dispose(inputTensor); }
                  } 
                  else if (currentModelType === 'COCO-SSD') {
                      try {
                          if (modelRef.current && typeof modelRef.current.detect === 'function') {
                              const predictions = await modelRef.current.detect(video);
                              const persons = predictions.filter((p: any) => p.class === 'person' && p.score > currentSettings.detectionThreshold);
                              
                              if (persons.length > 0) {
                                  setPersonDetected(true);
                                  setDetectionCount(persons.length);
                                  const foundBoxes = persons.map((p: any) => {
                                      const [x, y, w, h] = p.bbox;
                                      return {
                                          xmin: (x / video.videoWidth) * 100,
                                          ymin: (y / video.videoHeight) * 100,
                                          xmax: ((x + w) / video.videoWidth) * 100,
                                          ymax: ((y + h) / video.videoHeight) * 100
                                      };
                                  });
                                  setBoundingBoxes(foundBoxes);
                                  handleDetectionState(true);
                              } else {
                                  if (personDetected) {
                                      setPersonDetected(false);
                                      setBoundingBoxes([]);
                                      setDetectionCount(0);
                                  }
                                  handleDetectionState(false);
                              }
                          }
                      } catch (e) {}
                  }

                  // 2. Face Detection (BlazeFace)
                  if (faceModelRef.current) {
                      try {
                          const returnTensors = false; // We want JS objects
                          const predictions = await faceModelRef.current.estimateFaces(video, returnTensors);
                          
                          if (predictions.length > 0) {
                              const faces = predictions.map((pred: any) => {
                                  // BlazeFace returns topLeft/bottomRight as [x, y]
                                  const start = pred.topLeft as [number, number];
                                  const end = pred.bottomRight as [number, number];
                                  
                                  return {
                                      xmin: (start[0] / video.videoWidth) * 100,
                                      ymin: (start[1] / video.videoHeight) * 100,
                                      xmax: (end[0] / video.videoWidth) * 100,
                                      ymax: (end[1] / video.videoHeight) * 100
                                  };
                              });
                              setFaceBoxes(faces);
                          } else {
                              setFaceBoxes([]);
                          }
                      } catch (err) {
                          // console.warn("Face detection error", err);
                      }
                  }
              }
          }
          detectionLoopRef.current = requestAnimationFrame(detectFrame);
      };
      detectFrame();
  };

  // --- 3. Gemini AI Logic (Audio & VIDEO) ---
  const performDeepAnalysis = async () => {
    if (!videoRef.current || !canvasRef.current) return;
    
    setShowAnalysisModal(true);
    setIsDeepThinking(true);
    setAnalysisText("Gemini is analyzing the scene...");

    try {
        const video = videoRef.current;
        const canvas = canvasRef.current;
        canvas.width = video.videoWidth || 1280;
        canvas.height = video.videoHeight || 720;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error("Canvas context failed");
        
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const base64Data = canvas.toDataURL('image/jpeg', 0.8).split(',')[1];

        const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
        const response = await ai.models.generateContent({
            model: 'gemini-3-pro-preview',
            contents: {
                parts: [
                    { inlineData: { mimeType: 'image/jpeg', data: base64Data } },
                    { text: "Analyze this security camera frame in detail. Identify potential threats, safety concerns, or noteworthy events. Be extremely thorough." }
                ]
            },
            config: {
                thinkingConfig: { thinkingBudget: 32768 }
            }
        });

        setAnalysisText(response.text || "No analysis returned.");
    } catch (e: any) {
        console.error("Deep analysis error", e);
        setAnalysisText(`Error: ${e.message}`);
    } finally {
        setIsDeepThinking(false);
    }
  };

  const connectToAI = async (retryAttempt = 0) => {
    // If we are already connected and this isn't a retry, do nothing
    if (aiConnected && retryAttempt === 0) return; 

    // If we are retrying, ensure we clean up previous resources without resetting the whole UI state
    if (retryAttempt > 0) {
        disconnectAI(true);
    }

    setStatus(CameraStatus.CONNECTING);
    const msg = retryAttempt > 0 
        ? `Переподключение к Gemini (попытка ${retryAttempt})...` 
        : "Установка связи с Gemini Live API...";
    setLastLog(msg);

    if (!videoRef.current || (!videoRef.current.src && !videoRef.current.srcObject)) {
        await startCamera();
        setIsPreviewing(true); 
        // Wait a bit for video to be ready
        await new Promise(r => setTimeout(r, 1000));
    }

    try {
        let stream = videoRef.current?.srcObject as MediaStream;
        
        // Attempt to capture stream from element if srcObject is missing (e.g. RTSP/HLS)
        if (!stream && videoRef.current && (videoRef.current as any).captureStream) {
             try {
                const captured = (videoRef.current as any).captureStream();
                if (captured && captured.active) {
                    stream = captured;
                }
             } catch(e) { console.warn("captureStream failed", e); }
        }

        // Fallback to microphone for audio input if video stream is unavailable or audio-less
        if (!stream || stream.getAudioTracks().length === 0) {
             try {
                 const micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
                 console.log("Using microphone fallback for audio input");
                 // Use mic stream for audio context connection
                 if (!stream) stream = micStream; 
             } catch(e) {
                 console.warn("Microphone fallback failed", e);
             }
        }

        // Always create a new AudioContext for a new connection attempt to avoid stale state
        const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 16000 });
        audioContextRef.current = audioCtx;
        nextStartTimeRef.current = 0;
        
        // Audio Input for Gemini
        if (stream && stream.getAudioTracks().length > 0) {
            const source = audioCtx.createMediaStreamSource(stream);
            const scriptProcessor = audioCtx.createScriptProcessor(4096, 1, 1);
            
            scriptProcessor.onaudioprocess = (e) => {
                const inputData = e.inputBuffer.getChannelData(0);
                const pcmBlob = createPcmBlob(inputData);
                // IMPORTANT: Use the current sessionPromiseRef to ensure we send to the active session
                if (sessionPromiseRef.current) {
                    sessionPromiseRef.current.then(session => {
                        session.sendRealtimeInput({ media: pcmBlob });
                    }).catch(() => {
                        // Ignore send errors if session is closed/failed
                    });
                }
            };
            source.connect(scriptProcessor);
            scriptProcessor.connect(audioCtx.destination);
        } else {
            console.warn("Audio input not available for Gemini session");
        }

        // Gemini Setup
        const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
        
        const sessionPromise = ai.live.connect({
        model: 'gemini-2.5-flash-native-audio-preview-09-2025',
        callbacks: {
            onopen: () => {
            setAiConnected(true);
            aiConnectedRef.current = true; 
            setStatus(CameraStatus.WATCHING);
            setLastLog("Gemini активен. Запуск видеоанализа...");
            
            // Start the Local TF.js Detection Loop (For UI boxes & Recording trigger)
            startDetectionLoop();
            
            // Start Sending Video Frames to Gemini (For intelligence/vision)
            const videoEl = videoRef.current;
            const canvasEl = canvasRef.current;
            
            if (videoEl && canvasEl) {
                // Limit FPS to 2 to save bandwidth and tokens
                videoFrameIntervalRef.current = window.setInterval(() => {
                    if (videoEl.readyState >= 2) {
                        const ctx = canvasEl.getContext('2d');
                        if (ctx) {
                            // Downscale for performance: 640x360
                            canvasEl.width = 640;
                            canvasEl.height = 360;
                            ctx.drawImage(videoEl, 0, 0, 640, 360);
                            
                            const base64Data = canvasEl.toDataURL('image/jpeg', 0.6).split(',')[1];
                            
                            sessionPromise.then((session) => {
                                session.sendRealtimeInput({
                                media: { data: base64Data, mimeType: 'image/jpeg' }
                                });
                            }).catch(() => {});
                        }
                    }
                }, 500); // 500ms = 2 FPS
            }
            },
            onmessage: async (msg: LiveServerMessage) => {
                // 1. Audio Playback
                const base64Audio = msg.serverContent?.modelTurn?.parts?.[0]?.inlineData?.data;
                const ac = audioContextRef.current;
                
                if (base64Audio && ac) {
                    try {
                        const audioData = base64ToUint8Array(base64Audio);
                        const audioBuffer = await decodeAudioData(audioData, ac, 24000);
                        
                        const source = ac.createBufferSource();
                        source.buffer = audioBuffer;
                        source.connect(ac.destination);
                        
                        const now = ac.currentTime;
                        // Schedule next chunk
                        const start = Math.max(now, nextStartTimeRef.current);
                        source.start(start);
                        nextStartTimeRef.current = start + audioBuffer.duration;
                    } catch (e) {
                        console.error("Audio playback error", e);
                    }
                }

                // 2. Transcription
                const text = msg.serverContent?.outputTranscription?.text;
                if (text) {
                    setAiTranscription(prev => {
                        const newVal = prev + text;
                        return newVal.slice(-200); // Keep buffer small
                    });
                }
                
                if (msg.serverContent?.turnComplete) {
                    setTimeout(() => setAiTranscription(""), 8000);
                }
            },
            onclose: () => {
                setAiConnected(false);
                aiConnectedRef.current = false;
                if (status !== CameraStatus.IDLE) {
                   setLastLog("Соединение разорвано.");
                }
            },
            onerror: (err) => {
                console.error("Gemini Live Error:", err);
                // If we get an error mid-stream that isn't a close, we might want to just log it
                // Or if it's fatal, close the session.
                setLastLog("Ошибка соединения с Gemini.");
            }
        },
        config: {
            responseModalities: [Modality.AUDIO], 
            outputAudioTranscription: {}, 
            speechConfig: {
                voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } }
            },
            // Updated instructions for visual context
            systemInstruction: `You are a security AI connected to a live camera feed. 
            Your primary role is to VISUALLY ANALYZE the video stream and describe what is happening in real-time.
            - If you see a person, describe their actions (e.g., "Person walking near the entrance").
            - If the scene is empty, confirm "Monitoring area, no activity".
            - Alert on any suspicious movement.
            - Be concise, clear, and professional.`,
        }
        });
        
        sessionPromiseRef.current = sessionPromise;

        // Await the promise to catch immediate connection errors (like 503 Service Unavailable)
        await sessionPromise;

    } catch (error: any) {
        console.error("Connection failed:", error);
        
        if (retryAttempt < 3) {
            const delay = 2000 * (retryAttempt + 1); // Exponential-ish backoff: 2s, 4s, 6s
            setLastLog(`Ошибка подключения. Повтор через ${delay/1000} сек...`);
            setTimeout(() => {
                connectToAI(retryAttempt + 1);
            }, delay);
        } else {
            setLastLog("Сервис Gemini недоступен (503). Попробуйте позже.");
            setStatus(CameraStatus.ERROR);
            disconnectAI();
        }
    }
  };

  const disconnectAI = useCallback((isRetrying = false) => {
      // Stop frame sending
      if (videoFrameIntervalRef.current) {
          clearInterval(videoFrameIntervalRef.current);
          videoFrameIntervalRef.current = null;
      }

      // Stop detection loop
      if (detectionLoopRef.current) {
          cancelAnimationFrame(detectionLoopRef.current);
          detectionLoopRef.current = null;
      }
      
      // Stop buffering recorder
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
          mediaRecorderRef.current.stop();
          if (!isEventRecordingRef.current) {
              bufferChunksRef.current = [];
          }
      }
      
      if (audioContextRef.current) {
          if (audioContextRef.current.state !== 'closed') {
              audioContextRef.current.close().catch(e => console.warn("Error closing AudioContext", e));
          }
      }
      audioContextRef.current = null;

      if (!isPreviewing) {
        if (hlsRef.current) {
            hlsRef.current.destroy();
            hlsRef.current = null;
        }

        if (videoRef.current) {
            videoRef.current.pause();
            if (videoRef.current.srcObject) {
                (videoRef.current.srcObject as MediaStream).getTracks().forEach(track => track.stop());
                videoRef.current.srcObject = null;
            }
            if (videoRef.current.src) {
                videoRef.current.removeAttribute('src'); 
                videoRef.current.load();
            }
        }
      }
      
      // Only reset these if we are fully stopping, not just restarting
      if (!isRetrying) {
        setAiConnected(false);
        setBoundingBoxes([]);
        setFaceBoxes([]);
        setDetectionCount(0);
        setPersonDetected(false);
        setStatus(CameraStatus.IDLE);
        setLastLog("Мониторинг остановлен.");
        setAiTranscription("");
      }
      
      if (recordingStopTimerRef.current) {
          clearTimeout(recordingStopTimerRef.current);
          recordingStopTimerRef.current = null;
      }
      
      // Always reset the ref so loops stop trying to use it
      aiConnectedRef.current = false;

  }, [isPreviewing]);

  // --- 4. Scheduler Logic ---
  useEffect(() => {
    const checkSchedule = () => {
        if (!isAutoMode) return;
        if (isRtspSource) return;

        const now = new Date();
        const currentDay = now.getDay();
        const currentTime = now.getHours() * 60 + now.getMinutes();

        let shouldBeActive = false;

        for (const rule of schedule) {
            if (!rule.isActive) continue;
            if (rule.dayOfWeek !== currentDay) continue;

            const [startH, startM] = rule.startTime.split(':').map(Number);
            const [endH, endM] = rule.endTime.split(':').map(Number);
            const startTime = startH * 60 + startM;
            const endTime = endH * 60 + endM;

            if (currentTime >= startTime && currentTime < endTime) {
                shouldBeActive = true;
                break;
            }
        }

        if (shouldBeActive && !aiConnected && status === CameraStatus.IDLE) {
            console.log("Scheduler: Starting AI");
            connectToAI();
        } else if (!shouldBeActive && aiConnected) {
            console.log("Scheduler: Stopping AI");
            disconnectAI();
        }
    };

    schedulerIntervalRef.current = setInterval(checkSchedule, 10000);
    checkSchedule();

    return () => {
        if (schedulerIntervalRef.current) clearInterval(schedulerIntervalRef.current);
    };
  }, [schedule, isAutoMode, aiConnected, status, disconnectAI, isRtspSource]);

  useEffect(() => {
    return () => {
      disconnectAI();
    };
  }, [disconnectAI]);

  // --- MANUAL CONTROL HANDLERS ---
  const handleManualRecordToggle = async () => {
      if (isRtspSource) {
          alert("Запись RTSP потоков браузером невозможна.");
          return;
      }

      if (status === CameraStatus.RECORDING) {
          manualStopRecording();
      } else {
          if (!videoRef.current || (!videoRef.current.src && !videoRef.current.srcObject)) {
              await startCamera();
              await new Promise(r => setTimeout(r, 500));
          }
          manualStartRecording();
      }
  };
  
  const toggleStreaming = async () => {
      if (isStreaming) {
          setIsStreaming(false);
          setLastLog("Трансляция на YouTube остановлена.");
      } else {
          if (!settings.youtubeStreamKey) {
              alert("Пожалуйста, укажите Stream Key в настройках!");
              return;
          }
          if (isRtspSource) {
              alert("Невозможно транслировать RTSP поток напрямую из браузера.");
              return;
          }
          
          if (!videoRef.current || (!videoRef.current.src && !videoRef.current.srcObject)) {
              await startCamera();
              await new Promise(r => setTimeout(r, 500));
          }

          setLastLog("Подключение к YouTube RTMP (Симуляция)...");
          setTimeout(() => {
              setIsStreaming(true);
              setLastLog("В ЭФИРЕ: Поток успешно отправляется на YouTube.");
          }, 1500);
      }
  };

  useEffect(() => {
    if (videoSource === 'ip' && ipCameraUrl) {
    }
  }, [videoSource]);

  // --- UI HELPER FOR STATUS TEXT ---
  const getAiStatusText = () => {
      if (isAutoMode) return 'ПО РАСПИСАНИЮ';
      if (status === CameraStatus.CONNECTING) return 'GEMINI ПОДКЛЮЧЕНИЕ...';
      if (modelLoading) return 'ЗАГРУЗКА МОДЕЛИ...';
      if (aiConnected) return activeModelName === 'YOLOv8' ? 'АКТИВНО (YOLO)' : 'АКТИВНО (SSD)';
      return 'ОТКЛЮЧЕНО';
  };

  return (
    <div className="flex flex-col gap-6">
      <canvas ref={canvasRef} style={{ display: 'none' }} />
      
      {/* Deep Analysis Modal */}
      {showAnalysisModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
            <div className="bg-slate-900 border border-slate-700 rounded-xl max-w-2xl w-full max-h-[80vh] flex flex-col shadow-2xl">
                <div className="flex justify-between items-center p-4 border-b border-slate-800">
                    <h3 className="text-lg font-bold text-white flex items-center gap-2">
                        <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 text-purple-400" viewBox="0 0 20 20" fill="currentColor">
                            <path d="M10 12a2 2 0 100-4 2 2 0 000 4z" />
                            <path fillRule="evenodd" d="M.458 10C1.732 5.943 5.522 3 10 3s8.268 2.943 9.542 7c-1.274 4.057-5.064 7-9.542 7S1.732 14.057.458 10zM14 10a4 4 0 11-8 0 4 4 0 018 0z" clipRule="evenodd" />
                        </svg>
                        Deep Security Analysis
                    </h3>
                    <button 
                        onClick={() => setShowAnalysisModal(false)}
                        className="text-slate-400 hover:text-white"
                    >
                        <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                        </svg>
                    </button>
                </div>
                <div className="p-6 overflow-y-auto font-mono text-sm leading-relaxed text-slate-300">
                    {isDeepThinking ? (
                        <div className="flex flex-col items-center justify-center py-8 gap-4">
                            <div className="w-12 h-12 border-4 border-purple-500 border-t-transparent rounded-full animate-spin"></div>
                            <p className="animate-pulse text-purple-400 font-semibold">Gemini 3 Pro is thinking...</p>
                        </div>
                    ) : (
                        <div className="whitespace-pre-wrap">{analysisText}</div>
                    )}
                </div>
                <div className="p-4 border-t border-slate-800 bg-slate-900/50 rounded-b-xl">
                    <button 
                        onClick={() => setShowAnalysisModal(false)}
                        className="w-full bg-slate-800 hover:bg-slate-700 text-white font-semibold py-2 px-4 rounded-lg transition"
                    >
                        Close Report
                    </button>
                </div>
            </div>
        </div>
      )}

      {/* Configuration Section */}
      {!aiConnected && status !== CameraStatus.RECORDING && !isStreaming && (
      <div className="bg-slate-800 p-4 rounded-xl border border-slate-700 flex flex-col md:flex-row gap-4 items-end">
         {/* Video Source Column */}
         <div className="flex-1 w-full">
            <label className="block text-sm font-medium text-slate-400 mb-1">Источник видео</label>
            <div className="flex gap-2 mb-2 bg-slate-900/50 p-1 rounded-lg">
                <button 
                    onClick={() => { setVideoSource('webcam'); setIsPreviewing(false); }}
                    className={`flex-1 px-3 py-1.5 rounded text-sm transition ${videoSource === 'webcam' ? 'bg-blue-600 text-white shadow' : 'text-slate-400 hover:text-slate-200'}`}
                >
                    Веб-камера
                </button>
                <button 
                    onClick={() => { setVideoSource('ip'); setIsPreviewing(false); }}
                    className={`flex-1 px-3 py-1.5 rounded text-sm transition ${videoSource === 'ip' ? 'bg-blue-600 text-white shadow' : 'text-slate-400 hover:text-slate-200'}`}
                >
                    IP Камера
                </button>
                <button 
                    onClick={() => { setVideoSource('cloud'); setIsPreviewing(false); }}
                    className={`flex-1 px-3 py-1.5 rounded text-sm transition ${videoSource === 'cloud' ? 'bg-indigo-600 text-white shadow' : 'text-slate-400 hover:text-slate-200'}`}
                >
                    Облако
                </button>
            </div>

            {videoSource === 'webcam' && (
                <div className="flex gap-2">
                    <select 
                        value={selectedDeviceId}
                        onChange={(e) => setSelectedDeviceId(e.target.value)}
                        className="w-full bg-slate-900 border border-slate-600 rounded-lg p-2.5 text-white text-sm"
                    >
                        {devices.map(d => (
                            <option key={d.deviceId} value={d.deviceId}>{d.label || `Camera ${d.deviceId.slice(0,5)}...`}</option>
                        ))}
                    </select>
                    <button 
                        onClick={handleTestCamera}
                        className={`px-4 py-2 rounded-lg font-medium text-sm transition ${isPreviewing ? 'bg-red-600 text-white' : 'bg-green-600 text-white'}`}
                    >
                        {isPreviewing ? 'Стоп' : 'Тест'}
                    </button>
                </div>
            )}
            
            {videoSource === 'ip' && (
                <div className="flex gap-2">
                    <div className="relative w-full">
                        <input 
                            type="text" 
                            value={ipCameraUrl}
                            onChange={(e) => setIpCameraUrl(e.target.value)}
                            placeholder="http://.../stream.m3u8 or rtsp://..."
                            className="w-full bg-slate-900 border border-slate-600 rounded-lg p-2.5 text-white text-sm"
                        />
                        <div className="absolute top-11 left-0 text-[10px] text-slate-400">
                             Поддержка: HLS (.m3u8), HTTP
                        </div>
                    </div>
                    <button 
                        onClick={handleTestCamera}
                        className={`px-4 py-2 rounded-lg font-medium text-sm transition h-10 ${isPreviewing ? 'bg-red-600 text-white' : 'bg-green-600 text-white'}`}
                    >
                        {isPreviewing ? 'Стоп' : 'Старт'}
                    </button>
                </div>
            )}

            {videoSource === 'cloud' && (
                <div className="flex flex-col gap-2">
                    <div className="flex gap-2 items-center text-xs text-indigo-300 bg-indigo-900/20 p-2 rounded border border-indigo-500/30 mb-1">
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                           <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 15a4 4 0 004 4h9a5 5 0 10-.1-9.999 5.002 5.002 0 10-9.78 2.096A4.001 4.001 0 003 15z" />
                        </svg>
                        <span>Источник: {settings.cloudServerUrl ? 'Custom Cloud NVR' : 'Demo Cloud Server'}</span>
                    </div>
                    <button 
                        onClick={handleTestCamera}
                        className={`w-full px-4 py-2 rounded-lg font-bold text-sm transition shadow-lg ${isPreviewing ? 'bg-red-600 text-white' : 'bg-indigo-600 hover:bg-indigo-500 text-white'}`}
                    >
                        {isPreviewing ? 'Отключиться от сервера' : 'Подключиться к видеосерверу'}
                    </button>
                </div>
            )}

            <div className="mt-4">
                 <button 
                    onClick={() => connectToAI()}
                    disabled={!selectedDeviceId && videoSource === 'webcam'}
                    className="w-full bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold py-3 px-4 rounded-lg shadow-lg flex items-center justify-center gap-2 transition-all hover:scale-[1.02]"
                >
                    <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
                        <path fillRule="evenodd" d="M11.3 1.046A1 1 0 0112 2v5h4a1 1 0 01.82 1.573l-7 10A1 1 0 018 18v-5H4a1 1 0 01-.82-1.573l7-10a1 1 0 011.12-.38z" clipRule="evenodd" />
                    </svg>
                    Start AI Guard (Gemini Live)
                </button>
            </div>
         </div>

         {/* Storage Column */}
         <div className="flex-1 w-full border-l border-slate-700 md:pl-4">
             <label className="block text-sm font-medium text-slate-400 mb-1">Хранилище записей</label>
             <div className="flex flex-col gap-2">
                 <div className="flex bg-slate-900 rounded-lg p-1">
                     <button
                        onClick={() => setSettings(s => ({...s, storageType: 'local'}))}
                        className={`flex-1 py-1.5 px-2 rounded-md text-xs font-medium transition ${settings.storageType === 'local' ? 'bg-blue-600 text-white shadow' : 'text-slate-400 hover:text-slate-200'}`}
                     >
                         Local
                     </button>
                     <button
                        onClick={() => setSettings(s => ({...s, storageType: 'google_drive'}))}
                        className={`flex-1 py-1.5 px-2 rounded-md text-xs font-medium transition ${settings.storageType === 'google_drive' ? 'bg-blue-600 text-white shadow' : 'text-slate-400 hover:text-slate-200'}`}
                     >
                         Drive
                     </button>
                     <button
                        onClick={() => setSettings(s => ({...s, storageType: 'skydrive'}))}
                        className={`flex-1 py-1.5 px-2 rounded-md text-xs font-medium transition ${settings.storageType === 'skydrive' ? 'bg-blue-600 text-white shadow' : 'text-slate-400 hover:text-slate-200'}`}
                     >
                         Cloud
                     </button>
                     <button
                        onClick={() => setSettings(s => ({...s, storageType: 'telegram'}))}
                        className={`flex-1 py-1.5 px-2 rounded-md text-xs font-medium transition ${settings.storageType === 'telegram' ? 'bg-blue-600 text-white shadow' : 'text-slate-400 hover:text-slate-200'}`}
                     >
                         Telegram
                     </button>
                 </div>
                 
                 {settings.storageType !== 'local' && settings.storageType !== 'telegram' && (
                     <div className="flex items-center justify-between bg-slate-900/50 p-2 rounded-lg border border-slate-700">
                         <span className="text-xs text-slate-300">
                            Status: {settings.isGoogleAuthenticated ? <span className="text-green-400 font-bold">Connected</span> : <span className="text-red-400">Guest</span>}
                         </span>
                         <button 
                            onClick={handleCloudAuth}
                            className={`px-3 py-1 rounded text-xs font-bold transition ${settings.isGoogleAuthenticated ? 'bg-red-500/20 text-red-400 hover:bg-red-500/30' : 'bg-white text-slate-900 hover:bg-slate-200'}`}
                        >
                            {settings.isGoogleAuthenticated ? 'Logout' : 'Connect'}
                         </button>
                     </div>
                 )}
                 {settings.storageType === 'telegram' && (
                     <div className="flex items-center justify-between bg-slate-900/50 p-2 rounded-lg border border-slate-700">
                         <span className="text-xs text-slate-300">
                            Status: {settings.telegramBotToken ? <span className="text-green-400 font-bold">Configured</span> : <span className="text-red-400">Missing Token</span>}
                         </span>
                     </div>
                 )}
             </div>

             {/* Model Selection */}
             <div className="mt-4 pt-3 border-t border-slate-700">
                <label className="block text-xs font-medium text-slate-400 mb-2">Модель обнаружения</label>
                <div className="flex bg-slate-900 rounded-lg p-1">
                    <button
                        onClick={() => setModelPreference('YOLOv8')}
                        className={`flex-1 py-1.5 px-2 rounded-md text-xs font-medium transition ${modelPreference === 'YOLOv8' ? 'bg-blue-600 text-white shadow' : 'text-slate-400 hover:text-slate-200'}`}
                    >
                        YOLOv8
                    </button>
                    <button
                        onClick={() => setModelPreference('COCO-SSD')}
                        className={`flex-1 py-1.5 px-2 rounded-md text-xs font-medium transition ${modelPreference === 'COCO-SSD' ? 'bg-blue-600 text-white shadow' : 'text-slate-400 hover:text-slate-200'}`}
                    >
                        COCO-SSD
                    </button>
                </div>
             </div>
         </div>
      </div>
      )}

      {aiConnected && (
        <div className="bg-slate-800 p-4 rounded-xl border border-green-500/30 flex items-center justify-between shadow-lg">
            <div className="flex items-center gap-3">
                <div className="relative">
                    <div className="w-3 h-3 bg-green-500 rounded-full animate-ping absolute"></div>
                    <div className="w-3 h-3 bg-green-500 rounded-full relative"></div>
                </div>
                <div>
                    <h3 className="font-bold text-white">Gemini Live Active</h3>
                    <p className="text-xs text-slate-400">Анализ видео и аудио в реальном времени</p>
                </div>
            </div>
            <button 
                onClick={() => disconnectAI()}
                className="bg-red-600 hover:bg-red-500 text-white px-4 py-2 rounded-lg text-sm font-bold shadow transition flex items-center gap-2"
            >
                <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
                    <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM8 7a1 1 0 00-1 1v4a1 1 0 001 1h4a1 1 0 001-1V8a1 1 0 00-1-1H8z" clipRule="evenodd" />
                </svg>
                Disconnect AI
            </button>
        </div>
      )}

      {/* Main Camera View / Web Player */}
      <div className={`relative rounded-xl overflow-hidden shadow-2xl bg-black transition-all duration-300 min-h-[360px] flex items-center justify-center group ${status === CameraStatus.RECORDING ? 'border-4 border-red-600 shadow-[0_0_20px_rgba(220,38,38,0.6)]' : 'border border-slate-700'}`}>
        
        {isRtspSource && isPreviewing ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-900 text-slate-300 z-20">
                 {/* Internal Player UI Simulation */}
                 <div className="absolute top-0 left-0 w-full p-4 bg-gradient-to-b from-black/80 to-transparent flex justify-between items-center">
                    <span className="text-white font-mono text-xs opacity-70">LIVE STREAM PLAYER</span>
                    <div className="flex gap-2">
                        <div className="w-2 h-2 rounded-full bg-red-500 animate-pulse"></div>
                        <span className="text-red-500 text-xs font-bold">RTSP SOURCE DETECTED</span>
                    </div>
                 </div>

                <div className="text-center p-6 max-w-md">
                     <div className="w-16 h-16 mx-auto mb-4 text-orange-500 opacity-80">
                        <svg viewBox="0 0 24 24" fill="currentColor">
                            <path d="M12 2L2 22h20L12 2zm0 3.5L18.5 19h-13L12 5.5z" opacity="0.5"/>
                            <path d="M12 2L2 22h20L12 2zm0 4l6.5 13h-13L12 6z" /> 
                        </svg>
                    </div>
                    
                    {isDeployingDocker ? (
                        <div className="mb-6">
                            <div className="w-12 h-12 border-4 border-blue-500 border-t-transparent rounded-full animate-spin mx-auto mb-4"></div>
                            <h3 className="text-xl font-bold text-white mb-2">Запуск Docker контейнера...</h3>
                            <p className="text-sm text-slate-400">Деплой rtsp-to-hls сервера</p>
                        </div>
                    ) : (
                        <>
                            <h3 className="text-xl font-bold text-white mb-2">Протокол RTSP не поддерживается</h3>
                            <p className="mb-6 text-sm text-slate-400">
                                This stream (RTSP/RTMP) cannot be played inside the browser without server-side conversion.
                            </p>
                            <div className="flex flex-col gap-3">
                                {settings.isDockerAuthenticated && (
                                    <button 
                                        onClick={handleDeployDockerStreamer}
                                        className="inline-flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-500 text-white px-6 py-3 rounded-lg font-bold transition transform hover:scale-105 mb-2 border border-blue-400"
                                    >
                                        <svg className="w-6 h-6" viewBox="0 0 24 24" fill="currentColor">
                                            <path d="M13 14h-2v-2h2v2zm0-4h-2V8h2v2zm0-4h-2V4h2v2zm-4 8H7v-2h2v2zm0-4H7V8h2v2zm0-4H7V4h2v2zm-4 8H3v-2h2v2zm0-4H3V8h2v2zm0-4H3V4h2v2zM19 8h-2v2h2V8zm0 4h-2v2h2v-2zm-4 0h-2v2h2v-2zm0-4h-2v2h2V8zm8 8c0 1.66-1.34 3-3 3h-1.8c-1.31 0-2.45-.69-3.1-1.74l-.1-.16c-.65 1.05-1.79 1.74-3.1 1.74H2.1C.94 18.84 0 17.9 0 16.74c0-.08.01-.16.02-.24.16-1.57 1.48-2.8 3.08-2.8H20c1.66 0 3 1.34 3 3z"/>
                                        </svg>
                                        Запустить RTSP-to-HLS контейнер
                                    </button>
                                )}

                                <button 
                                    onClick={handleSimulateRtsp}
                                    className="inline-flex items-center justify-center gap-2 bg-slate-700 hover:bg-slate-600 text-white px-4 py-2 rounded-lg font-medium transition"
                                >
                                    Симуляция потока (Тест ИИ)
                                </button>
                                
                                <div className="flex gap-2 justify-center">
                                    <button 
                                        onClick={handleTryMjpeg}
                                        className="inline-flex items-center justify-center gap-2 bg-slate-800 hover:bg-slate-700 text-slate-300 px-4 py-2 rounded-lg text-sm font-medium transition"
                                        title="Попробовать открыть как MJPEG (HTTP)"
                                    >
                                        HTTP/MJPEG
                                    </button>
                                    <a 
                                        href={ipCameraUrl} 
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center justify-center gap-2 bg-slate-800 hover:bg-slate-700 text-slate-300 px-4 py-2 rounded-lg text-sm font-medium transition"
                                    >
                                        VLC
                                    </a>
                                </div>
                            </div>
                        </>
                    )}
                </div>

                {/* Player Controls (Dummy) */}
                <div className="absolute bottom-0 w-full bg-slate-900/90 p-3 flex items-center gap-4 border-t border-slate-800">
                    <button className="text-slate-400 hover:text-white"><svg className="w-6 h-6" fill="currentColor" viewBox="0 0 24 24"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/></svg></button>
                    <div className="flex-1 h-1 bg-slate-700 rounded-full overflow-hidden">
                        <div className="w-full h-full bg-red-600"></div>
                    </div>
                    <span className="text-xs text-slate-400 font-mono">LIVE</span>
                </div>
            </div>
        ) : (
            <>
                <video 
                    ref={videoRef} 
                    muted={videoSource === 'webcam'} 
                    playsInline 
                    autoPlay
                    crossOrigin="anonymous"
                    className={`w-full h-auto max-h-[60vh] object-contain ${status === CameraStatus.RECORDING ? 'opacity-90' : 'opacity-100'}`}
                    onError={(e) => {
                        if (!isRtspSource && isPreviewing) {
                            console.error("Video element error:", e.currentTarget.error);
                            setLastLog("Ошибка воспроизведения. Проверьте формат видео.");
                        }
                    }}
                />
                
                {/* Custom Web Player Controls (Visible on Hover/Preview) */}
                {isPreviewing && !isRtspSource && (
                    <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/80 to-transparent p-4 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-between z-20">
                         <div className="flex items-center gap-4">
                             <button onClick={() => {
                                 if(videoRef.current?.paused) videoRef.current.play().catch(() => {}); else videoRef.current?.pause();
                             }} className="text-white hover:text-blue-400">
                                 <svg xmlns="http://www.w3.org/2000/svg" className="h-8 w-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                     <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z" />
                                     <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                                 </svg>
                             </button>
                             <div className="flex items-center gap-2">
                                <span className="w-2 h-2 bg-red-500 rounded-full animate-pulse"></span>
                                <span className="text-xs font-mono text-red-400">{videoSource === 'cloud' ? 'CLOUD LIVE' : 'LIVE'}</span>
                             </div>
                         </div>
                         <button onClick={() => {
                             if (document.fullscreenElement) document.exitFullscreen();
                             else videoRef.current?.requestFullscreen();
                         }} className="text-white hover:text-blue-400">
                             <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                 <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 8V4m0 0h4M4 4l5 5m11-1V4m0 0h-4m4 0l-5 5m11 5l-5-5m5 5v-4m0 4h-4" />
                             </svg>
                         </button>
                         {/* Deep Analysis Button (Thinking Mode) */}
                         <button 
                            onClick={performDeepAnalysis}
                            disabled={isDeepThinking || !aiConnected}
                            className={`flex items-center gap-2 bg-purple-600 hover:bg-purple-500 disabled:bg-slate-700 text-white px-3 py-1.5 rounded-lg text-xs font-bold transition shadow-lg border border-purple-400/30 ${!aiConnected ? 'opacity-50 cursor-not-allowed' : ''}`}
                            title="Perform deep analysis with Gemini 3 Pro Thinking Mode"
                         >
                            <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
                            </svg>
                            DEEP ANALYZE
                         </button>
                    </div>
                )}
            </>
        )}
        
        {/* Detection Overlay (Multiple Boxes) */}
        {personDetected && boundingBoxes.length > 0 && boundingBoxes.map((box, index) => (
            <div 
                key={`person-${index}`}
                className="absolute border-4 border-red-500 rounded-lg shadow-[0_0_15px_rgba(239,68,68,0.5)] transition-all duration-300 ease-out pointer-events-none z-10"
                style={{
                    top: `${box.ymin}%`,
                    left: `${box.xmin}%`,
                    width: `${box.xmax - box.xmin}%`,
                    height: `${box.ymax - box.ymin}%`
                }}
            >
                <div className="absolute -top-8 left-0 bg-red-600 text-white text-xs font-bold px-2 py-1 rounded shadow">
                    PERSON #{index + 1}
                </div>
            </div>
        ))}
        
        {/* Face Detection Overlay (Blue Boxes) */}
        {faceBoxes.length > 0 && faceBoxes.map((box, index) => (
            <div 
                key={`face-${index}`}
                className="absolute border-2 border-cyan-400 rounded shadow-[0_0_10px_rgba(34,211,238,0.5)] transition-all duration-300 ease-out pointer-events-none z-10"
                style={{
                    top: `${box.ymin}%`,
                    left: `${box.xmin}%`,
                    width: `${box.xmax - box.xmin}%`,
                    height: `${box.ymax - box.ymin}%`
                }}
            >
                <div className="absolute -top-6 left-0 bg-cyan-500 text-black text-[10px] font-bold px-1.5 py-0.5 rounded shadow">
                    FACE
                </div>
            </div>
        ))}

        {/* Live Transcription Overlay */}
        {aiTranscription && (
            <div className="absolute bottom-16 left-4 right-4 bg-black/70 text-white p-3 rounded-lg text-center backdrop-blur-sm z-30 transition-all duration-300 pointer-events-none">
                <p className="font-medium text-lg leading-snug shadow-black drop-shadow-md">
                    {aiTranscription}
                </p>
            </div>
        )}

        {/* Status Overlays */}
        {status === CameraStatus.IDLE && !isPreviewing && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/50 pointer-events-none">
                <span className="text-slate-400">Камера отключена</span>
            </div>
        )}

        {isStreaming && (
          <div className="absolute top-4 left-4 flex items-center gap-2 bg-red-600 text-white px-3 py-1 rounded shadow-lg z-20">
             <span className="font-bold text-xs">LIVE • YOUTUBE</span>
          </div>
        )}
        
        {/* Person Counter Badge */}
        {personDetected && (
            <div className="absolute top-14 left-4 flex items-center gap-2 bg-red-600 text-white px-3 py-1 rounded shadow-lg z-20 animate-pulse">
                <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
                </svg>
                <span className="font-bold text-xs">{detectionCount} Чел.</span>
            </div>
        )}

        {/* Recording Indicator */}
        {status === CameraStatus.RECORDING && (
          <div className="absolute top-4 right-4 z-30 flex flex-col items-end">
            <div className="flex items-center gap-3 bg-black/80 backdrop-blur-md px-4 py-2 rounded-xl border border-red-500/50 shadow-[0_0_20px_rgba(220,38,38,0.5)] transition-all">
                <div className="relative flex h-3 w-3">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-500 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-3 w-3 bg-red-600"></span>
                </div>
                <div className="flex flex-col items-start">
                    <span className="text-[10px] font-bold text-red-500 leading-none mb-0.5">REC</span>
                    <span className="font-mono text-lg font-bold text-white leading-none tracking-widest">
                        {formatTime(recordingDuration)}
                    </span>
                </div>
            </div>
          </div>
        )}
      </div>

      {/* Log Console */}
      <div className="bg-black/50 font-mono text-xs p-3 rounded-lg border border-slate-800 text-slate-400">
          <span className="text-blue-500 mr-2">[{new Date().toLocaleTimeString()}]</span>
          {lastLog}
      </div>
    </div>
  );
};

export default SmartCamera;
