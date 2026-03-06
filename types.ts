
export type StorageType = 'local' | 'google_drive' | 'skydrive';
export type VideoQuality = 'low' | 'medium' | 'high';

export interface RecordedClip {
  id: string;
  url: string;
  timestamp: number;
  duration: number;
  thumbnail?: string;
  // Fix: Use StorageType to match AppSettings.storageType
  storageLocation: StorageType;
  mimeType?: string;
}

export enum CameraStatus {
  IDLE = 'IDLE',
  CONNECTING = 'CONNECTING',
  WATCHING = 'WATCHING',
  RECORDING = 'RECORDING',
  ERROR = 'ERROR'
}

export interface ScheduleRule {
  id: string;
  dayOfWeek: number; // 0 = Sunday, 1 = Monday, etc.
  startTime: string; // "HH:MM"
  endTime: string;   // "HH:MM"
  isActive: boolean;
}

export type VideoSourceType = 'webcam' | 'ip';

export interface AppSettings {
  storageType: StorageType;
  isGoogleAuthenticated: boolean;
  notificationEmail: string;
  enablePushNotifications: boolean;
  youtubeStreamKey?: string;
  vlcLocalPath?: string;
  videoQuality: VideoQuality;
}