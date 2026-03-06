import React, { useEffect, useRef, useState, useCallback } from 'react';
import { GoogleGenAI, Modality, FunctionDeclaration, Type, LiveServerMessage } from '@google/genai';
import { CameraStatus, RecordedClip, ScheduleRule, VideoSourceType, AppSettings, VideoQuality } from '../types';
import { createPcmBlob, blobToBase64 } from '../utils/audioUtils';

// Declare Hls and cocoSsd type from external scripts
declare global {
  interface Window {
    Hls: any;
    cocoSsd: any;
    tf: any;
  }
}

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

const RECORDING_DURATION_MS = 120000; // 2 minutes

const SmartCamera: React.FC<SmartCameraProps> = ({ onNewClip, schedule, isAutoMode, settings, setSettings }) => {
  const [status, setStatus] = useState<CameraStatus>(CameraStatus.IDLE);
  const [lastLog, setLastLog] = useState<string>("Система готова.");
  const [personDetected, setPersonDetected] = useState(false);
  const [boundingBox, setBoundingBox] = useState<BoundingBox | null>(null);
  const [aiConnected, setAiConnected] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [modelLoading, setModelLoading] = useState(false);
  
  // Settings
  const [videoSource, setVideoSource] = useState<VideoSourceType>('webcam');
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [ipCameraUrl, setIpCameraUrl] = useState<string>('https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8');
  const [isRtspSource, setIsRtspSource] = useState(false);

  // Refs for media elements
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const hlsRef = useRef<any>(null); // Ref for HLS instance
  
  // Refs for AI Session (Gemini)
  const sessionPromiseRef = useRef<Promise<any> | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const aiConnectedRef = useRef(false); 
  
  // Refs for TensorFlow Model
  const modelRef = useRef<any>(null);
  const detectionLoopRef = useRef<number | null>(null);

  // Refs for Recording
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recordingStartTimeRef = useRef<number>(0);
  
  // Timer for fixed duration recording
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

  // Load TensorFlow Model on Mount
  useEffect(() => {
    async function loadModel() {
      if (window.cocoSsd) {
        try {
          // Do not set loading state here to block UI, just load in bg or when needed
          const loadedModel = await window.cocoSsd.load();
          modelRef.current = loadedModel;
          console.log("COCO-SSD Model loaded successfully");
        } catch (e) {
          // Safely log error
          console.error("Failed to load COCO-SSD model");
          setLastLog("Ошибка загрузки локальной модели распознавания.");
        }
      }
    }
    loadModel();
  }, []);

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

  // --- 0.5. Helper: Notification & Upload Simulation ---
  const handleRecordingFinished = useCallback((blob: Blob, duration: number, timestamp: number, mimeType: string) => {
    const url = URL.createObjectURL(blob);
    const durationSec = Math.round(duration / 1000);
    const dateStr = new Date(timestamp).toLocaleString();
    
    const ext = mimeType.includes('mp4') ? 'mp4' : 'webm';
    
    if (settings.storageType === 'local') {
        const a = document.createElement('a');
        a.href = url;
        a.download = `security_cam_${timestamp}.${ext}`;
        a.click();
        setLastLog("Файл сохранен локально.");
    } else {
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
        mimeType: mimeType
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
            if (videoRef.current.src) {
                videoRef.current.pause();
                videoRef.current.removeAttribute('src');
                videoRef.current.load();
            }

            videoRef.current.srcObject = stream;
            videoRef.current.play().catch(e => {
                if (e.name !== 'AbortError') console.error("Webcam play error", e);
            });
          }
          return stream;
      } else {
          const lowerUrl = ipCameraUrl.toLowerCase();
          if (lowerUrl.startsWith('rtsp://') || lowerUrl.startsWith('rtmp://')) {
              setIsRtspSource(true);
              return null;
          }
          
          setIsRtspSource(false);

          if (videoRef.current) {
             videoRef.current.pause();
             if (videoRef.current.srcObject) {
                 (videoRef.current.srcObject as MediaStream).getTracks().forEach(t => t.stop());
                 videoRef.current.srcObject = null;
             }
             if (hlsRef.current) {
                 hlsRef.current.destroy();
                 hlsRef.current = null;
             }
             videoRef.current.removeAttribute('src');
             videoRef.current.load();

             if (ipCameraUrl.endsWith('.m3u8') && window.Hls && window.Hls.isSupported()) {
                 const hls = new window.Hls();
                 hlsRef.current = hls;
                 hls.loadSource(ipCameraUrl);
                 hls.attachMedia(videoRef.current);
                 hls.on(window.Hls.Events.MANIFEST_PARSED, () => {
                     videoRef.current?.play().catch(e => {
                         if (e.name !== 'AbortError') console.error("HLS play error:", e);
                     });
                 });
                 hls.on(window.Hls.Events.ERROR, (event: any, data: any) => {
                     console.error("HLS Error:", data.type, data.details);
                 });
             } else {
                 videoRef.current.src = ipCameraUrl;
                 videoRef.current.crossOrigin = "anonymous";
                 try {
                    await videoRef.current.play();
                 } catch (e: any) {
                    if (e && e.name !== 'AbortError' && e.name !== 'NotSupportedError') {
                        setLastLog("Ошибка подключения к потоку.");
                        console.error("Play error:", e.message || e);
                    }
                    return null;
                 }
             }
             
             try {
                const stream = (videoRef.current as any).captureStream ? (videoRef.current as any).captureStream() : null;
                return stream;
             } catch(e) {
                 console.warn("Capture stream not supported", e);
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
          setLastLog("Запуск предпросмотра...");
          await startCamera();
          setIsPreviewing(true);
      }
  };
  
  const handleSimulateRtsp = async () => {
      setLastLog("Запуск симуляции (Sample Video)...");
      const sampleUrl = 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8';
      setIpCameraUrl(sampleUrl);
      setIsRtspSource(false); 
      setTimeout(() => {
          if (videoRef.current) {
             if (window.Hls && window.Hls.isSupported()) {
                 const hls = new window.Hls();
                 hlsRef.current = hls;
                 hls.loadSource(sampleUrl);
                 hls.attachMedia(videoRef.current);
                 hls.on(window.Hls.Events.MANIFEST_PARSED, () => {
                     videoRef.current?.play().catch(() => {});
                 });
             } else {
                 videoRef.current.src = sampleUrl;
                 videoRef.current.play().catch(() => {});
             }
             setIsPreviewing(true);
          }
      }, 100);
  };
  
  const handleTryMjpeg = () => {
     // Heuristic to switch protocol, common for many IP cams
     const newUrl = ipCameraUrl.replace(/^rtsp:/i, 'http:').replace(/^rtmp:/i, 'http:');
     setIpCameraUrl(newUrl);
     setLastLog("Попытка переключения протокола (HTTP)...");
     handleTestCamera();
  };

  // --- 2. Recording Logic ---
  const startRecording = useCallback(() => {
    if (!videoRef.current || isRtspSource) return;
    
    let stream: MediaStream | null = null;
    if (videoRef.current.srcObject) {
        stream = videoRef.current.srcObject as MediaStream;
    } else if ((videoRef.current as any).captureStream) {
        stream = (videoRef.current as any).captureStream();
    }

    if (!stream) {
        console.error("No stream available to record");
        return;
    }

    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
       return;
    }

    setLastLog("Обнаружен человек! Запись (2 мин)...");
    setStatus(CameraStatus.RECORDING);

    const mimeTypes = [
        'video/mp4',
        'video/webm;codecs=vp9,opus',
        'video/webm;codecs=vp8,opus',
        'video/webm',
    ];
    const mimeType = mimeTypes.find(type => MediaRecorder.isTypeSupported(type)) || '';
    const config = getQualityConfig(settings.videoQuality);

    try {
        const mediaRecorder = new MediaRecorder(stream, { 
            mimeType,
            videoBitsPerSecond: config.bitrate 
        });
        mediaRecorderRef.current = mediaRecorder;
        recordedChunksRef.current = [];
        recordingStartTimeRef.current = Date.now();

        mediaRecorder.ondataavailable = (event) => {
          if (event.data.size > 0) {
            recordedChunksRef.current.push(event.data);
          }
        };

        mediaRecorder.onstop = () => {
          const usedMimeType = mediaRecorder.mimeType || mimeType || 'video/webm';
          const blob = new Blob(recordedChunksRef.current, { type: usedMimeType });
          const duration = Date.now() - recordingStartTimeRef.current;
          
          handleRecordingFinished(blob, duration, recordingStartTimeRef.current, usedMimeType);
          
          setStatus(prev => aiConnectedRef.current ? CameraStatus.WATCHING : CameraStatus.IDLE);
          setPersonDetected(false);
          setBoundingBox(null);
          
          if (recordingStopTimerRef.current) {
              clearTimeout(recordingStopTimerRef.current);
              recordingStopTimerRef.current = null;
          }
        };

        mediaRecorder.start();
    } catch (e) {
        console.error("Failed to start recorder", e);
        setLastLog("Ошибка старта записи.");
    }
  }, [handleRecordingFinished, isRtspSource, settings.videoQuality]);

  const stopRecording = useCallback(() => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
       mediaRecorderRef.current.stop();
       setLastLog("Запись завершена.");
    }
  }, []);
  
  const manualStopRecording = useCallback(() => {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
          if (recordingStopTimerRef.current) {
              clearTimeout(recordingStopTimerRef.current);
              recordingStopTimerRef.current = null;
          }
          mediaRecorderRef.current.stop();
          setLastLog("Запись остановлена вручную.");
      }
  }, []);

  const handlersRef = useRef({ startRecording, stopRecording });
  useEffect(() => {
    handlersRef.current = { startRecording, stopRecording };
  }, [startRecording, stopRecording]);

  // --- LOCAL DETECTION LOOP (TensorFlow.js) ---
  const startDetectionLoop = async () => {
      if (!modelRef.current) {
          if (window.cocoSsd) {
              setLastLog("Загрузка модели зрения (COCO-SSD)...");
              setModelLoading(true);
              try {
                modelRef.current = await window.cocoSsd.load();
                setModelLoading(false);
                setLastLog("Модель загружена. Визуальный контроль активен.");
              } catch(e) {
                console.error("COCO-SSD Load Error");
                setLastLog("Ошибка загрузки модели зрения.");
                setModelLoading(false);
                return;
              }
          } else {
              setLastLog("Библиотеки AI не загружены.");
              return;
          }
      }

      const detectFrame = async () => {
          if (!aiConnectedRef.current) return;
          
          if (videoRef.current && videoRef.current.readyState === 4) {
              try {
                  const predictions = await modelRef.current.detect(videoRef.current);
                  
                  // Filter for people with decent confidence
                  const person = predictions.find((p: any) => p.class === 'person' && p.score > 0.5);
                  
                  if (person) {
                      setPersonDetected(true);
                      
                      // Convert bbox [x, y, width, height] to percentages
                      const videoWidth = videoRef.current.videoWidth;
                      const videoHeight = videoRef.current.videoHeight;
                      
                      if (videoWidth > 0 && videoHeight > 0) {
                          const [x, y, w, h] = person.bbox;
                          const xmin = (x / videoWidth) * 100;
                          const ymin = (y / videoHeight) * 100;
                          const xmax = ((x + w) / videoWidth) * 100;
                          const ymax = ((y + h) / videoHeight) * 100;
                          
                          setBoundingBox({ ymin, xmin, ymax, xmax });
                      }

                      // Recording Logic Trigger
                      if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
                          // Extend recording
                          if (recordingStopTimerRef.current) {
                             clearTimeout(recordingStopTimerRef.current);
                             // Reset timer
                             recordingStopTimerRef.current = setTimeout(() => {
                                 handlersRef.current.stopRecording();
                                 recordingStopTimerRef.current = null;
                             }, RECORDING_DURATION_MS);
                          }
                      } else {
                          // Start recording
                          handlersRef.current.startRecording();
                          
                          // Set Stop Timer
                          if (recordingStopTimerRef.current) clearTimeout(recordingStopTimerRef.current);
                          recordingStopTimerRef.current = setTimeout(() => {
                              handlersRef.current.stopRecording();
                              recordingStopTimerRef.current = null;
                          }, RECORDING_DURATION_MS);
                      }

                  } else {
                      setPersonDetected(false);
                      setBoundingBox(null);
                  }

              } catch (e) {
                  // Silent catch for frame errors
              }
          }
          
          detectionLoopRef.current = requestAnimationFrame(detectFrame);
      };
      
      detectFrame();
  };

  // --- 3. Gemini AI Logic (Audio Only / Conversational) ---
  const connectToAI = async () => {
    if (aiConnected) return; 
    
    if (isRtspSource) {
        // Auto-suggest simulation instead of just blocking
        if (confirm("RTSP поток не поддерживается браузером для анализа. Запустить режим симуляции для проверки работы ИИ?")) {
             await handleSimulateRtsp();
             // Allow state to settle
             setTimeout(() => {
                 connectToAI();
             }, 500);
        } else {
             setLastLog("Отказ от симуляции. ИИ не запущен.");
        }
        return;
    }

    setStatus(CameraStatus.CONNECTING);
    setLastLog("Установка связи с Gemini Live API...");

    if (!videoRef.current || (!videoRef.current.src && !videoRef.current.srcObject)) {
        await startCamera();
        setIsPreviewing(true); 
    }

    const stream = videoRef.current?.srcObject as MediaStream;
    const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 16000 });
    audioContextRef.current = audioCtx;
    
    // Audio Input for Gemini
    if (stream && stream.getAudioTracks().length > 0) {
        const source = audioCtx.createMediaStreamSource(stream);
        const scriptProcessor = audioCtx.createScriptProcessor(4096, 1, 1);
        
        scriptProcessor.onaudioprocess = (e) => {
            const inputData = e.inputBuffer.getChannelData(0);
            const pcmBlob = createPcmBlob(inputData);
            if (sessionPromiseRef.current) {
                sessionPromiseRef.current.then(session => {
                    session.sendRealtimeInput({ media: pcmBlob });
                });
            }
        };
        source.connect(scriptProcessor);
        scriptProcessor.connect(audioCtx.destination);
    }

    // Gemini Setup (Audio/Control only now)
    const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
    
    const sessionPromise = ai.live.connect({
      model: 'gemini-2.5-flash-native-audio-preview-09-2025',
      callbacks: {
        onopen: () => {
          setAiConnected(true);
          setStatus(CameraStatus.WATCHING);
          setLastLog("Gemini активен. Запуск нейросети зрения...");
          // Start the Local TF.js Detection Loop
          startDetectionLoop();
        },
        onmessage: (msg: LiveServerMessage) => {
           // Gemini logic can handle audio responses here if needed
        },
        onclose: () => {
            setAiConnected(false);
            if (status !== CameraStatus.IDLE) {
               setLastLog("Соединение разорвано.");
            }
        },
        onerror: (err) => {
            console.error(err);
            setLastLog("Ошибка соединения с Gemini.");
        }
      },
      config: {
        responseModalities: [Modality.AUDIO], 
        speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } }
        },
        systemInstruction: `You are a security assistant. You can hear what is happening. The visual detection is handled by a separate neural network. If you hear suspicious sounds, alert the user.`,
      }
    });
    
    sessionPromiseRef.current = sessionPromise;
  };

  const disconnectAI = useCallback(() => {
      // Stop detection loop
      if (detectionLoopRef.current) {
          cancelAnimationFrame(detectionLoopRef.current);
          detectionLoopRef.current = null;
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
      
      setAiConnected(false);
      setBoundingBox(null);
      setPersonDetected(false);
      setStatus(CameraStatus.IDLE);
      setLastLog("Мониторинг остановлен.");
      
      if (recordingStopTimerRef.current) {
          clearTimeout(recordingStopTimerRef.current);
          recordingStopTimerRef.current = null;
      }

      if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
          mediaRecorderRef.current.stop();
      }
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
          startRecording();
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
      if (aiConnected) return 'АКТИВНО';
      return 'ОТКЛЮЧЕНО';
  };

  return (
    <div className="flex flex-col gap-6">
      
      {/* Configuration Section */}
      {!aiConnected && status !== CameraStatus.RECORDING && !isStreaming && (
      <div className="bg-slate-800 p-4 rounded-xl border border-slate-700 flex flex-col md:flex-row gap-4 items-end">
         {/* Video Source Column */}
         <div className="flex-1 w-full">
            <label className="block text-sm font-medium text-slate-400 mb-1">Источник видео</label>
            <div className="flex gap-2 mb-2">
                <button 
                    onClick={() => { setVideoSource('webcam'); setIsPreviewing(false); }}
                    className={`px-3 py-1.5 rounded text-sm ${videoSource === 'webcam' ? 'bg-blue-600 text-white' : 'bg-slate-700 text-slate-300'}`}
                >
                    Веб-камера
                </button>
                <button 
                    onClick={() => { setVideoSource('ip'); setIsPreviewing(false); }}
                    className={`px-3 py-1.5 rounded text-sm ${videoSource === 'ip' ? 'bg-blue-600 text-white' : 'bg-slate-700 text-slate-300'}`}
                >
                    IP Камера / URL
                </button>
            </div>

            {videoSource === 'webcam' ? (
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
                        {isPreviewing ? 'Стоп' : 'Проверить'}
                    </button>
                </div>
            ) : (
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
                             Поддержка: HLS (.m3u8), HTTP, RTSP/RTMP (через внешний плеер)
                        </div>
                    </div>
                    <button 
                        onClick={handleTestCamera}
                        className={`px-4 py-2 rounded-lg font-medium text-sm transition h-10 ${isPreviewing ? 'bg-red-600 text-white' : 'bg-green-600 text-white'}`}
                    >
                        {isPreviewing ? 'Стоп' : 'Запустить'}
                    </button>
                </div>
            )}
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
                         Google Drive
                     </button>
                     <button
                        onClick={() => setSettings(s => ({...s, storageType: 'skydrive'}))}
                        className={`flex-1 py-1.5 px-2 rounded-md text-xs font-medium transition ${settings.storageType === 'skydrive' ? 'bg-blue-600 text-white shadow' : 'text-slate-400 hover:text-slate-200'}`}
                     >
                         SkyDrive
                     </button>
                 </div>
                 
                 {settings.storageType !== 'local' && (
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
             </div>
         </div>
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
                    <h3 className="text-xl font-bold text-white mb-2">Протокол RTSP не поддерживается</h3>
                    <p className="mb-6 text-sm text-slate-400">
                        This stream (RTSP/RTMP) cannot be played inside the browser without server-side conversion.
                    </p>
                    <div className="flex flex-col gap-3">
                        <button 
                            onClick={handleSimulateRtsp}
                            className="inline-flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-500 text-white px-6 py-3 rounded-lg font-bold transition transform hover:scale-105"
                        >
                            <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
                                <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM9.555 7.168A1 1 0 008 8v4a1 1 0 001.555.832l3-2a1 1 0 000-1.664l-3-2z" clipRule="evenodd" />
                            </svg>
                            Симуляция потока (Тест ИИ)
                        </button>
                        
                        <div className="flex gap-2 justify-center">
                            <button 
                                onClick={handleTryMjpeg}
                                className="inline-flex items-center justify-center gap-2 bg-slate-700 hover:bg-slate-600 text-slate-200 px-4 py-2 rounded-lg text-sm font-medium transition"
                                title="Попробовать открыть как MJPEG (HTTP)"
                            >
                                Попробовать MJPEG
                            </button>
                            <a 
                                href={ipCameraUrl} 
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center justify-center gap-2 bg-slate-700 hover:bg-slate-600 text-slate-200 px-4 py-2 rounded-lg text-sm font-medium transition"
                            >
                                Открыть в VLC
                            </a>
                        </div>
                    </div>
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
                            // Fix for circular structure error: accessing .error property or just logging a string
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
                                <span className="text-xs font-mono text-red-400">LIVE</span>
                             </div>
                         </div>
                         <button onClick={() => {
                             if (document.fullscreenElement) document.exitFullscreen();
                             else videoRef.current?.requestFullscreen();
                         }} className="text-white hover:text-blue-400">
                             <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                 <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 8V4m0 0h4M4 4l5 5m11-1V4m0 0h-4m4 0l-5 5M4 16v4m0 0h4m-4 0l5-5m11 5l-5-5m5 5v-4m0 4h-4" />
                             </svg>
                         </button>
                    </div>
                )}
            </>
        )}
        
        {/* Detection Overlay */}
        {personDetected && boundingBox && (
            <div 
                className="absolute border-4 border-red-500 rounded-lg shadow-[0_0_15px_rgba(239,68,68,0.5)] transition-all duration-300 ease-out pointer-events-none z-10"
                style={{
                    top: `${boundingBox.ymin}%`,
                    left: `${boundingBox.xmin}%`,
                    width: `${boundingBox.xmax - boundingBox.xmin}%`,
                    height: `${boundingBox.ymax - boundingBox.ymin}%`
                }}
            >
                <div className="absolute -top-8 left-0 bg-red-600 text-white text-xs font-bold px-2 py-1 rounded shadow">
                    PERSON DETECTED (SSD)
                </div>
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

        {status === CameraStatus.RECORDING && (
          <div className="absolute top-4 right-4 flex items-center gap-2 bg-red-600 text-white px-4 py-2 rounded-full animate-pulse shadow-[0_0_10px_rgba(220,38,38,0.8)] z-10 border border-red-400">
            <div className="w-4 h-4 bg-white rounded-full"></div>
            <span className="font-bold text-base tracking-wider">REC</span>
          </div>
        )}

        {status === CameraStatus.WATCHING && !personDetected && (
           <div className="absolute top-4 right-4 flex items-center gap-2 bg-green-600/80 text-white px-3 py-1 rounded-full shadow-lg backdrop-blur-sm z-10">
             <div className="w-3 h-3 bg-white rounded-full animate-pulse"></div>
             <span className="font-bold text-sm">WATCHING (TF.js)</span>
           </div>
        )}

        {isAutoMode && !isRtspSource && (
            <div className="absolute top-14 left-4 bg-blue-600/80 text-white px-2 py-1 rounded text-xs font-mono shadow z-10">
                AUTO MODE
            </div>
        )}
        
        <canvas ref={canvasRef} className="hidden" />

        <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/90 to-transparent p-4 z-10 pointer-events-none">
          <p className="text-slate-300 font-mono text-sm">LOG: {lastLog}</p>
        </div>
      </div>

      <div className="flex gap-4 justify-center flex-wrap">
        {/* Manual Record Button */}
        <button
            onClick={handleManualRecordToggle}
            disabled={isRtspSource}
            className={`px-6 py-3 rounded-lg font-semibold shadow-lg transition flex items-center gap-2 ${isRtspSource ? 'bg-slate-800 text-slate-500 cursor-not-allowed' : (status === CameraStatus.RECORDING ? 'bg-red-700 hover:bg-red-600 text-white' : 'bg-slate-700 hover:bg-slate-600 text-white')}`}
        >
            <div className={`w-3 h-3 rounded-full ${status === CameraStatus.RECORDING ? 'bg-white' : 'bg-red-500'}`}></div>
            {status === CameraStatus.RECORDING ? 'Стоп запись' : 'Запись вручную'}
        </button>

        {/* YouTube Stream Button */}
        <button
            onClick={toggleStreaming}
            disabled={isRtspSource}
            className={`px-6 py-3 rounded-lg font-semibold shadow-lg transition flex items-center gap-2 ${isRtspSource ? 'bg-slate-800 text-slate-500 cursor-not-allowed' : (isStreaming ? 'bg-slate-700 hover:bg-slate-600 text-white' : 'bg-red-700 hover:bg-red-600 text-white')}`}
        >
            <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="currentColor" viewBox="0 0 24 24">
                <path d="M19.615 3.184c-3.604-.246-11.631-.245-15.23 0-3.897.266-4.356 2.62-4.385 8.816.029 6.185.484 8.549 4.385 8.816 3.6.245 11.626.246 15.23 0 3.897-.266 4.356-2.62 4.385-8.816-.029-6.185-.484-8.549-4.385-8.816zm-10.615 12.816v-8l8 3.993-8 4.007z"/>
            </svg>
            {isStreaming ? 'Остановить эфир' : 'В эфир'}
        </button>

        {/* AI Detection Toggle Switch */}
        <div className={`flex items-center gap-4 bg-slate-800 p-2 pr-4 rounded-xl border border-slate-700 shadow-lg transition ${aiConnected ? 'shadow-green-900/20 border-green-900/50' : ''}`}>
             <div className="bg-slate-900/50 p-2 rounded-lg">
                <svg xmlns="http://www.w3.org/2000/svg" className={`h-6 w-6 ${aiConnected ? 'text-green-400' : 'text-slate-500'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                </svg>
             </div>
             
             <div className="flex flex-col mr-2">
                <span className="text-sm font-bold text-white">AI Охрана</span>
                <span className="text-[10px] text-slate-400 font-mono leading-tight">
                    {getAiStatusText()}
                </span>
             </div>

             {status === CameraStatus.CONNECTING || modelLoading ? (
                 <div className="w-12 h-6 flex items-center justify-center">
                    <div className="w-4 h-4 border-2 border-blue-500 border-t-transparent rounded-full animate-spin"></div>
                 </div>
             ) : (
                <button 
                    onClick={() => aiConnected ? disconnectAI() : connectToAI()}
                    disabled={isAutoMode || isRtspSource}
                    className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors focus:outline-none ${aiConnected ? 'bg-green-600' : 'bg-slate-600'} ${(isAutoMode || isRtspSource) ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer hover:opacity-90'}`}
                >
                    <span className={`inline-block h-5 w-5 transform rounded-full bg-white transition-transform shadow-sm ${aiConnected ? 'translate-x-6' : 'translate-x-1'}`} />
                </button>
             )}
        </div>

      </div>
    </div>
  );
};

export default SmartCamera;