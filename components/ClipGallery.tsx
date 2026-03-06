import React, { useState } from 'react';
import { RecordedClip } from '../types';

interface ClipGalleryProps {
  clips: RecordedClip[];
  onDelete: (id: string) => void;
}

const ClipGallery: React.FC<ClipGalleryProps> = ({ clips, onDelete }) => {
  const [uploadingId, setUploadingId] = useState<string | null>(null);

  const simulateGoogleDriveUpload = (clipId: string) => {
    setUploadingId(clipId);
    setTimeout(() => {
        alert("Запись успешно загружена на Google Disk (Симуляция)");
        setUploadingId(null);
    }, 2000);
  };

  const formatDuration = (ms: number) => {
    const totalSeconds = Math.round(ms / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    
    if (minutes > 0) {
        return `${minutes} мин ${seconds} сек`;
    }
    return `${seconds} сек`;
  };

  const getExtension = (mimeType?: string) => {
      if (!mimeType) return 'webm';
      if (mimeType.includes('mp4')) return 'mp4';
      if (mimeType.includes('quicktime')) return 'mov';
      if (mimeType.includes('x-matroska')) return 'mkv';
      return 'webm';
  };

  if (clips.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-slate-500 p-8 border-2 border-dashed border-slate-700 rounded-lg">
        <svg xmlns="http://www.w3.org/2000/svg" className="h-12 w-12 mb-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
        </svg>
        <p>Записей пока нет. Активируйте ИИ для обнаружения.</p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
      {clips.map((clip) => {
        const ext = getExtension(clip.mimeType);
        
        return (
        <div key={clip.id} className="bg-slate-800 rounded-lg overflow-hidden shadow-lg border border-slate-700">
          <video 
            src={clip.url} 
            controls 
            className="w-full aspect-video object-cover bg-black"
          />
          <div className="p-3">
            <div className="flex justify-between items-start mb-2">
                <div>
                    <p className="text-sm font-semibold text-slate-200">
                        {new Date(clip.timestamp).toLocaleTimeString()}
                    </p>
                    <p className="text-xs text-slate-400 mt-0.5">
                        {new Date(clip.timestamp).toLocaleString()}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                        Длительность: {formatDuration(clip.duration)} • <span className="uppercase">{ext}</span>
                    </p>
                </div>
            </div>
            
            <div className="flex gap-2 border-t border-slate-700 pt-3">
                 <div className="flex-1 flex gap-1">
                    <a
                      href={clip.url}
                      download={`recording-${clip.timestamp}.${ext}`}
                      className="flex-1 text-center bg-slate-700 hover:bg-slate-600 text-white text-xs py-2 rounded transition flex items-center justify-center gap-1"
                      title="Скачать на устройство"
                    >
                        <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                        </svg>
                        Скачать
                    </a>
                    {/* If it's WebM, offer MP4 download (force extension) */}
                    {ext === 'webm' && (
                        <a
                         href={clip.url}
                         download={`recording-${clip.timestamp}.mp4`}
                         className="px-2 bg-slate-700 hover:bg-slate-600 text-slate-300 text-xs py-2 rounded transition flex items-center justify-center font-bold"
                         title="Сохранить как MP4 (экспериментально)"
                        >
                            MP4
                        </a>
                    )}
                 </div>

                 <button
                  onClick={() => simulateGoogleDriveUpload(clip.id)}
                  disabled={uploadingId === clip.id}
                  className="flex-1 text-center bg-blue-600 hover:bg-blue-500 disabled:bg-blue-800 text-white text-xs py-2 rounded transition flex items-center justify-center gap-1"
                  title="Сохранить на Google Disk"
                 >
                    {uploadingId === clip.id ? (
                        <span className="animate-spin h-4 w-4 border-2 border-white border-t-transparent rounded-full"></span>
                    ) : (
                        <svg viewBox="0 0 87.3 78" className="h-4 w-4">
                            <path d="M6.6 66.85l3.85 6.65c.8 1.4 1.95 2.5 3.3 3.3l13.75-23.8h-27.5c0 1.55.4 3.1 1.2 4.5z" fill="#0066da"/>
                            <path d="M43.65 25l13.75-23.8c-1.35-.8-2.9-1.2-4.5-1.2h-18.5c-1.6 0-3.15.45-4.5 1.2l13.75 23.8z" fill="#00ac47"/>
                            <path d="M73.55 76.8c1.35-.8 2.5-1.9 3.3-3.3l3.85-6.65c.8-1.4 1.2-2.95 1.2-4.5h-27.5l13.75 23.8c1.55 0 3.1-.4 4.4-1.2z" fill="#ea4335"/>
                            <path d="M43.65 25L29.9 1.2c-1.35.8-2.5 1.9-3.3 3.3l-20 34.6c-.8 1.4-1.2 2.95-1.2 4.5h27.5L43.65 25z" fill="#00832d"/>
                            <path d="M43.65 25h27.5c0-1.55-.4-3.1-1.2-4.5l-20-34.6c-.8-1.4-1.95-2.5-3.3-3.3L43.65 25z" fill="#2684fc"/>
                            <path d="M73.55 76.8L59.8 52.95h-27.5l13.75 23.8c1.35.8 2.9 1.2 4.5 1.2h18.5c1.6 0 3.15-.45 4.5-1.2z" fill="#ffba00"/>
                        </svg>
                    )}
                    Disk
                 </button>

                <button
                  onClick={() => onDelete(clip.id)}
                  className="text-red-400 hover:text-red-300 p-2 hover:bg-red-400/10 rounded-full transition"
                  title="Удалить"
                >
                  <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                  </svg>
                </button>
            </div>
          </div>
        </div>
      );
     })}
    </div>
  );
};

export default ClipGallery;