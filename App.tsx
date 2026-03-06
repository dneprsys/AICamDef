
import React, { useState, useEffect } from 'react';
import SmartCamera from './components/SmartCamera';
import ClipGallery from './components/ClipGallery';
import CalendarSchedule from './components/CalendarSchedule';
import SettingsTab from './components/SettingsTab';
import { RecordedClip, ScheduleRule, AppSettings } from './types';

const App: React.FC = () => {
  const [clips, setClips] = useState<RecordedClip[]>([]);
  const [schedule, setSchedule] = useState<ScheduleRule[]>([]);
  const [isAutoMode, setIsAutoMode] = useState(false);
  const [activeTab, setActiveTab] = useState<'camera' | 'gallery' | 'calendar' | 'settings'>('camera');
  
  // App Settings State - Load from LocalStorage if available
  const [settings, setSettings] = useState<AppSettings>(() => {
    try {
        const saved = localStorage.getItem('appSettings');
        if (saved) {
            const parsed = JSON.parse(saved);
            // Migration for existing settings
            if (!parsed.videoQuality) parsed.videoQuality = 'medium';
            if (parsed.preRecordDuration === undefined) parsed.preRecordDuration = 5;
            if (parsed.postRecordDuration === undefined) parsed.postRecordDuration = 5;
            if (parsed.isDockerAuthenticated === undefined) parsed.isDockerAuthenticated = false;
            if (parsed.isGithubAuthenticated === undefined) parsed.isGithubAuthenticated = false;
            
            // Update default to 0.7 if undefined or if it matches the old default of 0.5
            if (parsed.detectionThreshold === undefined || parsed.detectionThreshold === 0.5) {
                parsed.detectionThreshold = 0.7;
            }

            // Ensure defaults if missing
            if (!parsed.telegramBotToken) parsed.telegramBotToken = '8539145132:AAEc7D6hPGjRqXYeqHBnrAX7FkVKvevbze0';
            if (!parsed.telegramChatId) parsed.telegramChatId = '294782364';
            return parsed;
        }
    } catch (e) {
        console.error("Failed to load settings", e);
    }
    return {
        storageType: 'local',
        isGoogleAuthenticated: false,
        isDockerAuthenticated: false,
        isGithubAuthenticated: true, // Assuming true since user provided PAT
        
        cloudApiKey: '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', // Storing PAT here or separate field if needed
        telegramBotToken: '8539145132:AAEc7D6hPGjRqXYeqHBnrAX7FkVKvevbze0',
        telegramChatId: '294782364',

        notificationEmail: '',
        enablePushNotifications: false,
        vlcLocalPath: '',
        videoQuality: 'medium',
        preRecordDuration: 5,
        postRecordDuration: 5,
        detectionThreshold: 0.7
    };
  });

  const handleNewClip = (clip: RecordedClip) => {
    setClips((prev) => [clip, ...prev]);
  };

  const handleDeleteClip = (id: string) => {
    setClips((prev) => prev.filter(c => c.id !== id));
  };

  return (
    <div className="min-h-screen bg-slate-900 text-slate-100 flex flex-col font-sans">
      {/* Header */}
      <header className="bg-slate-800 border-b border-slate-700 sticky top-0 z-50">
        <div className="container mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
             <div className="w-8 h-8 bg-gradient-to-tr from-blue-500 to-cyan-400 rounded-lg flex items-center justify-center shadow-lg shadow-blue-500/20">
               <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 text-white" viewBox="0 0 20 20" fill="currentColor">
                 <path d="M10 12a2 2 0 100-4 2 2 0 000 4z" />
                 <path fillRule="evenodd" d="M.458 10C1.732 5.943 5.522 3 10 3s8.268 2.943 9.542 7c-1.274 4.057-5.064 7-9.542 7S1.732 14.057.458 10zM14 10a4 4 0 11-8 0 4 4 0 018 0z" clipRule="evenodd" />
               </svg>
             </div>
             <h1 className="text-xl font-bold tracking-tight hidden md:block">AI Security</h1>
          </div>
          
          <nav className="flex gap-1 bg-slate-700/50 p-1 rounded-lg overflow-x-auto">
            <button 
              onClick={() => setActiveTab('camera')}
              className={`whitespace-nowrap px-4 py-1.5 rounded-md text-sm font-medium transition ${activeTab === 'camera' ? 'bg-slate-600 text-white shadow' : 'text-slate-400 hover:text-slate-200'}`}
            >
              Камера
            </button>
            <button 
              onClick={() => setActiveTab('gallery')}
              className={`whitespace-nowrap px-4 py-1.5 rounded-md text-sm font-medium transition ${activeTab === 'gallery' ? 'bg-slate-600 text-white shadow' : 'text-slate-400 hover:text-slate-200'}`}
            >
              Записи <span className="ml-1 bg-slate-800 px-1.5 py-0.5 rounded-full text-xs">{clips.length}</span>
            </button>
            <button 
              onClick={() => setActiveTab('calendar')}
              className={`whitespace-nowrap px-4 py-1.5 rounded-md text-sm font-medium transition ${activeTab === 'calendar' ? 'bg-slate-600 text-white shadow' : 'text-slate-400 hover:text-slate-200'}`}
            >
              Расписание
            </button>
            <button 
              onClick={() => setActiveTab('settings')}
              className={`whitespace-nowrap px-4 py-1.5 rounded-md text-sm font-medium transition ${activeTab === 'settings' ? 'bg-slate-600 text-white shadow' : 'text-slate-400 hover:text-slate-200'}`}
            >
              Настройки
            </button>
          </nav>
        </div>
      </header>

      {/* Main Content */}
      <main className="container mx-auto px-4 py-6 flex-grow">
        <div className="max-w-4xl mx-auto">
          
          {/* Active Component */}
          <div className={activeTab === 'camera' ? 'block' : 'hidden'}>
             <SmartCamera 
                onNewClip={handleNewClip} 
                schedule={schedule}
                isAutoMode={isAutoMode}
                settings={settings}
                setSettings={setSettings}
             />
          </div>

          <div className={activeTab === 'gallery' ? 'block' : 'hidden'}>
             <ClipGallery clips={clips} onDelete={handleDeleteClip} />
          </div>

          <div className={activeTab === 'calendar' ? 'block' : 'hidden'}>
             <CalendarSchedule 
                schedule={schedule} 
                setSchedule={setSchedule} 
                isAutoMode={isAutoMode}
                setIsAutoMode={setIsAutoMode}
             />
          </div>

          <div className={activeTab === 'settings' ? 'block' : 'hidden'}>
             <SettingsTab 
                settings={settings}
                setSettings={setSettings}
             />
          </div>

        </div>
      </main>

      <footer className="text-center py-6 text-slate-500 text-sm border-t border-slate-800">
        Powered by Gemini Live API & React
      </footer>
    </div>
  );
};

export default App;
