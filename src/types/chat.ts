export type EngineFamily = 'pro' | 'vision' | 'spark' | 'mini' | 'swift' | 'titan';

export interface GoffaModel {
  id: string;
  name: string;
  family: EngineFamily;
  subtitle: string;
  supportsImages: boolean;
  supportsImageGeneration: boolean;
  supportsReasoning: boolean;
  maxImageDimension: number;
  recommendedFor?: string;
}

export interface ChatImage {
  id: string;
  name: string;
  mimeType: string;
  dataUrl: string;
  moderationToken?: string;
}

export interface GeneratedImageItem {
  id: string;
  status: 'pending' | 'partial' | 'success' | 'error';
  dataUrl?: string;
  prompt?: string;
  width?: number;
  height?: number;
  format?: string;
  error?: string;
}

export type ChatPhaseStatus =
  | 'idle'
  | 'checking'
  | 'searching'
  | 'thinking'
  | 'generating_image'
  | 'writing';

export type VoiceLanguagePreference = 'auto' | 'ur-PK' | 'hi-IN' | 'en-US';

export interface SearchSource {
  title: string;
  url: string;
  domain: string;
  snippet: string;
  faviconUrl: string;
}

export interface MemoryFact {
  id: string;
  text: string;
  category: 'profile' | 'preference' | 'project' | 'note';
  createdAt: number;
  updatedAt: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  images?: ChatImage[];
  generatedImages?: GeneratedImageItem[];
  sources?: SearchSource[];
  thinkingText?: string;
  statusPhase?: ChatPhaseStatus;
  statusLabel?: string;
  isVoiceTurn?: boolean;
  modelId?: string;
  modelName?: string;
  createdAt: number;
  error?: string;
  isStreaming?: boolean;
}

export interface Conversation {
  id: string;
  title: string;
  modelId: string;
  systemMessage: string;
  messages: ChatMessage[];
  updatedAt: number;
  createdAt: number;
}

export interface SystemPreset {
  id: string;
  label: string;
  targetFamily: 'all' | 'pro' | 'vision' | 'code';
  summary: string;
  prompt: string;
}

export interface StarterPrompt {
  id: string;
  title: string;
  description: string;
  prompt: string;
  recommendedModelId: string;
  mode?: 'chat' | 'image' | 'code' | 'ide';
  imageUrl?: string;
  imageName?: string;
}

export interface WorkspaceFileEntry {
  path: string;
  size: number;
  updatedAt: number;
  isZip?: boolean;
  isIso?: boolean;
}

export interface TerminalLogEntry {
  id: string;
  command: string;
  output: string;
  exitCode: number;
  timestamp: number;
  durationMs: number;
}

export interface DevServerInfo {
  id: string;
  name: string;
  command: string;
  cwd: string;
  port: number;
  status: 'starting' | 'running' | 'stopped' | 'error';
  startedAt: number;
  previewPath: string;
  logs: string[];
}

export interface AndroidIsoCatalogItem {
  id: string;
  name: string;
  version: string;
  arch: string;
  fileName: string;
  sizeLabel: string;
  sizeBytes: number;
  sha1: string;
  downloadUrl: string;
  description: string;
}

export interface AndroidIsoMountInfo {
  id: string;
  fileName: string;
  volumeId: string;
  systemId: string;
  sizeBytes: number;
  source: 'browser-file' | 'workspace-iso' | 'official-catalog';
  bootable: boolean;
  androidVersion: string;
  arch: string;
  mountedAt: number;
  workspacePath?: string;
  downloadUrl?: string;
}

export interface AndroidPullProgress {
  catalogId: string | null;
  fileName: string | null;
  status: 'idle' | 'downloading' | 'completed' | 'error';
  downloadedBytes: number;
  totalBytes: number;
  error?: string;
  savedPath?: string;
}

export interface IdeProjectTemplate {
  id: string;
  name: string;
  category: 'android' | 'web' | 'python';
  summary: string;
  files: Array<{ path: string; content: string }>;
  postCommand?: string;
  startDevServer?: boolean;
}
