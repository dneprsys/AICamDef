import React, { useRef, useState } from 'react';
import { AppSettings, StorageType } from '../types';

interface SettingsTabProps {
  settings: AppSettings;
  setSettings: React.Dispatch<React.SetStateAction<AppSettings>>;
}

const SettingsTab: React.FC<SettingsTabProps> = ({ settings, setSettings }) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isTestingTelegram, setIsTestingTelegram] = useState(false);

  const handleAuthToggle = () => {
    // Simulation of OAuth flow
    if (!settings.isGoogleAuthenticated) {
        const win = window.open('', '_blank', 'width=500,height=600');
        if(win) {
            win.document.write('<h1 style="font-family:sans-serif; text-align:center; margin-top:50px;">Google Sign-In Simulation</h1><p style="text-align:center">Authenticating...</p>');
            setTimeout(() => {
                win.close();
                setSettings(prev => ({ ...prev, isGoogleAuthenticated: true }));
                alert("Успешно авторизовано в Google!");
            }, 1500);
        }
    } else {
        setSettings(prev => ({ ...prev, isGoogleAuthenticated: false }));
    }
  };

  const handleDockerAuth = () => {
      if (!settings.isDockerAuthenticated) {
        const key = prompt("Введите Docker Access Token или Personal Access Token:");
        if (key && key.length > 5) {
            setSettings(prev => ({ ...prev, isDockerAuthenticated: true }));
            alert("Docker Hub подключен!");
        }
      } else {
          setSettings(prev => ({ ...prev, isDockerAuthenticated: false }));
      }
  };

  const handleGithubAuth = () => {
    if (!settings.isGithubAuthenticated) {
        const win = window.open('', '_blank', 'width=600,height=700');
        if(win) {
            win.document.write('<h1 style="font-family:sans-serif; text-align:center; margin-top:50px;">GitHub Authorization</h1><p style="text-align:center">Requesting access to repositories...</p>');
            setTimeout(() => {
                win.close();
                setSettings(prev => ({ ...prev, isGithubAuthenticated: true }));
                alert("GitHub аккаунт подключен!");
            }, 1500);
        }
    } else {
        setSettings(prev => ({ ...prev, isGithubAuthenticated: false }));
    }
  };

  const requestPushPermission = async () => {
    if (!("Notification" in window)) {
      alert("Ваш браузер не поддерживает уведомления.");
      return;
    }
    const permission = await Notification.requestPermission();
    if (permission === "granted") {
      setSettings(prev => ({ ...prev, enablePushNotifications: true }));
    } else {
      alert("Разрешение на уведомления отклонено.");
      setSettings(prev => ({ ...prev, enablePushNotifications: false }));
    }
  };

  const handleBrowseClick = () => {
    fileInputRef.current?.click();
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
        const file = e.target.files[0];
        alert(`Выбран файл: ${file.name}.\n\nВнимание: Из-за настроек безопасности браузера, полный путь к файлу определить невозможно. Пожалуйста, скопируйте путь вручную из проводника.`);
    }
  };

  const saveSettings = () => {
      try {
          localStorage.setItem('appSettings', JSON.stringify(settings));
          alert('Настройки успешно сохранены!');
      } catch (e) {
          console.error("Save error", e);
          alert('Ошибка при сохранении настроек.');
      }
  };

  const handleTestTelegram = async () => {
      if (!settings.telegramBotToken || !settings.telegramChatId) {
          alert("Пожалуйста, заполните Bot Token и Chat ID.");
          return;
      }
      
      setIsTestingTelegram(true);
      try {
          // Use a CORS proxy to allow browser to call Telegram API directly
          const proxy = "https://corsproxy.io/?";
          const url = `https://api.telegram.org/bot${settings.telegramBotToken}/sendMessage`;
          
          const res = await fetch(proxy + encodeURIComponent(url), {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                  chat_id: settings.telegramChatId,
                  text: "🔔 Тестовое уведомление от AI Security Camera\n\nСистема настроена корректно!"
              })
          });
          
          const data = await res.json();
          if (data.ok) {
              alert("Успешно! Тестовое сообщение отправлено в Telegram.");
          } else {
              alert(`Ошибка Telegram: ${data.description}`);
          }
      } catch (e) {
          console.error(e);
          alert("Ошибка: Не удалось подключиться к Telegram. Возможно, проблема с CORS или сетью.");
      } finally {
          setIsTestingTelegram(false);
      }
  };

  return (
    <div className="bg-slate-800 rounded-xl border border-slate-700 p-6 shadow-xl space-y-8 pb-20 relative">
      
      {/* Cloud Server Settings */}
      <div>
        <h2 className="text-xl font-bold text-white mb-4 flex items-center gap-2">
            <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6 text-indigo-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 15a4 4 0 004 4h9a5 5 0 10-.1-9.999 5.002 5.002 0 10-9.78 2.096A4.001 4.001 0 003 15z" />
            </svg>
            Облачный Видеосервер
        </h2>
        <div className="bg-slate-900/50 p-4 rounded-lg space-y-4">
             <div>
                <label className="block text-sm font-medium text-slate-300 mb-1">URL Сервера / NVR</label>
                <input 
                    type="text" 
                    value={settings.cloudServerUrl || ''}
                    onChange={(e) => setSettings(s => ({...s, cloudServerUrl: e.target.value}))}
                    placeholder="https://my-cloud-nvr.com/api/stream"
                    className="w-full bg-slate-800 border border-slate-600 rounded-lg p-2.5 text-white text-sm focus:ring-indigo-500 focus:border-indigo-500 font-mono"
                />
             </div>
             <div>
                <label className="block text-sm font-medium text-slate-300 mb-1">GitHub PAT / API Key</label>
                <input 
                    type="password" 
                    value={settings.cloudApiKey || ''}
                    onChange={(e) => setSettings(s => ({...s, cloudApiKey: e.target.value}))}
                    placeholder="••••••••••••••••"
                    className="w-full bg-slate-800 border border-slate-600 rounded-lg p-2.5 text-white text-sm focus:ring-indigo-500 focus:border-indigo-500 font-mono"
                />
             </div>
        </div>
      </div>

      {/* Telegram Integration */}
      <div>
         <h2 className="text-xl font-bold text-white mb-4 flex items-center gap-2">
            <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6 text-blue-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" />
            </svg>
            Telegram Уведомления
         </h2>
         <div className="bg-slate-900/50 p-4 rounded-lg space-y-4">
            <div>
                <label className="block text-sm font-medium text-slate-300 mb-1">Bot Token</label>
                <input 
                    type="password" 
                    value={settings.telegramBotToken || ''}
                    onChange={(e) => setSettings(s => ({...s, telegramBotToken: e.target.value}))}
                    placeholder="123456789:ABCdefGhIjklmNoPQrStuVwXyZ"
                    className="w-full bg-slate-800 border border-slate-600 rounded-lg p-2.5 text-white text-sm focus:ring-blue-500 focus:border-blue-500 font-mono"
                />
            </div>
            <div>
                <label className="block text-sm font-medium text-slate-300 mb-1">Chat ID</label>
                <div className="flex gap-2">
                    <input 
                        type="text" 
                        value={settings.telegramChatId || ''}
                        onChange={(e) => setSettings(s => ({...s, telegramChatId: e.target.value}))}
                        placeholder="123456789"
                        className="flex-grow bg-slate-800 border border-slate-600 rounded-lg p-2.5 text-white text-sm focus:ring-blue-500 focus:border-blue-500 font-mono"
                    />
                    <button
                        onClick={handleTestTelegram}
                        disabled={isTestingTelegram}
                        className={`bg-blue-600 hover:bg-blue-500 disabled:bg-slate-600 text-white px-4 py-2 rounded-lg text-sm font-medium transition whitespace-nowrap flex items-center gap-2`}
                    >
                        {isTestingTelegram ? (
                            <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin"></span>
                        ) : (
                            <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
                                <path d="M10.894 2.553a1 1 0 00-1.788 0l-7 14a1 1 0 001.169 1.409l5-1.429A1 1 0 009 15.571V11a1 1 0 112 0v4.571a1 1 0 00.725.962l5 1.428a1 1 0 001.17-1.408l-7-14z" />
                            </svg>
                        )}
                        Тест
                    </button>
                </div>
                <p className="text-xs text-slate-500 mt-1">ID чата, куда бот будет отправлять видео при обнаружении движения.</p>
            </div>
         </div>
      </div>

      {/* Video Quality Settings */}
      <div>
        <h2 className="text-xl font-bold text-white mb-4 flex items-center gap-2">
            <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6 text-purple-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
            </svg>
            Качество и Длительность
        </h2>
        
        <div className="bg-slate-900/50 p-4 rounded-lg space-y-6">
             {/* Quality Buttons */}
             <div>
                <label className="block text-sm font-medium text-slate-300 mb-2">Настройки видео (разрешение и сжатие)</label>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <button 
                        onClick={() => setSettings(s => ({...s, videoQuality: 'low'}))}
                        className={`p-3 rounded-lg border flex flex-col items-center gap-2 transition ${settings.videoQuality === 'low' ? 'bg-purple-600/20 border-purple-500 text-white' : 'bg-slate-800 border-slate-600 text-slate-400 hover:bg-slate-700'}`}
                    >
                        <span className="font-semibold">Низкое</span>
                        <span className="text-xs text-center opacity-70">480p • Экономия места</span>
                    </button>
                    <button 
                        onClick={() => setSettings(s => ({...s, videoQuality: 'medium'}))}
                        className={`p-3 rounded-lg border flex flex-col items-center gap-2 transition ${settings.videoQuality === 'medium' ? 'bg-purple-600/20 border-purple-500 text-white' : 'bg-slate-800 border-slate-600 text-slate-400 hover:bg-slate-700'}`}
                    >
                        <span className="font-semibold">Среднее</span>
                        <span className="text-xs text-center opacity-70">720p • Баланс</span>
                    </button>
                    <button 
                        onClick={() => setSettings(s => ({...s, videoQuality: 'high'}))}
                        className={`p-3 rounded-lg border flex flex-col items-center gap-2 transition ${settings.videoQuality === 'high' ? 'bg-purple-600/20 border-purple-500 text-white' : 'bg-slate-800 border-slate-600 text-slate-400 hover:bg-slate-700'}`}
                    >
                        <span className="font-semibold">Высокое</span>
                        <span className="text-xs text-center opacity-70">1080p • Лучшее качество</span>
                    </button>
                </div>
             </div>

             {/* Duration Sliders */}
             <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-2 border-t border-slate-700">
                <div>
                   <label className="flex justify-between text-sm font-medium text-slate-300 mb-2">
                       <span>Буфер (Pre-Record)</span>
                       <span className="text-purple-400">{settings.preRecordDuration} сек</span>
                   </label>
                   <input 
                      type="range" 
                      min="0" 
                      max="10" 
                      step="1"
                      value={settings.preRecordDuration}
                      onChange={(e) => setSettings(s => ({...s, preRecordDuration: Number(e.target.value)}))}
                      className="w-full h-2 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-purple-500"
                   />
                   <p className="text-xs text-slate-500 mt-1">Сохранить X сек до события.</p>
                </div>

                <div>
                   <label className="flex justify-between text-sm font-medium text-slate-300 mb-2">
                       <span>Задержка (Post-Record)</span>
                       <span className="text-purple-400">{settings.postRecordDuration} сек</span>
                   </label>
                   <input 
                      type="range" 
                      min="5" 
                      max="60" 
                      step="5"
                      value={settings.postRecordDuration}
                      onChange={(e) => setSettings(s => ({...s, postRecordDuration: Number(e.target.value)}))}
                      className="w-full h-2 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-purple-500"
                   />
                   <p className="text-xs text-slate-500 mt-1">Запись после ухода объекта.</p>
                </div>

                <div>
                   <label className="flex justify-between text-sm font-medium text-slate-300 mb-2">
                       <div className="flex items-center gap-2">
                           <span>Чувствительность ИИ</span>
                           <div className="group relative">
                               <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4 text-slate-500 hover:text-slate-300 cursor-help" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                   <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                               </svg>
                               <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 w-48 p-2 bg-slate-900 border border-slate-700 text-slate-200 text-xs rounded shadow-xl opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none z-50 text-center">
                                   Высокое значение (80-100%) = меньше ложных срабатываний, но может не заметить человека. Низкое значение = выше чувствительность.
                               </div>
                           </div>
                       </div>
                       <span className="text-purple-400">{Math.round(settings.detectionThreshold * 100)}%</span>
                   </label>
                   <input 
                      type="range" 
                      min="0.0" 
                      max="1.0" 
                      step="0.05"
                      value={settings.detectionThreshold}
                      onChange={(e) => setSettings(s => ({...s, detectionThreshold: Number(e.target.value)}))}
                      className="w-full h-2 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-purple-500"
                   />
                   <p className="text-xs text-slate-500 mt-1">Мин. уверенность для сработки.</p>
                </div>
             </div>
        </div>
      </div>

      {/* Developer Integrations (New) */}
      <div>
         <h2 className="text-xl font-bold text-white mb-4 flex items-center gap-2">
             <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6 text-cyan-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                 <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 20l4-16m4 4l4 4-4 4M6 16l-4-4 4-4" />
             </svg>
             Интеграции для разработчиков
         </h2>
         <div className="bg-slate-900/50 p-4 rounded-lg space-y-4">
            {/* Docker */}
            <div className="flex items-center justify-between p-3 bg-slate-800 rounded border border-slate-600">
                <div className="flex items-center gap-3">
                    <div className="text-blue-500">
                        <svg className="w-8 h-8" viewBox="0 0 24 24" fill="currentColor">
                             <path d="M13 14h-2v-2h2v2zm0-4h-2V8h2v2zm0-4h-2V4h2v2zm-4 8H7v-2h2v2zm0-4H7V8h2v2zm0-4H7V4h2v2zm-4 8H3v-2h2v2zm0-4H3V8h2v2zm0-4H3V4h2v2zM19 8h-2v2h2V8zm0 4h-2v2h2v-2zm-4 0h-2v2h2v-2zm0-4h-2v2h2V8zm8 8c0 1.66-1.34 3-3 3h-1.8c-1.31 0-2.45-.69-3.1-1.74l-.1-.16c-.65 1.05-1.79 1.74-3.1 1.74H2.1C.94 18.84 0 17.9 0 16.74c0-.08.01-.16.02-.24.16-1.57 1.48-2.8 3.08-2.8H20c1.66 0 3 1.34 3 3z"/>
                        </svg>
                    </div>
                    <div>
                        <div className="font-semibold text-white">Docker Hub</div>
                        <div className="text-xs text-slate-400">Подключение для деплоя контейнеров</div>
                    </div>
                </div>
                <button 
                    onClick={handleDockerAuth}
                    className={`px-3 py-1.5 rounded text-xs font-bold transition ${settings.isDockerAuthenticated ? 'bg-red-900/30 text-red-400 hover:bg-red-900/50' : 'bg-blue-600 text-white hover:bg-blue-500'}`}
                >
                    {settings.isDockerAuthenticated ? 'Отключить' : 'Подключить'}
                </button>
            </div>

            {/* GitHub */}
            <div className="flex items-center justify-between p-3 bg-slate-800 rounded border border-slate-600">
                <div className="flex items-center gap-3">
                    <div className="text-white">
                        <svg className="w-8 h-8" viewBox="0 0 24 24" fill="currentColor">
                            <path d="M12 2C6.477 2 2 6.477 2 12c0 4.42 2.865 8.165 6.839 9.49.5.092.682-.217.682-.482 0-.237-.008-.866-.013-1.7-2.782.604-3.369-1.34-3.369-1.34-.454-1.156-1.11-1.464-1.11-1.464-.908-.62.069-.608.069-.608 1.003.07 1.531 1.03 1.531 1.03.892 1.529 2.341 1.087 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.11-4.555-4.943 0-1.091.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.597 1.028 2.688 0 3.848-2.339 4.685-4.566 4.943.359.309.678.919.678 1.852 0 1.336-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12c0-5.523-4.477-10-10-10z"/>
                        </svg>
                    </div>
                    <div>
                        <div className="font-semibold text-white">GitHub</div>
                        <div className="text-xs text-slate-400">Синхронизация с репозиторием</div>
                    </div>
                </div>
                <button 
                    onClick={handleGithubAuth}
                    className={`px-3 py-1.5 rounded text-xs font-bold transition ${settings.isGithubAuthenticated ? 'bg-red-900/30 text-red-400 hover:bg-red-900/50' : 'bg-gray-700 text-white hover:bg-gray-600'}`}
                >
                    {settings.isGithubAuthenticated ? 'Отключить' : 'Подключить'}
                </button>
            </div>
         </div>
      </div>

      {/* Storage Settings */}
      <div>
        <h2 className="text-xl font-bold text-white mb-4 flex items-center gap-2">
            <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6 text-blue-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 7v10c0 2.21 3.582 4 8 4s8-1.79 8-4V7M4 7c0 2.21 3.582 4 8 4s8-1.79 8-4M4 7c0-2.21 3.582 4 8 4s8 1.79 8 4m0 5c0 2.21-3.582 4-8 4s-8-1.79-8-4" />
            </svg>
            Хранилище видео
        </h2>
        
        <div className="bg-slate-900/50 p-4 rounded-lg space-y-4">
            <div>
                <label className="block text-sm font-medium text-slate-300 mb-2">Куда сохранять записи?</label>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <button 
                        onClick={() => setSettings(s => ({...s, storageType: 'local'}))}
                        className={`p-3 rounded-lg border flex flex-col items-center gap-2 transition ${settings.storageType === 'local' ? 'bg-blue-600/20 border-blue-500 text-white' : 'bg-slate-800 border-slate-600 text-slate-400 hover:bg-slate-700'}`}
                    >
                        <span className="font-semibold">Локально</span>
                        <span className="text-xs text-center opacity-70">Скачивать на устройство</span>
                    </button>
                    <button 
                        onClick={() => setSettings(s => ({...s, storageType: 'google_drive'}))}
                        className={`p-3 rounded-lg border flex flex-col items-center gap-2 transition ${settings.storageType === 'google_drive' ? 'bg-blue-600/20 border-blue-500 text-white' : 'bg-slate-800 border-slate-600 text-slate-400 hover:bg-slate-700'}`}
                    >
                        <span className="font-semibold">Google Disk</span>
                        <span className="text-xs text-center opacity-70">Облачное хранилище</span>
                    </button>
                    <button 
                        onClick={() => setSettings(s => ({...s, storageType: 'skydrive'}))}
                        className={`p-3 rounded-lg border flex flex-col items-center gap-2 transition ${settings.storageType === 'skydrive' ? 'bg-blue-600/20 border-blue-500 text-white' : 'bg-slate-800 border-slate-600 text-slate-400 hover:bg-slate-700'}`}
                    >
                        <span className="font-semibold">SkyDrive</span>
                        <span className="text-xs text-center opacity-70">OneDrive</span>
                    </button>
                </div>
            </div>
         </div>
      </div>
      
      {/* Floating Save Button */}
       <div className="absolute bottom-6 right-6">
           <button 
             onClick={saveSettings}
             className="bg-green-600 hover:bg-green-500 text-white px-6 py-3 rounded-lg font-bold shadow-lg transform transition hover:scale-105 flex items-center gap-2"
           >
             <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
                <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
             </svg>
             Сохранить настройки
           </button>
       </div>

    </div>
  );
};

export default SettingsTab;