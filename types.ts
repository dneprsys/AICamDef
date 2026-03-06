
export type StorageType = 'local' | 'google_drive' | 'skydrive' | 'telegram';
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

export type VideoSourceType = 'webcam' | 'ip' | 'cloud';

export interface AppSettings {
  storageType: StorageType;
  isGoogleAuthenticated: boolean;
  // New Integrations
  isDockerAuthenticated: boolean;
  isGithubAuthenticated: boolean;
  
  // Cloud Server Settings
  cloudServerUrl?: string;
  cloudApiKey?: string;

  // Telegram Settings
  telegramBotToken?: string;
  telegramChatId?: string;

  notificationEmail: string;
  enablePushNotifications: boolean;
  youtubeStreamKey?: string;
  vlcLocalPath?: string;
  videoQuality: VideoQuality;
  // New recording settings
  preRecordDuration: number; // Seconds to keep in buffer before detection
  postRecordDuration: number; // Seconds to record after detection (Cooldown)
  detectionThreshold: number; // Confidence threshold (0.0 - 1.0)
}
