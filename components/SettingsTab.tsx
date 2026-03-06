import React, { useRef } from 'react';
import { AppSettings, StorageType } from '../types';

interface SettingsTabProps {
  settings: AppSettings;
  setSettings: React.Dispatch<React.SetStateAction<AppSettings>>;
}

const SettingsTab: React.FC<SettingsTabProps> = ({ settings, setSettings }) => {
  const fileInputRef = useRef<HTMLInputElement>(null);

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
        // Note: Modern browsers security (fakepath) prevents getting the real full path.
        // We can only get the name. We try to be helpful but warn the user.
        const file = e.target.files[0];
        alert(`Выбран файл: ${file.name}.\n\nВнимание: Из-за настроек безопасности браузера, полный путь к файлу определить невозможно. Пожалуйста, скопируйте путь вручную из проводника.`);
        // We set what we can, usually just the name, but user likely needs to edit it.
        // setSettings(s => ({...s, vlcLocalPath: file.name})); 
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

  return (
    <div className="bg-slate-800 rounded-xl border border-slate-700 p-6 shadow-xl space-y-8 pb-20 relative">
      
      {/* Video Quality Settings */}
      <div>
        <h2 className="text-xl font-bold text-white mb-4 flex items-center gap-2">
            <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6 text-purple-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
            </svg>
            Качество записи
        </h2>
        
        <div className="bg-slate-900/50 p-4 rounded-lg space-y-4">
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
                <p className="text-xs text-slate-500 mt-2">
                   Влияет на размер сохраняемых файлов и нагрузку на процессор при обработке ИИ.
                </p>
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
                        <span className="text-xs text-center opacity-70">OneDrive / Cloud</span>
                    </button>
                </div>
            </div>

            {(settings.storageType === 'google_drive' || settings.storageType === 'skydrive') && (
                <div className="mt-4 p-4 bg-slate-800 rounded border border-slate-600">
                    <div className="flex justify-between items-center">
                        <span className="text-sm text-slate-300">
                            Статус подключения: {settings.isGoogleAuthenticated ? <span className="text-green-400 font-bold">Подключено</span> : <span className="text-red-400">Не подключено</span>}
                        </span>
                        <button 
                            onClick={handleAuthToggle}
                            className={`px-4 py-2 rounded text-sm font-medium ${settings.isGoogleAuthenticated ? 'bg-red-600/20 text-red-400 hover:bg-red-600/40' : 'bg-white text-slate-900 hover:bg-slate-200'}`}
                        >
                            {settings.isGoogleAuthenticated ? 'Выйти' : 'Войти в аккаунт'}
                        </button>
                    </div>
                </div>
            )}
        </div>
      </div>

      {/* VLC Player Settings */}
      <div>
         <h2 className="text-xl font-bold text-white mb-4 flex items-center gap-2">
            <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6 text-orange-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z" />
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            Внешний плеер (VLC)
         </h2>
         <div className="bg-slate-900/50 p-4 rounded-lg space-y-4">
             <div>
                <label className="block text-sm font-medium text-slate-300 mb-1">Путь установки VLC Player</label>
                <div className="flex gap-2">
                    <div className="relative flex-grow">
                        <input 
                            type="text" 
                            value={settings.vlcLocalPath || ''}
                            onChange={(e) => setSettings(s => ({...s, vlcLocalPath: e.target.value}))}
                            placeholder={navigator.userAgent.includes("Win") ? "C:\\Program Files\\VideoLAN\\VLC\\vlc.exe" : "/usr/bin/vlc"}
                            className="w-full bg-slate-800 border border-slate-600 rounded-lg p-2.5 text-white text-sm font-mono focus:ring-orange-500 focus:border-orange-500"
                        />
                    </div>
                    
                    <input 
                        type="file" 
                        ref={fileInputRef} 
                        onChange={handleFileChange}
                        accept=".exe, .app"
                        className="hidden" 
                    />
                    <button 
                        onClick={handleBrowseClick}
                        className="bg-slate-700 hover:bg-slate-600 text-white px-4 py-2 rounded-lg border border-slate-600 text-sm font-medium transition whitespace-nowrap"
                    >
                        Обзор...
                    </button>
                </div>
                <p className="text-xs text-slate-500 mt-1">
                    Укажите локальный путь к исполняемому файлу VLC для интеграции.
                </p>
             </div>
         </div>
      </div>

      {/* YouTube Streaming Settings */}
      <div>
         <h2 className="text-xl font-bold text-white mb-4 flex items-center gap-2">
            <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6 text-red-600" fill="currentColor" viewBox="0 0 24 24">
                <path d="M19.615 3.184c-3.604-.246-11.631-.245-15.23 0-3.897.266-4.356 2.62-4.385 8.816.029 6.185.484 8.549 4.385 8.816 3.6.245 11.626.246 15.23 0 3.897-.266 4.356-2.62 4.385-8.816-.029-6.185-.484-8.549-4.385-8.816zm-10.615 12.816v-8l8 3.993-8 4.007z"/>
            </svg>
            YouTube Трансляция
         </h2>
         <div className="bg-slate-900/50 p-4 rounded-lg space-y-4">
             <div>
                <label className="block text-sm font-medium text-slate-300 mb-1">YouTube Stream Key (Ключ трансляции)</label>
                <div className="relative">
                    <input 
                        type="password" 
                        value={settings.youtubeStreamKey || ''}
                        onChange={(e) => setSettings(s => ({...s, youtubeStreamKey: e.target.value}))}
                        placeholder="xxxx-xxxx-xxxx-xxxx-xxxx"
                        className="w-full bg-slate-800 border border-slate-600 rounded-lg p-2.5 text-white text-sm focus:ring-red-500 focus:border-red-500 font-mono"
                    />
                    <div className="absolute right-3 top-2.5 text-slate-500">
                        <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z" />
                        </svg>
                    </div>
                </div>
                <p className="text-xs text-slate-500 mt-1">
                    Получите ключ в <a href="https://studio.youtube.com/" target="_blank" rel="noreferrer" className="text-blue-400 hover:underline">YouTube Studio</a>. 
                    Нажмите "Начать эфир", скопируйте ключ и вставьте сюда.
                </p>
             </div>
         </div>
      </div>

      {/* Notification Settings */}
      <div>
        <h2 className="text-xl font-bold text-white mb-4 flex items-center gap-2">
            <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6 text-yellow-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
            </svg>
            Уведомления
        </h2>
        <div className="bg-slate-900/50 p-4 rounded-lg space-y-4">
             <div className="flex items-center justify-between">
                <div>
                    <p className="text-sm font-medium text-white">Push-уведомления</p>
                    <p className="text-xs text-slate-400">Получать всплывающие сообщения в браузере</p>
                </div>
                <div className="flex items-center">
                    <input 
                        type="checkbox" 
                        checked={settings.enablePushNotifications}
                        onChange={(e) => {
                            if (e.target.checked) {
                                requestPushPermission();
                            } else {
                                setSettings(s => ({...s, enablePushNotifications: false}));
                            }
                        }}
                        className="w-5 h-5 rounded border-slate-600 bg-slate-700 text-blue-600 focus:ring-blue-500 focus:ring-offset-slate-900"
                    />
                </div>
             </div>

             <div>
                <label className="block text-sm font-medium text-slate-300 mb-1">Email для уведомлений</label>
                <input 
                    type="email" 
                    value={settings.notificationEmail}
                    onChange={(e) => setSettings(s => ({...s, notificationEmail: e.target.value}))}
                    placeholder="user@example.com"
                    className="w-full bg-slate-800 border border-slate-600 rounded-lg p-2.5 text-white text-sm focus:ring-blue-500 focus:border-blue-500"
                />
                <p className="text-xs text-slate-500 mt-1">Мы отправим письмо после окончания записи.</p>
             </div>
        </div>
      </div>

      {/* Save Button */}
      <div className="sticky bottom-0 bg-slate-900 border-t border-slate-700 p-4 -mx-6 -mb-6 mt-8 flex justify-end shadow-lg z-10">
          <button 
            onClick={saveSettings}
            className="bg-green-600 hover:bg-green-500 text-white font-bold py-3 px-8 rounded-lg shadow-lg transform hover:scale-105 transition-all flex items-center gap-2"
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