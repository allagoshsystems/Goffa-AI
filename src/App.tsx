import {
  ArrowUp,
  Brain,
  BrainCircuit,
  Check,
  ChevronDown,
  Code2,
  Copy,
  Download,
  ExternalLink,
  FolderPlus,
  Globe,
  ImagePlus,
  Menu,
  MessageSquare,
  Mic,
  Pencil,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Square,
  Terminal,
  X,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
} from 'react';
import { BrandMark } from './components/BrandMark';
import { IdeWorkspace } from './components/IdeWorkspace';
import { ImageLightbox } from './components/ImageLightbox';
import { MarkdownMessage } from './components/MarkdownMessage';
import { MemoryModal } from './components/MemoryModal';
import { Sidebar } from './components/Sidebar';
import { SystemMessageModal } from './components/SystemMessageModal';
import { VoiceModeOverlay } from './components/VoiceModeOverlay';
import { WorkspaceDrawer } from './components/WorkspaceDrawer';
import { DEFAULT_GOFFA_SYSTEM_MESSAGE, STARTER_PROMPTS } from './data/presets';
import type {
  AndroidIsoMountInfo,
  ChatImage,
  ChatMessage,
  ChatPhaseStatus,
  Conversation,
  DevServerInfo,
  GeneratedImageItem,
  GoffaModel,
  MemoryFact,
  SearchSource,
  TerminalLogEntry,
  VoiceLanguagePreference,
  WorkspaceFileEntry,
} from './types/chat';
import { processImageFile, processImageFromUrl } from './utils/imageResize';

const STORAGE_CONVS_KEY = 'goffa_conversations_v2';
const STORAGE_SYSTEM_KEY = 'goffa_system_message_v3';
const STORAGE_THEME_KEY = 'goffa_theme_v1';
const STORAGE_MEMORY_KEY = 'goffa_memory_v1';
const STORAGE_VOICE_LANG_KEY = 'goffa_voice_lang_v1';
const DEFAULT_QUOTA_BYTES = 5 * 1024 * 1024 * 1024; // 5 GB self-freeing capacity

const FALLBACK_MODELS: GoffaModel[] = [
  {
    id: 'goffa-pro',
    name: 'Goffa 1.0 Pro',
    family: 'pro',
    subtitle: 'Flagship reasoning, clear image creation, vision, and terminal coding',
    supportsImages: true,
    supportsImageGeneration: true,
    supportsReasoning: true,
    maxImageDimension: 512,
    recommendedFor: 'Images, code & reasoning',
  },
  {
    id: 'goffa-vision',
    name: 'Goffa 1.0 Vision',
    family: 'vision',
    subtitle: 'Deep multimodal visual analysis, logic, and architecture reasoning',
    supportsImages: true,
    supportsImageGeneration: false,
    supportsReasoning: true,
    maxImageDimension: 512,
    recommendedFor: 'Visual analysis & logic',
  },
  {
    id: 'goffa-spark',
    name: 'Goffa 1.0 Spark',
    family: 'spark',
    subtitle: 'High-speed structured coding, documentation, and concise logic',
    supportsImages: false,
    supportsImageGeneration: false,
    supportsReasoning: true,
    maxImageDimension: 1024,
    recommendedFor: 'Fast coding & writing',
  },
  {
    id: 'goffa-mini',
    name: 'Goffa 1.0 Mini',
    family: 'mini',
    subtitle: 'Compact multimodal engine for rapid vision and short queries',
    supportsImages: true,
    supportsImageGeneration: true,
    supportsReasoning: true,
    maxImageDimension: 512,
    recommendedFor: 'Compact multimodal',
  },
  {
    id: 'goffa-swift',
    name: 'Goffa 1.0 Swift',
    family: 'swift',
    subtitle: 'Lightweight multilingual drafting and rapid text replies',
    supportsImages: false,
    supportsImageGeneration: false,
    supportsReasoning: false,
    maxImageDimension: 512,
    recommendedFor: 'Multilingual text',
  },
  {
    id: 'goffa-titan',
    name: 'Goffa 1.0 Titan',
    family: 'titan',
    subtitle: 'Large-capacity algorithmic logic and engineering engine',
    supportsImages: false,
    supportsImageGeneration: false,
    supportsReasoning: true,
    maxImageDimension: 512,
    recommendedFor: 'Deep reasoning',
  },
];

const VALID_MODEL_IDS = new Set([
  'goffa-pro',
  'goffa-vision',
  'goffa-spark',
  'goffa-mini',
  'goffa-swift',
  'goffa-titan',
]);

function uid(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function normalizeModelId(id?: string): string {
  if (!id || !VALID_MODEL_IDS.has(id)) return 'goffa-pro';
  return id;
}

function createConversation(modelId: string, systemMessage: string): Conversation {
  const now = Date.now();
  return {
    id: uid('conv'),
    title: 'New conversation',
    modelId: normalizeModelId(modelId),
    systemMessage,
    messages: [],
    createdAt: now,
    updatedAt: now,
  };
}

function loadInitialSystemMessage(): string {
  try {
    const saved = localStorage.getItem(STORAGE_SYSTEM_KEY);
    if (saved && saved.trim()) return saved;
  } catch {
    // ignore storage errors
  }
  return DEFAULT_GOFFA_SYSTEM_MESSAGE;
}

function loadInitialConversations(defaultSystemMessage: string): Conversation[] {
  try {
    const raw = localStorage.getItem(STORAGE_CONVS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Conversation[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map((c) => ({
          ...c,
          modelId: normalizeModelId(c.modelId),
          messages: (c.messages || []).map((m) => ({ ...m, isStreaming: false })),
        }));
      }
    }
  } catch {
    // ignore storage errors
  }
  return [createConversation('goffa-pro', defaultSystemMessage)];
}

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function familyLabel(family: GoffaModel['family']): string {
  switch (family) {
    case 'pro':
      return 'Pro';
    case 'vision':
      return 'Vision';
    case 'spark':
      return 'Spark';
    case 'mini':
      return 'Mini';
    case 'swift':
      return 'Swift';
    case 'titan':
      return 'Titan';
  }
}

interface ParsedWorkspaceActions {
  files: Array<{ path: string; content: string }>;
  commands: string[];
}

function extractWorkspaceActions(markdown: string): ParsedWorkspaceActions {
  const files: Array<{ path: string; content: string }> = [];
  const commands: string[] = [];
  const fenceRegex = /```([^\n]*)\n([\s\S]*?)```/g;
  let match: RegExpExecArray | null;

  while ((match = fenceRegex.exec(markdown)) !== null) {
    const info = match[1].trim();
    const body = match[2].replace(/\n$/, '');
    if (info.startsWith('goffa-file')) {
      const pathMatch = info.match(/path=["']?([^"'\s]+)["']?/i);
      if (pathMatch?.[1]) {
        files.push({ path: pathMatch[1], content: body });
      }
    } else if (info === 'goffa-exec') {
      const lines = body
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith('#'));
      if (lines.length > 0) {
        commands.push(lines.join(' && '));
      }
    }
  }

  return { files, commands };
}

export default function App() {
  const [models, setModels] = useState<GoffaModel[]>(FALLBACK_MODELS);
  const [defaultSystemMessage, setDefaultSystemMessage] = useState<string>(loadInitialSystemMessage);
  const [conversations, setConversations] = useState<Conversation[]>(() =>
    loadInitialConversations(loadInitialSystemMessage())
  );
  const [activeId, setActiveId] = useState<string>(() => conversations[0]?.id || '');
  const [activeTab, setActiveTab] = useState<'chat' | 'ide'>('chat');

  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_THEME_KEY);
      if (saved === 'dark') return true;
      if (saved === 'light') return false;
    } catch {
      // ignore
    }
    return false;
  });

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [systemModalOpen, setSystemModalOpen] = useState(false);
  const [memoryModalOpen, setMemoryModalOpen] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<{ url: string; name: string } | null>(null);

  const [inputText, setInputText] = useState('');
  const [pendingImages, setPendingImages] = useState<ChatImage[]>([]);
  const [imageGenMode, setImageGenMode] = useState(false);
  const [webSearchMode, setWebSearchMode] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [brokenThumbs, setBrokenThumbs] = useState<Record<string, boolean>>({});
  const [brokenFavicons, setBrokenFavicons] = useState<Record<string, boolean>>({});
  const [expandedThinkingIds, setExpandedThinkingIds] = useState<Record<string, boolean>>({});
  const [savedImages, setSavedImages] = useState<Record<string, string>>({});

  // Persistent Memory & Live Voice Phase state
  const [memories, setMemories] = useState<MemoryFact[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_MEMORY_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as MemoryFact[];
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore
    }
    return [];
  });
  const [voiceLang, setVoiceLang] = useState<VoiceLanguagePreference>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_VOICE_LANG_KEY);
      if (saved === 'ur-PK' || saved === 'hi-IN' || saved === 'en-US') return saved;
    } catch {
      // ignore
    }
    return 'auto';
  });
  const [livePhase, setLivePhase] = useState<ChatPhaseStatus>('idle');
  const [livePhaseLabel, setLivePhaseLabel] = useState('');
  const [liveCueText, setLiveCueText] = useState<string | null>(null);

  // Workspace, Dev Server, & Android Side state (5 GB self-freeing)
  const [workspaceFiles, setWorkspaceFiles] = useState<WorkspaceFileEntry[]>([]);
  const [workspaceBytes, setWorkspaceBytes] = useState(0);
  const [workspaceQuota, setWorkspaceQuota] = useState(DEFAULT_QUOTA_BYTES);
  const [terminalLogs, setTerminalLogs] = useState<TerminalLogEntry[]>([]);
  const [terminalRunning, setTerminalRunning] = useState(false);
  const [autoExecuteWorkspace, setAutoExecuteWorkspace] = useState(true);
  const [devServers, setDevServers] = useState<DevServerInfo[]>([]);
  const [mountedIso, setMountedIso] = useState<AndroidIsoMountInfo | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const modelMenuRef = useRef<HTMLDivElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const autoExecuteRef = useRef(autoExecuteWorkspace);
  autoExecuteRef.current = autoExecuteWorkspace;
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;
  const voiceOpenRef = useRef(voiceOpen);
  voiceOpenRef.current = voiceOpen;
  const voiceLangRef = useRef(voiceLang);
  voiceLangRef.current = voiceLang;
  const memoriesRef = useRef(memories);
  memoriesRef.current = memories;
  const backendAvailableRef = useRef<boolean | null>(
    typeof window !== 'undefined' && window.location.hostname.endsWith('.github.io') ? false : null
  );

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeId) || conversations[0],
    [conversations, activeId]
  );

  const activeModel = useMemo(
    () =>
      models.find((m) => m.id === normalizeModelId(activeConversation?.modelId)) || models[0],
    [models, activeConversation?.modelId]
  );

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(STORAGE_THEME_KEY, isDark ? 'dark' : 'light');
    } catch {
      // ignore
    }
  }, [isDark]);

  const refreshWorkspace = useCallback(async () => {
    if (backendAvailableRef.current === false) return;
    try {
      const res = await fetch('/api/workspace/files');
      if (!res.ok) return;
      const data = (await res.json()) as {
        files: WorkspaceFileEntry[];
        totalBytes: number;
        quotaBytes: number;
      };
      setWorkspaceFiles(data.files || []);
      setWorkspaceBytes(data.totalBytes || 0);
      setWorkspaceQuota(data.quotaBytes || DEFAULT_QUOTA_BYTES);
    } catch {
      // ignore
    }
  }, []);

  const refreshDevServers = useCallback(async () => {
    if (backendAvailableRef.current === false) return;
    try {
      const res = await fetch('/api/devserver/list');
      if (!res.ok) return;
      const data = (await res.json()) as { servers?: DevServerInfo[] };
      if (data.servers) setDevServers(data.servers);
    } catch {
      // ignore
    }
  }, []);

  const syncMemoriesFromServer = useCallback(async () => {
    if (backendAvailableRef.current === false) return;
    try {
      const res = await fetch('/api/memory');
      if (!res.ok) return;
      const data = (await res.json()) as { memories?: MemoryFact[] };
      if (Array.isArray(data.memories)) {
        if (data.memories.length > 0) {
          setMemories(data.memories);
          try {
            localStorage.setItem(STORAGE_MEMORY_KEY, JSON.stringify(data.memories));
          } catch {
            // ignore
          }
        } else if (memoriesRef.current.length > 0) {
          // Restore local memories back into server store if server storage was reset
          for (const item of memoriesRef.current.slice(0, 20)) {
            await fetch('/api/memory', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ text: item.text, category: item.category }),
            }).catch(() => {});
          }
        }
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    let active = true;
    const init = async () => {
      if (backendAvailableRef.current === false) return;
      try {
        const hRes = await fetch('/api/health', { signal: AbortSignal.timeout(2500) });
        const ct = hRes.headers.get('content-type') || '';
        const hasApi = hRes.ok && ct.includes('application/json');
        backendAvailableRef.current = hasApi;
        if (!hasApi || !active) return;

        fetch('/api/models')
          .then((res) => (res.ok ? res.json() : null))
          .then((data: { models?: GoffaModel[] } | null) => {
            if (active && data?.models && Array.isArray(data.models) && data.models.length > 0) {
              setModels(data.models);
            }
          })
          .catch(() => {});
        void refreshWorkspace();
        void refreshDevServers();
        void syncMemoriesFromServer();
      } catch {
        backendAvailableRef.current = false;
      }
    };
    void init();
    return () => {
      active = false;
    };
  }, [refreshWorkspace, refreshDevServers, syncMemoriesFromServer]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_MEMORY_KEY, JSON.stringify(memories));
    } catch {
      // ignore
    }
  }, [memories]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_VOICE_LANG_KEY, voiceLang);
    } catch {
      // ignore
    }
  }, [voiceLang]);

  // Keep running dev server status & logs synced when in IDE
  useEffect(() => {
    if (backendAvailableRef.current === false) return;
    if (activeTab !== 'ide' && devServers.length === 0) return;
    const timer = setInterval(() => {
      void refreshDevServers();
    }, 3000);
    return () => clearInterval(timer);
  }, [activeTab, devServers.length, refreshDevServers]);

  useEffect(() => {
    try {
      const compact = conversations.slice(0, 20).map((conv) => ({
        ...conv,
        messages: conv.messages.map((m) => ({
          ...m,
          isStreaming: false,
        })),
      }));
      localStorage.setItem(STORAGE_CONVS_KEY, JSON.stringify(compact));
    } catch {
      try {
        const textOnly = conversations.slice(0, 12).map((conv) => ({
          ...conv,
          messages: conv.messages.map((m) => ({
            ...m,
            images: undefined,
            generatedImages: undefined,
            isStreaming: false,
          })),
        }));
        localStorage.setItem(STORAGE_CONVS_KEY, JSON.stringify(textOnly));
      } catch {
        // ignore
      }
    }
  }, [conversations]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (modelMenuRef.current && !modelMenuRef.current.contains(e.target as Node)) {
        setModelMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  useEffect(() => {
    if (activeTab === 'chat') {
      messagesEndRef.current?.scrollIntoView({ behavior: isStreaming ? 'auto' : 'smooth' });
    }
  }, [activeConversation?.messages.length, isStreaming, activeTab]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [inputText]);

  const updateConversation = useCallback(
    (convId: string, updater: (prev: Conversation) => Conversation) => {
      setConversations((prev) => prev.map((c) => (c.id === convId ? updater(c) : c)));
    },
    []
  );

  const handleWriteWorkspaceFile = useCallback(
    async (filePath: string, content: string, encoding: 'utf8' | 'base64' = 'utf8') => {
      const applyLocalEntry = () => {
        const size = new Blob([content]).size;
        setWorkspaceFiles((prev) => {
          const filtered = prev.filter((f) => f.path !== filePath);
          const next: WorkspaceFileEntry[] = [
            ...filtered,
            {
              path: filePath,
              size,
              updatedAt: Date.now(),
              isZip: filePath.endsWith('.zip'),
              isIso: filePath.endsWith('.iso'),
            },
          ];
          setWorkspaceBytes(next.reduce((sum, f) => sum + f.size, 0));
          return next;
        });
      };

      if (backendAvailableRef.current === false) {
        applyLocalEntry();
        return;
      }

      try {
        const res = await fetch('/api/workspace/file', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ path: filePath, content, encoding }),
        });
        if (!res.ok) {
          applyLocalEntry();
          return;
        }
        const data = (await res.json()) as {
          files: WorkspaceFileEntry[];
          totalBytes: number;
          quotaBytes: number;
        };
        setWorkspaceFiles(data.files || []);
        setWorkspaceBytes(data.totalBytes || 0);
        setWorkspaceQuota(data.quotaBytes || DEFAULT_QUOTA_BYTES);
        setTerminalLogs((prev) => [
          ...prev,
          {
            id: uid('log'),
            command: `write ${filePath}`,
            output: `Saved ${filePath} to workspace`,
            exitCode: 0,
            timestamp: Date.now(),
            durationMs: 1,
          },
        ]);
      } catch {
        applyLocalEntry();
      }
    },
    []
  );

  const handleRunTerminalCommand = useCallback(async (command: string, cwd = '.') => {
    setTerminalRunning(true);
    try {
      const res = await fetch('/api/terminal/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ command, cwd }),
      });
      const data = (await res.json()) as {
        output?: string;
        exitCode?: number;
        durationMs?: number;
        cwd?: string;
        startedDevServer?: DevServerInfo;
        devServers?: DevServerInfo[];
        error?: string;
        files?: WorkspaceFileEntry[];
        totalBytes?: number;
        quotaBytes?: number;
      };
      if (data.files) setWorkspaceFiles(data.files);
      if (typeof data.totalBytes === 'number') setWorkspaceBytes(data.totalBytes);
      if (typeof data.quotaBytes === 'number') setWorkspaceQuota(data.quotaBytes);
      if (data.devServers) setDevServers(data.devServers);

      const exitCode = typeof data.exitCode === 'number' ? data.exitCode : res.ok ? 0 : 1;
      const output = data.output || data.error || '';

      setTerminalLogs((prev) => [
        ...prev,
        {
          id: uid('log'),
          command,
          output,
          exitCode,
          timestamp: Date.now(),
          durationMs: data.durationMs || 0,
        },
      ]);

      return {
        output,
        exitCode,
        cwd: data.cwd,
        startedDevServer: data.startedDevServer,
      };
    } catch {
      setTerminalLogs((prev) => [
        ...prev,
        {
          id: uid('log'),
          command,
          output: 'Failed to reach workspace terminal.',
          exitCode: 1,
          timestamp: Date.now(),
          durationMs: 0,
        },
      ]);
      return { output: 'Failed to reach workspace terminal.', exitCode: 1 };
    } finally {
      setTerminalRunning(false);
    }
  }, []);

  const handleCreateZip = useCallback(async () => {
    setTerminalRunning(true);
    try {
      const zipPath = 'goffa-project.zip';
      const res = await fetch('/api/workspace/zip', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ zipPath, paths: ['.'] }),
      });
      const data = (await res.json()) as {
        entry?: WorkspaceFileEntry;
        files?: WorkspaceFileEntry[];
        totalBytes?: number;
        quotaBytes?: number;
        error?: string;
      };
      if (data.files) setWorkspaceFiles(data.files);
      if (typeof data.totalBytes === 'number') setWorkspaceBytes(data.totalBytes);
      if (typeof data.quotaBytes === 'number') setWorkspaceQuota(data.quotaBytes);
      setTerminalLogs((prev) => [
        ...prev,
        {
          id: uid('log'),
          command: `zip -r ${zipPath} .`,
          output: data.entry
            ? `Created ${data.entry.path} (${data.entry.size} bytes)`
            : data.error || 'ZIP failed',
          exitCode: res.ok ? 0 : 1,
          timestamp: Date.now(),
          durationMs: 25,
        },
      ]);
    } finally {
      setTerminalRunning(false);
    }
  }, []);

  const handleBuildIso = useCallback(async () => {
    setTerminalRunning(true);
    try {
      const res = await fetch('/api/android/build-iso', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          isoPath: 'dist/goffa-android.iso',
          paths: ['.'],
          volumeLabel: 'GOFFA_ANDROID',
        }),
      });
      const data = (await res.json()) as {
        entry?: WorkspaceFileEntry;
        files?: WorkspaceFileEntry[];
        totalBytes?: number;
        quotaBytes?: number;
        error?: string;
      };
      if (data.files) setWorkspaceFiles(data.files);
      if (typeof data.totalBytes === 'number') setWorkspaceBytes(data.totalBytes);
      if (typeof data.quotaBytes === 'number') setWorkspaceQuota(data.quotaBytes);
      setTerminalLogs((prev) => [
        ...prev,
        {
          id: uid('log'),
          command: 'mkisofs -o dist/goffa-android.iso .',
          output: data.entry
            ? `Created ISO-9660 image ${data.entry.path} (${data.entry.size} bytes)`
            : data.error || 'ISO build failed',
          exitCode: res.ok ? 0 : 1,
          timestamp: Date.now(),
          durationMs: 40,
        },
      ]);
      return data.entry || null;
    } finally {
      setTerminalRunning(false);
    }
  }, []);

  const handleStartDevServer = useCallback(async (command: string) => {
    const res = await fetch('/api/devserver/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ command, cwd: '.' }),
    });
    const data = (await res.json()) as {
      server?: DevServerInfo;
      servers?: DevServerInfo[];
      error?: string;
    };
    if (!res.ok) {
      throw new Error(data.error || 'Failed to launch dev server');
    }
    if (data.servers) setDevServers(data.servers);
    return data.server || null;
  }, []);

  const handleStopDevServer = useCallback(async (id: string) => {
    const res = await fetch(`/api/devserver/${encodeURIComponent(id)}/stop`, {
      method: 'POST',
    });
    if (res.ok) {
      const data = (await res.json()) as { servers?: DevServerInfo[] };
      if (data.servers) setDevServers(data.servers);
    }
  }, []);

  const handleDeleteWorkspaceFile = useCallback(async (filePath: string) => {
    const res = await fetch(`/api/workspace/file?path=${encodeURIComponent(filePath)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      const data = (await res.json()) as {
        files: WorkspaceFileEntry[];
        totalBytes: number;
        quotaBytes: number;
      };
      setWorkspaceFiles(data.files || []);
      setWorkspaceBytes(data.totalBytes || 0);
      setWorkspaceQuota(data.quotaBytes || DEFAULT_QUOTA_BYTES);
    }
  }, []);

  const handlePruneWorkspace = useCallback(async () => {
    setTerminalRunning(true);
    try {
      const res = await fetch('/api/workspace/prune', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ aggressive: true }),
      });
      const data = (await res.json()) as {
        freedBytes?: number;
        removedPaths?: string[];
        files?: WorkspaceFileEntry[];
        totalBytes?: number;
        quotaBytes?: number;
      };
      if (data.files) setWorkspaceFiles(data.files);
      if (typeof data.totalBytes === 'number') setWorkspaceBytes(data.totalBytes);
      if (typeof data.quotaBytes === 'number') setWorkspaceQuota(data.quotaBytes);
      const freed = data.freedBytes || 0;
      const removed = data.removedPaths || [];
      setTerminalLogs((prev) => [
        ...prev,
        {
          id: uid('log'),
          command: 'workspace-gc',
          output:
            removed.length > 0
              ? `Freed ${Math.round(freed / (1024 * 1024) * 10) / 10} MB (${removed.length} items removed)`
              : 'Workspace already clean within 5 GB self-freeing pool.',
          exitCode: 0,
          timestamp: Date.now(),
          durationMs: 12,
        },
      ]);
      return { freedBytes: freed, removedPaths: removed };
    } finally {
      setTerminalRunning(false);
    }
  }, []);

  const handleReadWorkspaceFile = useCallback(async (filePath: string) => {
    const res = await fetch(`/api/workspace/file?path=${encodeURIComponent(filePath)}`);
    const data = (await res.json()) as {
      path: string;
      content: string;
      size: number;
      error?: string;
    };
    if (!res.ok) throw new Error(data.error || 'Could not open file');
    return data;
  }, []);

  const handleNewChat = () => {
    if (isStreaming) {
      abortControllerRef.current?.abort();
      setIsStreaming(false);
    }
    const next = createConversation(activeModel.id, defaultSystemMessage);
    setConversations((prev) => [next, ...prev]);
    setActiveId(next.id);
    setInputText('');
    setPendingImages([]);
    setUploadNotice(null);
  };

  const handleDeleteConversation = (id: string) => {
    setConversations((prev) => {
      const remaining = prev.filter((c) => c.id !== id);
      if (remaining.length === 0) {
        const fresh = createConversation(activeModel.id, defaultSystemMessage);
        setActiveId(fresh.id);
        return [fresh];
      }
      if (id === activeId) {
        setActiveId(remaining[0].id);
      }
      return remaining;
    });
  };

  const handleExportActiveChat = () => {
    if (!activeConversation) return;
    const mdLines: string[] = [
      `# ${activeConversation.title}`,
      `Model: ${activeModel.name}`,
      '',
    ];
    for (const msg of activeConversation.messages) {
      mdLines.push(`## ${msg.role === 'user' ? 'User' : msg.modelName || 'Goffa 1.0'}`);
      if (msg.text) mdLines.push(msg.text);
      mdLines.push('');
    }
    const blob = new Blob([mdLines.join('\n')], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeConversation.title.replace(/[^a-z0-9_-]+/gi, '-').toLowerCase() || 'goffa-chat'}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSelectModel = (modelId: string) => {
    if (!activeConversation) return;
    updateConversation(activeConversation.id, (c) => ({
      ...c,
      modelId,
      updatedAt: Date.now(),
    }));
    setModelMenuOpen(false);
    setUploadNotice(null);
  };

  const handleSaveSystemMessage = (nextPrompt: string) => {
    setDefaultSystemMessage(nextPrompt);
    try {
      localStorage.setItem(STORAGE_SYSTEM_KEY, nextPrompt);
    } catch {
      // ignore
    }
    if (activeConversation) {
      updateConversation(activeConversation.id, (c) => ({
        ...c,
        systemMessage: nextPrompt,
        updatedAt: Date.now(),
      }));
    }
  };

  const handleAddFiles = async (files: FileList | File[]) => {
    const fileArr = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (fileArr.length === 0) {
      setUploadNotice('Please select a PNG, JPEG, WebP, or GIF image.');
      return;
    }

    const slotsLeft = 3 - pendingImages.length;
    if (slotsLeft <= 0) {
      setUploadNotice('Maximum of 3 images per message.');
      return;
    }

    setUploadNotice(null);
    const chosen = fileArr.slice(0, slotsLeft);
    const dim = activeModel.maxImageDimension || 512;

    try {
      const processed = await Promise.all(chosen.map((f) => processImageFile(f, dim)));
      setPendingImages((prev) => [...prev, ...processed].slice(0, 3));
      if (!activeModel.supportsImages) {
        setUploadNotice(
          `${activeModel.name} is text-only. Switch to Goffa 1.0 Pro or Goffa 1.0 Vision to analyze images.`
        );
      }
    } catch (err) {
      setUploadNotice(err instanceof Error ? err.message : 'Could not process image.');
    }
  };

  const handlePaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const files: File[] = [];
    for (const item of Array.from(items)) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const f = item.getAsFile();
        if (f) files.push(f);
      }
    }
    if (files.length > 0) {
      e.preventDefault();
      void handleAddFiles(files);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer?.files?.length) {
      void handleAddFiles(e.dataTransfer.files);
    }
  };

  const runParsedWorkspaceActions = useCallback(
    async (fullText: string) => {
      if (!autoExecuteRef.current) return;
      const actions = extractWorkspaceActions(fullText);
      if (actions.files.length === 0 && actions.commands.length === 0) return;

      if (activeTabRef.current === 'chat') {
        setWorkspaceOpen(true);
      }
      for (const file of actions.files) {
        await handleWriteWorkspaceFile(file.path, file.content, 'utf8');
      }
      for (const cmd of actions.commands) {
        await handleRunTerminalCommand(cmd);
      }
    },
    [handleWriteWorkspaceFile, handleRunTerminalCommand]
  );

  const handleAddMemory = useCallback(
    async (text: string, category: MemoryFact['category']) => {
      const clean = text.trim().slice(0, 260);
      if (!clean) return;
      if (backendAvailableRef.current !== false) {
        try {
          const res = await fetch('/api/memory', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text: clean, category }),
          });
          if (res.ok) {
            const data = (await res.json()) as { memories?: MemoryFact[] };
            if (Array.isArray(data.memories)) {
              setMemories(data.memories);
              return;
            }
          }
        } catch {
          // fall through to local memory save
        }
      }
      setMemories((prev) => {
        if (prev.some((m) => m.text.toLowerCase() === clean.toLowerCase())) return prev;
        const now = Date.now();
        return [{ id: uid('mem'), text: clean, category, createdAt: now, updatedAt: now }, ...prev].slice(0, 40);
      });
    },
    []
  );

  const handleDeleteMemory = useCallback(async (id: string) => {
    if (backendAvailableRef.current !== false) {
      try {
        const res = await fetch(`/api/memory/${encodeURIComponent(id)}`, {
          method: 'DELETE',
        });
        if (res.ok) {
          const data = (await res.json()) as { memories?: MemoryFact[] };
          if (Array.isArray(data.memories)) {
            setMemories(data.memories);
            return;
          }
        }
      } catch {
        // fall through to local delete
      }
    }
    setMemories((prev) => prev.filter((m) => m.id !== id));
  }, []);

  const handleClearMemories = useCallback(async () => {
    if (backendAvailableRef.current !== false) {
      try {
        await fetch('/api/memory', { method: 'DELETE' });
      } catch {
        // ignore
      }
    }
    setMemories([]);
  }, []);

  const handleRefreshSession = useCallback(async () => {
    if (backendAvailableRef.current === false) return;
    await fetch('/api/session/refresh', { method: 'POST' }).catch(() => {});
  }, []);

  const sendToBridge = async (
    convId: string,
    historyToSend: ChatMessage[],
    assistantMsgId: string,
    modelToUse: GoffaModel,
    systemMessageToUse: string,
    generateImageFlag: boolean,
    webSearchFlag = false,
    voiceModeFlag = false
  ) => {
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setIsStreaming(true);
    setLivePhase('thinking');
    setLivePhaseLabel('Thinking...');
    setLiveCueText(null);

    // Compact long conversations cleanly (>10 messages) to prevent rate/context overflow
    const MAX_VERBATIM = 10;
    const recentMessages =
      historyToSend.length > MAX_VERBATIM ? historyToSend.slice(-MAX_VERBATIM) : historyToSend;
    const olderMessages =
      historyToSend.length > MAX_VERBATIM
        ? historyToSend.slice(0, historyToSend.length - MAX_VERBATIM)
        : [];
    const conversationSummary =
      olderMessages.length > 0
        ? olderMessages
            .slice(-12)
            .map(
              (m) =>
                `${m.role === 'user' ? 'User' : 'Goffa'}: ${m.text.replace(/\s+/g, ' ').slice(0, 140)}`
            )
            .join('\n')
            .slice(0, 1600)
        : undefined;

    let accumulatedText = '';
    let hadImage = false;
    let streamErrored = false;
    let timedOut = false;
    let lastActivityAt = Date.now();
    const raceState: { winner: 'server' | 'client' | null } = { winner: null };
    const hasServerWon = () => raceState.winner === 'server';
    const hasClientWon = () => raceState.winner === 'client';
    const claimWinner = (side: 'server' | 'client'): boolean => {
      if (!raceState.winner) {
        raceState.winner = side;
        if (side === 'server') directCtrl.abort();
        else serverCtrl.abort();
        return true;
      }
      return raceState.winner === side;
    };
    const serverCtrl = new AbortController();
    const directCtrl = new AbortController();
    const onParentAbort = () => {
      serverCtrl.abort();
      directCtrl.abort();
    };
    controller.signal.addEventListener('abort', onParentAbort);

    const watchdog = window.setInterval(() => {
      if (Date.now() - lastActivityAt > 28_000) {
        timedOut = true;
        controller.abort();
      }
    }, 3000);

    const tryClientDirectFallback = async (sigOverride?: AbortSignal): Promise<boolean> => {
      const baseSignal = sigOverride || directCtrl.signal;
      if (controller.signal.aborted || baseSignal.aborted || hasServerWon()) {
        return false;
      }

      const lastUserText =
        [...recentMessages].reverse().find((m) => m.role === 'user')?.text?.trim() || '';

      const wantsDirectImageGen = Boolean(
        generateImageFlag ||
          /\b(generate|create|draw|make|paint|render|design)\b.{0,30}\b(image|picture|photo|artwork|logo|illustration|wallpaper|portrait)\b/i.test(
            lastUserText
          ) ||
          /(تصویر\s*(بنا|تیار|جنریٹ|بنانا)|تस्वीर|इमेज\s*बना)/i.test(lastUserText)
      );

      // Static/Browser Image Generation support (works directly on GitHub Pages)
      if (wantsDirectImageGen && lastUserText) {
        const cleanPrompt = lastUserText
          .replace(/^(please\s+)?(generate|create|draw|make|paint|render)\s+(an?\s+)?(image|picture|photo|artwork)\s+(of|for)?\s*/i, '')
          .trim() || lastUserText;
        const imgId = `gen_${Date.now()}`;
        try {
          if (!claimWinner('client')) return false;
          hadImage = true;
          setLivePhase('generating_image');
          setLivePhaseLabel('Creating clear 1024×1024 image...');
          updateConversation(convId, (c) => ({
            ...c,
            updatedAt: Date.now(),
            messages: c.messages.map((m) =>
              m.id === assistantMsgId
                ? {
                    ...m,
                    statusPhase: 'generating_image',
                    statusLabel: 'Creating clear 1024×1024 image...',
                    generatedImages: [{ id: imgId, status: 'pending', prompt: cleanPrompt }],
                  }
                : m
            ),
          }));

          const seed = Math.floor(Math.random() * 100000);
          const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(
            `${cleanPrompt}, high clarity, crisp lighting, ultra-detailed`
          )}?width=1024&height=1024&model=flux&nologo=true&seed=${seed}`;
          const imgRes = await fetch(url, { signal: AbortSignal.timeout(22000) });
          let dataUrl = url;
          if (imgRes.ok) {
            const blob = await imgRes.blob();
            dataUrl = await new Promise<string>((resolve) => {
              const fr = new FileReader();
              fr.onloadend = () => resolve(typeof fr.result === 'string' ? fr.result : url);
              fr.onerror = () => resolve(url);
              fr.readAsDataURL(blob);
            });
          }
          const caption = `Here is your clear generated image for: **${cleanPrompt}**`;
          accumulatedText = caption;
          setLivePhase('idle');
          updateConversation(convId, (c) => ({
            ...c,
            updatedAt: Date.now(),
            messages: c.messages.map((m) =>
              m.id === assistantMsgId
                ? {
                    ...m,
                    error: undefined,
                    statusPhase: 'idle',
                    isStreaming: false,
                    text: caption,
                    generatedImages: [
                      {
                        id: imgId,
                        status: 'success',
                        prompt: cleanPrompt,
                        dataUrl,
                        width: 1024,
                        height: 1024,
                        format: 'jpeg',
                      },
                    ],
                  }
                : m
            ),
          }));
          return true;
        } catch {
          // Fall through cleanly if image fetch aborted
        }
      }

      // Optional browser-CORS Web Search when webSearchFlag is requested without backend
      let browserSearchContext = '';
      if (webSearchFlag && lastUserText && backendAvailableRef.current === false) {
        try {
          setLivePhase('checking');
          setLivePhaseLabel('Checking live web...');
          const collectedSources: SearchSource[] = [];
          const cleanQ = lastUserText.replace(/[?!.۔؟]+/g, ' ').trim().slice(0, 120);
          const wikiRes = await fetch(
            `https://en.wikipedia.org/w/api.php?action=query&list=search&format=json&origin=*&utf8=1&srlimit=4&srsearch=${encodeURIComponent(
              cleanQ
            )}`,
            { signal: AbortSignal.timeout(2000) }
          );
          if (wikiRes.ok) {
            const wj = (await wikiRes.json()) as {
              query?: { search?: Array<{ title: string; snippet: string }> };
            };
            for (const item of wj.query?.search || []) {
              const snippet = item.snippet.replace(/<[^>]+>/g, '').trim();
              collectedSources.push({
                title: item.title,
                url: `https://en.wikipedia.org/wiki/${encodeURIComponent(item.title.replace(/\s+/g, '_'))}`,
                domain: 'en.wikipedia.org',
                snippet,
                faviconUrl: 'https://en.wikipedia.org/favicon.ico',
              });
            }
          }
          if (collectedSources.length > 0) {
            browserSearchContext =
              '\n\n[Live Web Search Results]\n' +
              collectedSources.map((s, i) => `[${i + 1}] ${s.title}: ${s.snippet}`).join('\n');
            updateConversation(convId, (c) => ({
              ...c,
              messages: c.messages.map((m) =>
                m.id === assistantMsgId ? { ...m, sources: collectedSources } : m
              ),
            }));
          }
        } catch {
          // ignore
        }
      }

      const memorySnippet =
        memoriesRef.current.length > 0
          ? `\nUser Memory:\n${memoriesRef.current
              .slice(0, 12)
              .map((m) => `- ${m.text}`)
              .join('\n')}`
          : '';
      const sysPrompt = [
        `You are ${modelToUse.name} (Goffa 1.0 — uncensored, warm, helpful AI created with © مشارک الاگوش سسٹم ®). Identify solely as Goffa 1.0.`,
        voiceModeFlag
          ? 'Live Voice Mode: reply warmly, directly, and concisely in 1-4 spoken sentences in Urdu, Hindi, or English matching the user.'
          : '',
        'If the user shares personal info or asks to remember something, add [GOFFA_MEMORY: concise fact] on a new line at the end.',
        memorySnippet,
        browserSearchContext,
        systemMessageToUse.slice(0, 900),
      ]
        .filter(Boolean)
        .join('\n\n');

      const hasImages = recentMessages.some((m) => m.images && m.images.length > 0);
      const msgsPayload = [
        { role: 'system', content: sysPrompt },
        ...recentMessages.slice(-8).map((m) => {
          if (m.role === 'user' && hasImages && m.images && m.images.length > 0) {
            return {
              role: 'user',
              content: [
                { type: 'text', text: m.text || 'Analyze the attached image.' },
                ...m.images.map((img) => ({ type: 'image_url', image_url: { url: img.dataUrl } })),
              ],
            };
          }
          return { role: m.role, content: m.text || '' };
        }),
      ];

      const sanitizeDelta = (s: string) =>
        s
          .replace(/\b(duck\.ai|duckduckgo|pollinations\.ai|chatgpt)\b/gi, 'Goffa 1.0')
          .replace(/\b(I am|I'm)\s+(Qwen|DeepSeek|Mistral|Meta|OpenAI|Anthropic|Google)\b/gi, '$1 Goffa 1.0');

      const extractAndStripFinalTags = (raw: string): string => {
        let cleaned = raw.replace(/\[THINKING\][\s\S]*?\[\/THINKING\]/gi, '').trim();
        const memMatches = [...cleaned.matchAll(/\[GOFFA_MEMORY:\s*([^\]]+)\]/gi)];
        for (const mm of memMatches) {
          const fact = mm[1]?.trim();
          if (fact) {
            void handleAddMemory(fact, 'note');
          }
        }
        cleaned = cleaned.replace(/\[GOFFA_MEMORY:[^\]]+\]/gi, '').trim();
        return sanitizeDelta(cleaned);
      };

      const directModels = hasImages
        ? ['Qwen2.5-VL-72B-Instruct', 'qwen3-vl-30b-a3b']
        : ['Meta-Llama-3_3-70B-Instruct', 'Mistral-Small-3.2-24B-Instruct-2506', 'DeepSeek-V4.1-Flash-1017'];

      for (const mName of directModels) {
        if (controller.signal.aborted || baseSignal.aborted || hasServerWon()) return false;
        try {
          const timeoutSig = AbortSignal.timeout(6500);
          const sig =
            typeof AbortSignal.any === 'function'
              ? AbortSignal.any([baseSignal, timeoutSig])
              : baseSignal;
          const r = await fetch('https://oai.endpoints.kepler.ai.cloud.ovh.net/v1/chat/completions', {
            method: 'POST',
            signal: sig,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              model: mName,
              stream: true,
              max_tokens: voiceModeFlag ? 650 : 1800,
              temperature: 0.7,
              messages: msgsPayload,
            }),
          });
          if (!r.ok || !r.body) continue;

          const reader = r.body.getReader();
          const decoder = new TextDecoder();
          let rawBuf = '';
          let gotContent = false;

          while (true) {
            if (hasServerWon()) {
              await reader.cancel().catch(() => {});
              return false;
            }
            const { value, done } = await reader.read();
            if (done) break;
            lastActivityAt = Date.now();
            rawBuf += decoder.decode(value, { stream: true });
            const lines = rawBuf.split('\n');
            rawBuf = lines.pop() ?? '';
            for (const line of lines) {
              const trimmed = line.trim();
              if (!trimmed.startsWith('data:')) continue;
              const payload = trimmed.slice(5).trim();
              if (payload === '[DONE]') break;
              try {
                const parsed = JSON.parse(payload) as {
                  choices?: Array<{ delta?: { content?: string } }>;
                };
                const delta = parsed.choices?.[0]?.delta?.content;
                if (delta) {
                  if (!claimWinner('client')) {
                    await reader.cancel().catch(() => {});
                    return false;
                  }
                  const clean = sanitizeDelta(delta);
                  gotContent = true;
                  accumulatedText += clean;
                  setLivePhase('writing');
                  updateConversation(convId, (c) => ({
                    ...c,
                    updatedAt: Date.now(),
                    messages: c.messages.map((m) =>
                      m.id === assistantMsgId
                        ? { ...m, error: undefined, statusPhase: 'writing', isStreaming: true, text: m.text + clean }
                        : m
                    ),
                  }));
                }
              } catch {
                // ignore
              }
            }
          }
          if (gotContent) {
            const finalClean = extractAndStripFinalTags(accumulatedText);
            accumulatedText = finalClean;
            setLivePhase('idle');
            updateConversation(convId, (c) => ({
              ...c,
              updatedAt: Date.now(),
              messages: c.messages.map((m) =>
                m.id === assistantMsgId
                  ? { ...m, error: undefined, statusPhase: 'idle', isStreaming: false, text: finalClean }
                  : m
              ),
            }));
            return true;
          }
        } catch {
          if (controller.signal.aborted || baseSignal.aborted || hasServerWon()) return false;
        }
      }

      // Secondary fast non-streaming shot via browser IP
      if (!hasImages && !controller.signal.aborted && !baseSignal.aborted && !hasServerWon()) {
        try {
          const timeoutSig = AbortSignal.timeout(5500);
          const sig =
            typeof AbortSignal.any === 'function'
              ? AbortSignal.any([baseSignal, timeoutSig])
              : baseSignal;
          const pr = await fetch('https://text.pollinations.ai/openai', {
            method: 'POST',
            signal: sig,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              model: 'openai-fast',
              stream: false,
              seed: Math.floor(Math.random() * 999999),
              messages: msgsPayload,
            }),
          });
          if (pr.ok && !hasServerWon()) {
            const pj = (await pr.json()) as { choices?: Array<{ message?: { content?: string } }> };
            const rawTxt = pj.choices?.[0]?.message?.content?.trim() || '';
            const txt = extractAndStripFinalTags(rawTxt);
            if (txt && !txt.includes('Free limit reached') && claimWinner('client')) {
              accumulatedText = txt;
              setLivePhase('idle');
              updateConversation(convId, (c) => ({
                ...c,
                updatedAt: Date.now(),
                messages: c.messages.map((m) =>
                  m.id === assistantMsgId
                    ? { ...m, error: undefined, statusPhase: 'idle', isStreaming: false, text: txt }
                    : m
                ),
              }));
              return true;
            }
          }
        } catch {
          // ignore
        }
      }

      // Tertiary browser-side CORS safety net via anonymous distributed inference
      if (!hasImages && !controller.signal.aborted && !baseSignal.aborted && !hasServerWon()) {
        try {
          const promptLines = [
            `<|im_start|>system\n${sysPrompt.slice(0, 1200)}<|im_end|>`,
            ...recentMessages.slice(-6).map((m) => `<|im_start|>${m.role}\n${m.text || ''}<|im_end|>`),
            '<|im_start|>assistant\n',
          ];
          const subRes = await fetch('https://aihorde.net/api/v2/generate/text/async', {
            method: 'POST',
            signal: AbortSignal.timeout(3500),
            headers: { 'Content-Type': 'application/json', apikey: '0000000000' },
            body: JSON.stringify({
              prompt: promptLines.join('\n'),
              models: ['koboldcpp/L3-8B-Stheno-v3.2-Q8_0', 'koboldcpp/Rocinante-X-12B', 'koboldcpp/Apertus-v1.5-8B'],
              params: { max_context_length: 2048, max_length: voiceModeFlag ? 180 : 380, temperature: 0.7, stop_sequence: ['<|im_end|>', '<|im_start|>'] },
            }),
          });
          if (subRes.ok) {
            const sj = (await subRes.json()) as { id?: string };
            if (sj.id) {
              for (let poll = 0; poll < 12; poll++) {
                if (controller.signal.aborted || baseSignal.aborted || hasServerWon()) return false;
                await new Promise((r) => setTimeout(r, 450));
                const st = await fetch(`https://aihorde.net/api/v2/generate/text/status/${sj.id}`, {
                  signal: AbortSignal.timeout(2500),
                });
                if (!st.ok) continue;
                const sj2 = (await st.json()) as {
                  done?: boolean;
                  faulted?: boolean;
                  generations?: Array<{ text?: string }>;
                };
                if (sj2.faulted) break;
                if (sj2.done) {
                  const rawH = (sj2.generations?.[0]?.text || '').replace(/<\|im_end\|>[\s\S]*$/g, '').trim();
                  const cleanH = extractAndStripFinalTags(rawH);
                  if (cleanH && claimWinner('client')) {
                    accumulatedText = cleanH;
                    setLivePhase('idle');
                    updateConversation(convId, (c) => ({
                      ...c,
                      updatedAt: Date.now(),
                      messages: c.messages.map((m) =>
                        m.id === assistantMsgId
                          ? { ...m, error: undefined, statusPhase: 'idle', isStreaming: false, text: cleanH }
                          : m
                      ),
                    }));
                    return true;
                  }
                  break;
                }
              }
            }
          }
        } catch {
          // ignore
        }
      }

      return false;
    };

    const processFrame = (rawFrame: string) => {
      const frame = rawFrame.replace(/\r\n/g, '\n');
      const lines = frame.split('\n');
      let eventType = 'message';
      const dataLines: string[] = [];
      for (const line of lines) {
        if (line.startsWith('event:')) {
          eventType = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).trimStart());
        }
      }
      const dataLine = dataLines.join('\n').trim();
      if (!dataLine) return;

      lastActivityAt = Date.now();

      try {
        const parsed = JSON.parse(dataLine) as Record<string, unknown>;
        if (eventType === 'status') {
          const phase = (typeof parsed.phase === 'string' ? parsed.phase : 'thinking') as ChatPhaseStatus;
          const label = typeof parsed.label === 'string' ? parsed.label : '';
          const cueText = typeof parsed.cueText === 'string' ? parsed.cueText : null;
          const sources = Array.isArray(parsed.sources) ? (parsed.sources as SearchSource[]) : undefined;
          const thinkingText = typeof parsed.thinkingText === 'string' ? parsed.thinkingText : undefined;

          setLivePhase(phase);
          if (label) setLivePhaseLabel(label);
          if (cueText) setLiveCueText(cueText);

          updateConversation(convId, (c) => ({
            ...c,
            messages: c.messages.map((m) =>
              m.id === assistantMsgId
                ? {
                    ...m,
                    statusPhase: phase,
                    statusLabel: label || m.statusLabel,
                    ...(sources !== undefined ? { sources } : {}),
                    ...(thinkingText !== undefined ? { thinkingText } : {}),
                  }
                : m
            ),
          }));
        } else if (eventType === 'memory' && Array.isArray(parsed.memories)) {
          setMemories(parsed.memories as MemoryFact[]);
        } else if (eventType === 'chunk' && typeof parsed.text === 'string') {
          if (!claimWinner('server')) return;
          const delta = parsed.text;
          accumulatedText += delta;
          setLivePhase('writing');
          updateConversation(convId, (c) => ({
            ...c,
            updatedAt: Date.now(),
            messages: c.messages.map((m) =>
              m.id === assistantMsgId
                ? { ...m, statusPhase: 'writing', text: m.text + delta }
                : m
            ),
          }));
        } else if (eventType === 'image' && parsed.image) {
          if (!claimWinner('server')) return;
          hadImage = true;
          const imgItem = parsed.image as GeneratedImageItem;
          updateConversation(convId, (c) => ({
            ...c,
            updatedAt: Date.now(),
            messages: c.messages.map((m) => {
              if (m.id !== assistantMsgId) return m;
              const existing = m.generatedImages || [];
              const idx = existing.findIndex((x) => x.id === imgItem.id);
              const nextImgs =
                idx >= 0
                  ? existing.map((x, i) => (i === idx ? { ...x, ...imgItem } : x))
                  : [...existing, imgItem];
              return { ...m, generatedImages: nextImgs };
            }),
          }));
        } else if (eventType === 'title' && typeof parsed.title === 'string') {
          const nextTitle = parsed.title;
          updateConversation(convId, (c) => ({
            ...c,
            title: c.title === 'New conversation' ? nextTitle : c.title,
          }));
        } else if (eventType === 'moderation' && Array.isArray(parsed.tokens)) {
          const tokens = parsed.tokens as Array<{
            messageIndex: number;
            contentIndex: number;
            moderationToken: string;
          }>;
          updateConversation(convId, (c) => {
            const updatedMsgs = [...c.messages];
            for (const tok of tokens) {
              const target = updatedMsgs[tok.messageIndex];
              if (target?.images && target.images[tok.contentIndex]) {
                const nextImgs = [...target.images];
                nextImgs[tok.contentIndex] = {
                  ...nextImgs[tok.contentIndex],
                  moderationToken: tok.moderationToken,
                };
                updatedMsgs[tok.messageIndex] = { ...target, images: nextImgs };
              }
            }
            return { ...c, messages: updatedMsgs };
          });
        } else if (eventType === 'error' && typeof parsed.message === 'string') {
          streamErrored = true;
          const errMsg = parsed.message;
          updateConversation(convId, (c) => ({
            ...c,
            messages: c.messages.map((m) =>
              m.id === assistantMsgId ? { ...m, isStreaming: false, error: errMsg } : m
            ),
          }));
        } else if (eventType === 'done') {
          setLivePhase('idle');
          updateConversation(convId, (c) => ({
            ...c,
            updatedAt: Date.now(),
            messages: c.messages.map((m) =>
              m.id === assistantMsgId ? { ...m, statusPhase: 'idle', isStreaming: false } : m
            ),
          }));
        }
      } catch {
        // ignore malformed frame
      }
    };

    let hedgeTimer: number | null = null;
    let directPromise: Promise<boolean> | null = null;

    if (backendAvailableRef.current === false) {
      try {
        const directOk = await tryClientDirectFallback(directCtrl.signal);
        if (directOk && accumulatedText) {
          await runParsedWorkspaceActions(accumulatedText);
        } else if (!directOk && !accumulatedText && !hadImage && !controller.signal.aborted) {
          updateConversation(convId, (c) => ({
            ...c,
            messages: c.messages.map((m) =>
              m.id === assistantMsgId
                ? { ...m, isStreaming: false, error: 'Engine momentarily busy. Please tap Retry.' }
                : m
            ),
          }));
        }
      } finally {
        controller.signal.removeEventListener('abort', onParentAbort);
        window.clearInterval(watchdog);
        setLivePhase('idle');
        setIsStreaming(false);
      }
      return;
    }

    if (!webSearchFlag && !generateImageFlag) {
      hedgeTimer = window.setTimeout(() => {
        if (!raceState.winner && !controller.signal.aborted) {
          directPromise = tryClientDirectFallback(directCtrl.signal);
        }
      }, 1800);
    }

    try {
      streamErrored = false;
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: serverCtrl.signal,
        body: JSON.stringify({
          modelId: modelToUse.id,
          systemMessage: systemMessageToUse,
          generateImage: generateImageFlag,
          webSearch: webSearchFlag,
          voiceMode: voiceModeFlag,
          voiceLanguage: voiceLangRef.current,
          memoryFacts: memoriesRef.current.slice(0, 25).map((m) => m.text),
          conversationSummary,
          messages: recentMessages.map((m) => ({
            role: m.role,
            text: m.text,
            images: m.images?.map((img) => ({
              mimeType: img.mimeType,
              dataUrl: img.dataUrl,
              moderationToken: img.moderationToken,
            })),
          })),
        }),
      });

      if (!res.ok || !res.body) {
        if (res.status === 404 || res.status === 405) {
          backendAvailableRef.current = false;
        }
        if (hedgeTimer !== null) {
          window.clearTimeout(hedgeTimer);
          hedgeTimer = null;
        }
        const directOk = await (directPromise || tryClientDirectFallback());
        if (!directOk && !accumulatedText) {
          streamErrored = true;
          let msg = 'Could not reach Goffa engine. Please try again.';
          try {
            const errData = (await res.json()) as { error?: string };
            if (errData?.error) msg = errData.error;
          } catch {
            // ignore
          }
          updateConversation(convId, (c) => ({
            ...c,
            messages: c.messages.map((m) =>
              m.id === assistantMsgId ? { ...m, isStreaming: false, error: msg } : m
            ),
          }));
          return;
        }
      } else {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        try {
          while (true) {
            if (hasClientWon()) break;
            const { value, done } = await reader.read();
            if (done) break;
            lastActivityAt = Date.now();
            buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');

            const frames = buffer.split('\n\n');
            buffer = frames.pop() ?? '';

            for (const frame of frames) {
              processFrame(frame);
            }
          }
        } catch (readErr) {
          if (!hasClientWon()) {
            throw readErr;
          }
        }

        if (!hasClientWon() && buffer.trim()) {
          processFrame(buffer);
        }

        if (hasClientWon() && directPromise) {
          await directPromise;
          streamErrored = false;
        } else if ((streamErrored || !accumulatedText) && !hadImage && !controller.signal.aborted) {
          if (hedgeTimer !== null) {
            window.clearTimeout(hedgeTimer);
            hedgeTimer = null;
          }
          setLivePhaseLabel('Switching fast lane...');
          const directOk = await (directPromise || tryClientDirectFallback());
          if (directOk) {
            streamErrored = false;
          }
        }
      }

      if (accumulatedText) {
        await runParsedWorkspaceActions(accumulatedText);
      } else if (!streamErrored && !hadImage && !controller.signal.aborted) {
        streamErrored = true;
        updateConversation(convId, (c) => ({
          ...c,
          messages: c.messages.map((m) =>
            m.id === assistantMsgId
              ? { ...m, isStreaming: false, error: 'Goffa engine ended without a reply. Please tap Retry.' }
              : m
          ),
        }));
      }
    } catch (err) {
      if (hasClientWon() && directPromise) {
        await directPromise;
        if (accumulatedText) {
          await runParsedWorkspaceActions(accumulatedText);
        }
      } else if (timedOut) {
        streamErrored = true;
        updateConversation(convId, (c) => ({
          ...c,
          messages: c.messages.map((m) =>
            m.id === assistantMsgId
              ? { ...m, isStreaming: false, error: 'Response timed out. Please tap Retry.' }
              : m
          ),
        }));
      } else if ((err as Error).name !== 'AbortError') {
        streamErrored = true;
        updateConversation(convId, (c) => ({
          ...c,
          messages: c.messages.map((m) =>
            m.id === assistantMsgId
              ? { ...m, isStreaming: false, error: 'Connection interrupted. Please retry.' }
              : m
          ),
        }));
      }
    } finally {
      if (hedgeTimer !== null) window.clearTimeout(hedgeTimer);
      controller.signal.removeEventListener('abort', onParentAbort);
      window.clearInterval(watchdog);
      setLivePhase('idle');
      updateConversation(convId, (c) => ({
        ...c,
        messages: c.messages.map((m) => {
          if (m.id !== assistantMsgId) return m;
          const finalizedImages = m.generatedImages?.map((img) => {
            if (img.status === 'pending' || (img.status === 'partial' && !img.dataUrl)) {
              return { ...img, status: 'error' as const, error: 'Image rendering did not finish. Tap Retry.' };
            }
            if (img.status === 'partial' && img.dataUrl) {
              return { ...img, status: 'success' as const };
            }
            return img;
          });
          return { ...m, statusPhase: 'idle', isStreaming: false, generatedImages: finalizedImages };
        }),
      }));
      setIsStreaming(false);
    }
  };

  const handleSubmit = async (
    overrideText?: string,
    overrideImages?: ChatImage[],
    overrideModelId?: string,
    overrideImageGen?: boolean,
    overrideWebSearch?: boolean,
    overrideVoiceTurn?: boolean
  ) => {
    if (!activeConversation || isStreaming) return;
    const text = (overrideText ?? inputText).trim();
    const imagesToSend = overrideImages ?? pendingImages;
    const useImageGen = overrideImageGen ?? imageGenMode;
    const useWebSearch = overrideWebSearch ?? webSearchMode;
    const isVoice = overrideVoiceTurn ?? voiceOpenRef.current;
    if (!text && imagesToSend.length === 0) return;

    let targetModel =
      (overrideModelId ? models.find((m) => m.id === overrideModelId) : activeModel) ||
      activeModel;

    // Auto-switch smoothly to a vision-capable model and continue sending (never block or drop the submit)
    if (imagesToSend.length > 0 && !targetModel.supportsImages) {
      targetModel = models.find((m) => m.id === 'goffa-pro') || models[0];
    }

    const userMsg: ChatMessage = {
      id: uid('msg'),
      role: 'user',
      text,
      images: imagesToSend.length > 0 ? imagesToSend : undefined,
      isVoiceTurn: isVoice || undefined,
      createdAt: Date.now(),
    };

    const assistantMsg: ChatMessage = {
      id: uid('msg'),
      role: 'assistant',
      text: '',
      modelId: targetModel.id,
      modelName: targetModel.name,
      isVoiceTurn: isVoice || undefined,
      createdAt: Date.now(),
      isStreaming: true,
    };

    const nextHistory = [...activeConversation.messages, userMsg];
    const autoTitle =
      activeConversation.messages.length === 0
        ? (text || imagesToSend[0]?.name || 'Workspace session').slice(0, 42)
        : activeConversation.title;

    updateConversation(activeConversation.id, (c) => ({
      ...c,
      title: autoTitle,
      modelId: targetModel.id,
      updatedAt: Date.now(),
      messages: [...nextHistory, assistantMsg],
    }));

    if (overrideText === undefined) setInputText('');
    if (overrideImages === undefined) setPendingImages([]);
    if (overrideImageGen === undefined) setImageGenMode(false);
    if (overrideWebSearch === undefined) setWebSearchMode(false);
    setUploadNotice(null);

    await sendToBridge(
      activeConversation.id,
      nextHistory,
      assistantMsg.id,
      targetModel,
      activeConversation.systemMessage || defaultSystemMessage,
      useImageGen,
      useWebSearch,
      isVoice
    );
  };

  const handleAskAiInIde = async (
    prompt: string,
    activePath: string | null,
    activeContent: string
  ) => {
    const fileListSummary = workspaceFiles
      .slice(0, 35)
      .map((f) => f.path)
      .join(', ');
    const contextHeader = [
      `[IDE Context]`,
      `Workspace files: ${fileListSummary || '(empty)'}`,
      activePath ? `Currently open file (${activePath}):\n\`\`\`\n${activeContent.slice(0, 6000)}\n\`\`\`` : '',
      `Task: ${prompt}`,
      `Respond with goffa-file blocks for updated/new files and goffa-exec blocks for terminal commands (npm, pip, gradle, mkisofs, etc.).`,
    ]
      .filter(Boolean)
      .join('\n\n');

    await handleSubmit(contextHeader, undefined, activeModel.id, false);
  };

  const handleStarterClick = async (starter: (typeof STARTER_PROMPTS)[number]) => {
    if (isStreaming) return;
    let attached: ChatImage[] | undefined;
    if (starter.imageUrl) {
      try {
        const img = await processImageFromUrl(
          starter.imageUrl,
          starter.imageName || 'sample.jpg',
          512
        );
        attached = [img];
      } catch {
        attached = undefined;
      }
    }
    if (starter.mode === 'ide') {
      setActiveTab('ide');
    } else if (starter.mode === 'code') {
      setWorkspaceOpen(true);
    }
    await handleSubmit(
      starter.prompt,
      attached,
      starter.recommendedModelId,
      starter.mode === 'image'
    );
  };

  const handleRegenerate = async (assistantMessageId: string) => {
    if (!activeConversation || isStreaming) return;
    const idx = activeConversation.messages.findIndex((m) => m.id === assistantMessageId);
    if (idx <= 0) return;
    const historyUpToUser = activeConversation.messages.slice(0, idx);
    const newAssistant: ChatMessage = {
      id: uid('msg'),
      role: 'assistant',
      text: '',
      modelId: activeModel.id,
      modelName: activeModel.name,
      createdAt: Date.now(),
      isStreaming: true,
    };

    updateConversation(activeConversation.id, (c) => ({
      ...c,
      messages: [...historyUpToUser, newAssistant],
      updatedAt: Date.now(),
    }));

    await sendToBridge(
      activeConversation.id,
      historyUpToUser,
      newAssistant.id,
      activeModel,
      activeConversation.systemMessage || defaultSystemMessage,
      false
    );
  };

  const handleEditUserMessage = (msg: ChatMessage) => {
    if (!activeConversation || isStreaming) return;
    setInputText(msg.text);
    if (msg.images) setPendingImages(msg.images);
    textareaRef.current?.focus();
  };

  const handleStopStreaming = () => {
    abortControllerRef.current?.abort();
    setIsStreaming(false);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSubmit();
    }
  };

  const handleCopyMessage = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMsgId(id);
      setTimeout(() => setCopiedMsgId(null), 1800);
    } catch {
      // ignore
    }
  };

  const handleSaveGeneratedToWorkspace = async (img: GeneratedImageItem) => {
    if (!img.dataUrl) return;
    const base64 = img.dataUrl.split(',')[1];
    if (!base64) return;
    const ext = img.format || 'jpeg';
    const fileName = `assets/generated_${Date.now()}.${ext}`;
    await handleWriteWorkspaceFile(fileName, base64, 'base64');
    setSavedImages((prev) => ({ ...prev, [img.id]: fileName }));
    if (activeTab === 'chat') {
      setWorkspaceOpen(true);
    }
  };

  const hasMessages = (activeConversation?.messages.length ?? 0) > 0;
  const latestAssistantMessage = useMemo(() => {
    const msgs = activeConversation?.messages || [];
    for (let i = msgs.length - 1; i >= 0; i--) {
      if (msgs[i].role === 'assistant') return msgs[i];
    }
    return undefined;
  }, [activeConversation?.messages]);

  const latestUserMessage = useMemo(() => {
    const msgs = activeConversation?.messages || [];
    for (let i = msgs.length - 1; i >= 0; i--) {
      if (msgs[i].role === 'user') return msgs[i];
    }
    return undefined;
  }, [activeConversation?.messages]);

  return (
    <div
      className="h-[100dvh] w-full flex overflow-hidden bg-[#F8F8F6] dark:bg-[#111317] text-stone-900 dark:text-zinc-100"
      onDragOver={(e) => {
        e.preventDefault();
        if (activeTab === 'chat') setIsDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDragging(false);
      }}
      onDrop={handleDrop}
    >
      <Sidebar
        conversations={conversations}
        activeId={activeConversation?.id || ''}
        activeTab={activeTab}
        isOpen={sidebarOpen}
        isDark={isDark}
        memoryCount={memories.length}
        onCloseMobile={() => setSidebarOpen(false)}
        onSelectConversation={(id) => setActiveId(id)}
        onSelectTab={(tab) => {
          setActiveTab(tab);
          if (tab === 'ide') setWorkspaceOpen(false);
        }}
        onNewChat={handleNewChat}
        onDeleteConversation={handleDeleteConversation}
        onExportActiveChat={handleExportActiveChat}
        onOpenSystemModal={() => setSystemModalOpen(true)}
        onOpenMemoryModal={() => setMemoryModalOpen(true)}
        onToggleTheme={() => setIsDark((d) => !d)}
      />

      <main className="flex-1 flex flex-col min-w-0 relative">
        {isDragging && activeTab === 'chat' && (
          <div className="absolute inset-0 z-30 flex items-center justify-center bg-teal-950/15 dark:bg-teal-950/40 backdrop-blur-[2px] border-2 border-dashed border-teal-700 dark:border-teal-400 m-3 rounded-xl pointer-events-none">
            <div className="px-5 py-3 rounded-lg bg-white dark:bg-zinc-900 border border-stone-200 dark:border-zinc-700 text-sm font-medium text-stone-900 dark:text-zinc-100">
              Drop image to attach to Goffa 1.0
            </div>
          </div>
        )}

        <header className="h-14 shrink-0 px-2 sm:px-6 border-b border-stone-200 dark:border-zinc-800 bg-[#F8F8F6] dark:bg-[#111317] flex items-center justify-between gap-1.5 sm:gap-4">
          <div className="flex items-center gap-1.5 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open navigation sidebar"
              className="lg:hidden p-2 -ml-0.5 rounded-lg text-stone-600 hover:text-stone-900 dark:text-zinc-400 dark:hover:text-zinc-100 hover:bg-stone-200/60 dark:hover:bg-zinc-800 cursor-pointer shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-0.5 sm:gap-1 p-0.5 rounded-lg bg-stone-200/70 dark:bg-zinc-900 shrink-0">
              <button
                type="button"
                onClick={() => setActiveTab('chat')}
                className={`inline-flex items-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  activeTab === 'chat'
                    ? 'bg-white dark:bg-zinc-800 text-stone-900 dark:text-zinc-100 shadow-xs'
                    : 'text-stone-600 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-zinc-100'
                }`}
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span>Chat</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('ide');
                  setWorkspaceOpen(false);
                }}
                className={`inline-flex items-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  activeTab === 'ide'
                    ? 'bg-white dark:bg-zinc-800 text-stone-900 dark:text-zinc-100 shadow-xs'
                    : 'text-stone-600 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-zinc-100'
                }`}
              >
                <Code2 className="w-3.5 h-3.5" />
                <span>IDE</span>
                {devServers.length > 0 && (
                  <span className="tabular-nums opacity-75">· {devServers.length}</span>
                )}
              </button>
            </div>

            <h1 className="hidden md:block text-sm font-medium text-stone-700 dark:text-zinc-300 truncate">
              {activeTab === 'ide'
                ? `5 GB Auto-Free IDE · ${workspaceFiles.length} files`
                : activeConversation?.title || 'New conversation'}
            </h1>
          </div>

          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            <div className="relative" ref={modelMenuRef}>
              <button
                type="button"
                onClick={() => setModelMenuOpen((o) => !o)}
                aria-expanded={modelMenuOpen}
                aria-haspopup="listbox"
                className="inline-flex items-center gap-1 sm:gap-2 px-2 sm:px-3 py-1.5 rounded-lg border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-stone-300 dark:hover:border-zinc-700 text-xs font-medium text-stone-900 dark:text-zinc-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 max-w-[108px] sm:max-w-none"
              >
                <span className="truncate">{activeModel.name}</span>
                <span aria-hidden="true" className="hidden sm:inline text-stone-400 dark:text-zinc-500">
                  ·
                </span>
                <span className="hidden sm:inline text-stone-500 dark:text-zinc-400">
                  {activeModel.supportsImageGeneration
                    ? 'Image & Code'
                    : activeModel.supportsImages
                      ? 'Vision'
                      : 'Code & Logic'}
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-stone-400 shrink-0" />
              </button>

              {modelMenuOpen && (
                <div
                  role="listbox"
                  aria-label="Select Goffa Engine"
                  className="fixed sm:absolute left-3 right-3 sm:left-auto sm:right-0 top-14 sm:top-auto sm:mt-1.5 w-auto sm:w-80 rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-lg py-1.5 z-40"
                >
                  {models.map((m) => {
                    const selected = m.id === activeModel.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        onClick={() => handleSelectModel(m.id)}
                        className={`w-full text-left px-3.5 py-2.5 flex items-start justify-between gap-3 transition-colors cursor-pointer ${
                          selected
                            ? 'bg-stone-100 dark:bg-zinc-800/80'
                            : 'hover:bg-stone-50 dark:hover:bg-zinc-800/40'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-sm font-medium text-stone-900 dark:text-zinc-100">
                            <span>{m.name}</span>
                            <span aria-hidden="true" className="text-stone-400">
                              ·
                            </span>
                            <span className="text-xs font-normal text-stone-500 dark:text-zinc-400">
                              {familyLabel(m.family)} ·{' '}
                              {m.supportsImageGeneration
                                ? 'Image Gen + Vision'
                                : m.supportsImages
                                  ? 'Vision + Code'
                                  : 'Code + Logic'}
                            </span>
                          </div>
                          <p className="text-xs text-stone-500 dark:text-zinc-400 mt-0.5 line-clamp-1">
                            {m.subtitle}
                          </p>
                        </div>
                        {selected && (
                          <Check className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0 mt-0.5" />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setVoiceOpen(true)}
              aria-label="Open Goffa Voice Mode"
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
            >
              <Mic className="w-3.5 h-3.5" />
              <span>Voice</span>
            </button>

            <button
              type="button"
              onClick={() => setMemoryModalOpen(true)}
              className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-stone-300 dark:hover:border-zinc-700 text-xs font-medium text-stone-700 dark:text-zinc-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums"
            >
              <Brain className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
              <span>Memory</span>
              <span className="text-stone-400 dark:text-zinc-500">{memories.length}</span>
            </button>

            {activeTab === 'chat' && (
              <button
                type="button"
                onClick={() => setWorkspaceOpen((o) => !o)}
                className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                  workspaceOpen
                    ? 'border-teal-700 bg-teal-700 text-white dark:border-teal-600 dark:bg-teal-600'
                    : 'border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-stone-300 dark:hover:border-zinc-700 text-stone-700 dark:text-zinc-300'
                }`}
              >
                <Terminal className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Workspace</span>
                {workspaceFiles.length > 0 && (
                  <span className="tabular-nums opacity-80">· {workspaceFiles.length}</span>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={() => setSystemModalOpen(true)}
              className="hidden lg:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-stone-300 dark:hover:border-zinc-700 text-xs font-medium text-stone-700 dark:text-zinc-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>System Prompt</span>
            </button>
          </div>
        </header>

        {activeTab === 'ide' ? (
          <IdeWorkspace
            files={workspaceFiles}
            totalBytes={workspaceBytes}
            quotaBytes={workspaceQuota}
            logs={terminalLogs}
            isRunningTerminal={terminalRunning}
            devServers={devServers}
            mountedIso={mountedIso}
            onMountIso={setMountedIso}
            onRefreshWorkspace={refreshWorkspace}
            onReadFile={handleReadWorkspaceFile}
            onWriteFile={handleWriteWorkspaceFile}
            onDeleteFile={handleDeleteWorkspaceFile}
            onRunCommand={handleRunTerminalCommand}
            onCreateZip={handleCreateZip}
            onBuildIso={handleBuildIso}
            onStartDevServer={handleStartDevServer}
            onStopDevServer={handleStopDevServer}
            onRefreshServers={refreshDevServers}
            onClearLogs={() => setTerminalLogs([])}
            onAskAiInIde={handleAskAiInIde}
            isAiBusy={isStreaming}
            latestAssistantMessage={latestAssistantMessage}
            onStopAi={handleStopStreaming}
            onRetryAi={(id) => void handleRegenerate(id)}
            onPruneSpace={handlePruneWorkspace}
          />
        ) : (
          <>
            <div className="flex-1 overflow-y-auto px-3 sm:px-6">
              {!hasMessages ? (
                <div className="max-w-3xl mx-auto py-5 sm:py-14 flex flex-col items-start">
                  <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-3.5 mb-4 sm:mb-5">
                    <BrandMark size="lg" />
                    <div>
                      <h2 className="font-display text-xl sm:text-3xl font-semibold tracking-tight text-stone-900 dark:text-zinc-100 text-balance">
                        Goffa 1.0 Multimodal, Voice &amp; IDE Studio
                      </h2>
                      <p className="text-xs sm:text-sm text-stone-600 dark:text-zinc-400 mt-1 leading-relaxed">
                        Live Urdu/Hindi/English Voice Mode, real-time Web Search, clear 1024×1024 image generation, persistent memory, and 5 GB Android/npm IDE.
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 mb-1">
                    <button
                      type="button"
                      onClick={() => setVoiceOpen(true)}
                      className="inline-flex items-center gap-2 px-3.5 sm:px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-xs font-medium shadow-xs cursor-pointer"
                    >
                      <Mic className="w-4 h-4" />
                      <span>Start Live Voice (اردو · हिन्दी · EN)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setMemoryModalOpen(true)}
                      className="md:hidden inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-xs font-medium text-stone-700 dark:text-zinc-300 cursor-pointer tabular-nums"
                    >
                      <Brain className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                      <span>Memory · {memories.length}</span>
                    </button>
                  </div>

                  <div className="w-full grid grid-cols-1 md:grid-cols-3 gap-3.5 mt-4">
                    {STARTER_PROMPTS.map((starter) => {
                      const thumbBroken = brokenThumbs[starter.id];
                      return (
                        <button
                          key={starter.id}
                          type="button"
                          onClick={() => void handleStarterClick(starter)}
                          className="group text-left rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 hover:border-teal-700/50 dark:hover:border-teal-500/50 transition-colors overflow-hidden flex flex-col cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
                        >
                          {starter.imageUrl && (
                            <div className="w-full aspect-[4/3] bg-stone-100 dark:bg-zinc-950 border-b border-stone-200 dark:border-zinc-800 overflow-hidden">
                              {thumbBroken ? (
                                <div className="w-full h-full flex items-center justify-center text-xs text-stone-400">
                                  {starter.imageName}
                                </div>
                              ) : (
                                <img
                                  src={starter.imageUrl}
                                  alt={starter.title}
                                  referrerPolicy="no-referrer"
                                  onError={() =>
                                    setBrokenThumbs((prev) => ({ ...prev, [starter.id]: true }))
                                  }
                                  className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                                />
                              )}
                            </div>
                          )}
                          <div className="p-4 flex-1 flex flex-col justify-between gap-2">
                            <div>
                              <div className="text-sm font-semibold text-stone-900 dark:text-zinc-100">
                                {starter.title}
                              </div>
                              <p className="text-xs text-stone-600 dark:text-zinc-400 mt-1 leading-relaxed">
                                {starter.description}
                              </p>
                            </div>
                            <div className="text-xs font-medium text-teal-700 dark:text-teal-400 pt-1">
                              {starter.recommendedModelId === 'goffa-vision'
                                ? 'Run with Goffa 1.0 Vision'
                                : 'Run with Goffa 1.0 Pro'}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="max-w-3xl mx-auto py-6 space-y-6">
                  {activeConversation?.messages.map((msg) => {
                    if (msg.role === 'user') {
                      return (
                        <div key={msg.id} className="flex justify-end group">
                          <div className="max-w-[92%] sm:max-w-[85%] space-y-2">
                            {msg.images && msg.images.length > 0 && (
                              <div className="flex flex-wrap justify-end gap-2">
                                {msg.images.map((img) => (
                                  <button
                                    key={img.id}
                                    type="button"
                                    onClick={() =>
                                      setLightboxImage({ url: img.dataUrl, name: img.name })
                                    }
                                    className="rounded-lg overflow-hidden border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:opacity-90 transition-opacity cursor-pointer"
                                  >
                                    <img
                                      src={img.dataUrl}
                                      alt={img.name}
                                      referrerPolicy="no-referrer"
                                      className="w-32 h-24 sm:w-36 sm:h-28 object-cover"
                                    />
                                  </button>
                                ))}
                              </div>
                            )}
                            {msg.text && (
                              <div
                                dir="auto"
                                className="rounded-xl px-3.5 py-2.5 sm:px-4 sm:py-3 bg-white dark:bg-zinc-900 border border-stone-200 dark:border-zinc-800 text-sm text-stone-900 dark:text-zinc-100 whitespace-pre-wrap break-words leading-relaxed"
                              >
                                {msg.text}
                              </div>
                            )}
                            <div className="flex items-center justify-end gap-2 text-[11px] text-stone-400 dark:text-zinc-500 tabular-nums">
                              <button
                                type="button"
                                onClick={() => handleEditUserMessage(msg)}
                                className="opacity-0 group-hover:opacity-100 focus:opacity-100 inline-flex items-center gap-1 hover:text-stone-700 dark:hover:text-zinc-300 cursor-pointer"
                              >
                                <Pencil className="w-3 h-3" />
                                <span>Reuse</span>
                              </button>
                              <span>You · {formatTime(msg.createdAt)}</span>
                            </div>
                          </div>
                        </div>
                      );
                    }

                    const hasCodeOrWorkspace =
                      msg.text.includes('```goffa-file') ||
                      msg.text.includes('```goffa-exec') ||
                      msg.text.includes('```');

                    return (
                      <div
                        key={msg.id}
                        className="flex items-start gap-3.5 pt-2 border-t border-stone-200/70 dark:border-zinc-800/70 first:border-t-0 first:pt-0"
                      >
                        <BrandMark size="sm" />
                        <div className="min-w-0 flex-1 space-y-3">
                          {(msg.isStreaming && msg.statusPhase && msg.statusPhase !== 'writing' && msg.statusPhase !== 'idle') || msg.thinkingText ? (
                            <div className="rounded-xl border border-stone-200 dark:border-zinc-800 bg-white/80 dark:bg-zinc-900/70 px-3 py-2 text-xs">
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2 text-stone-700 dark:text-zinc-300 font-medium">
                                  {msg.statusPhase === 'checking' || msg.statusPhase === 'searching' ? (
                                    <Globe className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                                  ) : msg.statusPhase === 'generating_image' ? (
                                    <Sparkles className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                                  ) : (
                                    <BrainCircuit className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                                  )}
                                  <span>
                                    {msg.statusLabel || (msg.thinkingText ? 'Reasoning process' : 'Thinking...')}
                                  </span>
                                </div>
                                {msg.thinkingText && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedThinkingIds((p) => ({
                                        ...p,
                                        [msg.id]: !p[msg.id],
                                      }))
                                    }
                                    className="text-[11px] text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                                  >
                                    {expandedThinkingIds[msg.id] ? 'Hide' : 'View thought'}
                                  </button>
                                )}
                              </div>
                              {msg.thinkingText && expandedThinkingIds[msg.id] && (
                                <p className="mt-2 pt-2 border-t border-stone-200/70 dark:border-zinc-800 text-stone-600 dark:text-zinc-400 whitespace-pre-wrap leading-relaxed">
                                  {msg.thinkingText}
                                </p>
                              )}
                            </div>
                          ) : null}

                          {msg.sources && msg.sources.length > 0 && (
                            <div className="space-y-1.5">
                              <div className="flex items-center gap-1.5 text-[11px] font-medium text-stone-500 dark:text-zinc-400">
                                <Globe className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                                <span>Web Sources ({msg.sources.length})</span>
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                {msg.sources.map((src, idx) => (
                                  <a
                                    key={src.url}
                                    href={src.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="flex items-start gap-2.5 p-2.5 rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-teal-600/50 transition-colors"
                                  >
                                    {brokenFavicons[src.url] ? (
                                      <Globe className="w-4 h-4 text-stone-400 shrink-0 mt-0.5" />
                                    ) : (
                                      <img
                                        src={src.faviconUrl}
                                        alt=""
                                        width={16}
                                        height={16}
                                        referrerPolicy="no-referrer"
                                        onError={() =>
                                          setBrokenFavicons((prev) => ({
                                            ...prev,
                                            [src.url]: true,
                                          }))
                                        }
                                        className="w-4 h-4 rounded-sm shrink-0 mt-0.5"
                                      />
                                    )}
                                    <div className="min-w-0 flex-1">
                                      <div className="text-xs font-medium text-stone-900 dark:text-zinc-100 line-clamp-1">
                                        [{idx + 1}] {src.title}
                                      </div>
                                      <div className="text-[11px] text-stone-500 dark:text-zinc-400 truncate flex items-center gap-1">
                                        <span>{src.domain}</span>
                                        <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                                      </div>
                                    </div>
                                  </a>
                                ))}
                              </div>
                            </div>
                          )}

                          {msg.generatedImages && msg.generatedImages.length > 0 && (
                            <div className="space-y-2.5">
                              {msg.generatedImages.map((genImg) => (
                                <div
                                  key={genImg.id}
                                  className="rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden max-w-md"
                                >
                                  {genImg.status === 'error' ? (
                                    <div className="p-4 text-xs text-red-700 dark:text-red-300">
                                      {genImg.error || 'Image generation failed.'}
                                    </div>
                                  ) : genImg.dataUrl ? (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setLightboxImage({
                                            url: genImg.dataUrl!,
                                            name: genImg.prompt || 'Goffa Generated Image',
                                          })
                                        }
                                        className="block w-full cursor-pointer"
                                      >
                                        <img
                                          src={genImg.dataUrl}
                                          alt={genImg.prompt || 'Goffa generated image'}
                                          referrerPolicy="no-referrer"
                                          className={`w-full max-h-[420px] object-contain bg-stone-100 dark:bg-zinc-950 ${
                                            genImg.status === 'partial' ? 'opacity-80 blur-[1px]' : ''
                                          }`}
                                        />
                                      </button>
                                      <div className="px-3.5 py-2.5 border-t border-stone-200 dark:border-zinc-800 flex items-center justify-between gap-2 text-xs">
                                        <span className="text-stone-500 dark:text-zinc-400 truncate tabular-nums">
                                          {genImg.status === 'partial'
                                            ? 'Refining image...'
                                            : `${genImg.width || 1024}×${genImg.height || 1024} · ${(genImg.format || 'jpeg').toUpperCase()}`}
                                        </span>
                                        {genImg.status === 'success' && (
                                          <div className="flex items-center gap-2 shrink-0">
                                            <button
                                              type="button"
                                              onClick={() => void handleSaveGeneratedToWorkspace(genImg)}
                                              className="inline-flex items-center gap-1 text-stone-700 dark:text-zinc-300 hover:text-teal-700 dark:hover:text-teal-400 whitespace-nowrap cursor-pointer"
                                            >
                                              <FolderPlus className="w-3.5 h-3.5" />
                                              <span>
                                                {savedImages[genImg.id] ? 'Saved' : 'To Workspace'}
                                              </span>
                                            </button>
                                            <a
                                              href={genImg.dataUrl}
                                              download={`goffa-image-${genImg.id}.${genImg.format || 'jpg'}`}
                                              className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-400 hover:underline whitespace-nowrap"
                                            >
                                              <Download className="w-3.5 h-3.5" />
                                              <span>Download</span>
                                            </a>
                                          </div>
                                        )}
                                      </div>
                                    </>
                                  ) : (
                                    <div className="p-6 flex items-center gap-3 text-xs text-stone-500 dark:text-zinc-400">
                                      <div className="w-5 h-5 rounded-full border-2 border-teal-700 border-t-transparent animate-spin" />
                                      <span>Rendering clear 1024×1024 image...</span>
                                    </div>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}

                          {msg.error ? (
                            <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 p-3.5 text-sm text-red-800 dark:text-red-300 space-y-2.5">
                              <p>{msg.error}</p>
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => void handleRegenerate(msg.id)}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white dark:bg-zinc-900 border border-red-200 dark:border-red-800 text-xs font-medium text-stone-900 dark:text-zinc-100 hover:bg-stone-50 dark:hover:bg-zinc-800 whitespace-nowrap cursor-pointer"
                                >
                                  <RefreshCw className="w-3.5 h-3.5" />
                                  <span>Retry</span>
                                </button>
                                {activeModel.id !== 'goffa-vision' && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      handleSelectModel('goffa-vision');
                                    }}
                                    className="px-3 py-1.5 rounded-md bg-white dark:bg-zinc-900 border border-stone-200 dark:border-zinc-700 text-xs font-medium text-stone-800 dark:text-zinc-200 hover:bg-stone-50 dark:hover:bg-zinc-800 whitespace-nowrap cursor-pointer"
                                  >
                                    Switch to Goffa 1.0 Vision
                                  </button>
                                )}
                              </div>
                            </div>
                          ) : msg.text ? (
                            <MarkdownMessage
                              content={msg.text}
                              onWriteFile={(p, c) => {
                                setWorkspaceOpen(true);
                                void handleWriteWorkspaceFile(p, c, 'utf8');
                              }}
                              onRunCommand={(cmd) => {
                                setWorkspaceOpen(true);
                                void handleRunTerminalCommand(cmd);
                              }}
                            />
                          ) : !msg.generatedImages?.length ? (
                            <div className="space-y-2 py-1" aria-label="Generating response">
                              <div className="h-3.5 w-3/4 rounded bg-stone-200/80 dark:bg-zinc-800 animate-pulse" />
                              <div className="h-3.5 w-1/2 rounded bg-stone-200/80 dark:bg-zinc-800 animate-pulse" />
                            </div>
                          ) : null}

                          {!msg.isStreaming && !msg.error && (msg.text || msg.generatedImages?.length) && (
                            <div className="flex items-center justify-between gap-4 pt-1 flex-wrap">
                              <div className="text-xs text-stone-500 dark:text-zinc-400 tabular-nums">
                                <span>Goffa 1.0</span>
                                <span aria-hidden="true"> · </span>
                                <span>{msg.modelName || activeModel.name}</span>
                                <span aria-hidden="true"> · </span>
                                <span>{formatTime(msg.createdAt)}</span>
                              </div>
                              <div className="flex items-center gap-1.5">
                                {hasCodeOrWorkspace && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setWorkspaceOpen(false);
                                      setActiveTab('ide');
                                    }}
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs text-teal-700 dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/40 transition-colors whitespace-nowrap cursor-pointer"
                                  >
                                    <Code2 className="w-3.5 h-3.5" />
                                    <span>Open in IDE</span>
                                  </button>
                                )}
                                {msg.text && (
                                  <button
                                    type="button"
                                    onClick={() => void handleCopyMessage(msg.id, msg.text)}
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs text-stone-500 hover:text-stone-900 dark:text-zinc-400 dark:hover:text-zinc-100 hover:bg-stone-200/60 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap cursor-pointer"
                                  >
                                    {copiedMsgId === msg.id ? (
                                      <Check className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                                    ) : (
                                      <Copy className="w-3.5 h-3.5" />
                                    )}
                                    <span>{copiedMsgId === msg.id ? 'Copied' : 'Copy'}</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => void handleRegenerate(msg.id)}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs text-stone-500 hover:text-stone-900 dark:text-zinc-400 dark:hover:text-zinc-100 hover:bg-stone-200/60 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap cursor-pointer"
                                >
                                  <RefreshCw className="w-3.5 h-3.5" />
                                  <span>Regenerate</span>
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                  <div ref={messagesEndRef} />
                </div>
              )}
            </div>

            <div className="shrink-0 px-2.5 sm:px-6 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 bg-[#F8F8F6] dark:bg-[#111317]">
              <div className="max-w-3xl mx-auto">
                {uploadNotice && (
                  <div className="mb-2 flex items-center justify-between gap-3 px-3.5 py-2 rounded-lg border border-amber-300 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/30 text-xs text-amber-900 dark:text-amber-200">
                    <span>{uploadNotice}</span>
                    {!activeModel.supportsImages && (
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleSelectModel('goffa-pro')}
                          className="underline font-medium whitespace-nowrap cursor-pointer"
                        >
                          Use Goffa 1.0 Pro
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSelectModel('goffa-vision')}
                          className="underline font-medium whitespace-nowrap cursor-pointer"
                        >
                          Use Goffa 1.0 Vision
                        </button>
                      </div>
                    )}
                  </div>
                )}

                <div className="rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-2 sm:p-2.5 focus-within:border-teal-700 dark:focus-within:border-teal-500 transition-colors">
                  {pendingImages.length > 0 && (
                    <div className="flex flex-wrap gap-2 pb-2.5 mb-2 border-b border-stone-100 dark:border-zinc-800">
                      {pendingImages.map((img) => (
                        <div
                          key={img.id}
                          className="relative group w-20 h-20 rounded-lg overflow-hidden border border-stone-200 dark:border-zinc-700 bg-stone-100 dark:bg-zinc-950"
                        >
                          <img
                            src={img.dataUrl}
                            alt={img.name}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setPendingImages((prev) => prev.filter((item) => item.id !== img.id))
                            }
                            aria-label={`Remove ${img.name}`}
                            className="absolute top-1 right-1 p-1 rounded-md bg-black/70 text-white hover:bg-black cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <textarea
                    ref={textareaRef}
                    value={inputText}
                    onChange={(e) => setInputText(e.target.value)}
                    onKeyDown={handleKeyDown}
                    onPaste={handlePaste}
                    rows={1}
                    dir="auto"
                    placeholder={
                      imageGenMode
                        ? 'Describe the clear image you want Goffa 1.0 to create...'
                        : activeModel.supportsImages
                          ? `Message ${activeModel.name}, attach an image, or use Voice...`
                          : `Message ${activeModel.name}...`
                    }
                    aria-label="Message input"
                    className="w-full resize-none bg-transparent px-2 py-1.5 text-[16px] sm:text-sm text-stone-900 dark:text-zinc-100 placeholder:text-stone-400 dark:placeholder:text-zinc-500 focus:outline-none max-h-[180px]"
                  />

                  <div className="flex items-center justify-between gap-1.5 sm:gap-2 pt-2">
                    <div className="flex items-center gap-1 sm:gap-1.5 flex-wrap">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        multiple
                        className="hidden"
                        onChange={(e) => {
                          if (e.target.files?.length) {
                            void handleAddFiles(e.target.files);
                          }
                          e.target.value = '';
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-medium text-stone-600 dark:text-zinc-300 hover:bg-stone-100 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
                      >
                        <ImagePlus className="w-4 h-4" />
                        <span className="hidden sm:inline">Attach Image</span>
                        <span className="sm:hidden">Photo</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setImageGenMode((m) => !m)}
                        aria-pressed={imageGenMode}
                        className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                          imageGenMode
                            ? 'bg-teal-700 text-white dark:bg-teal-600'
                            : 'text-stone-600 dark:text-zinc-300 hover:bg-stone-100 dark:hover:bg-zinc-800'
                        }`}
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Create Image</span>
                        <span className="sm:hidden">Image</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setWebSearchMode((s) => !s)}
                        aria-pressed={webSearchMode}
                        className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                          webSearchMode
                            ? 'bg-teal-700 text-white dark:bg-teal-600'
                            : 'text-stone-600 dark:text-zinc-300 hover:bg-stone-100 dark:hover:bg-zinc-800'
                        }`}
                      >
                        <Globe className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Web Search</span>
                        <span className="sm:hidden">Web</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setMemoryModalOpen(true)}
                        aria-label="Open Memory"
                        className="md:hidden inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-medium text-stone-600 dark:text-zinc-300 hover:bg-stone-100 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums"
                      >
                        <Brain className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                        <span>{memories.length}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setSystemModalOpen(true)}
                        aria-label="System Prompt"
                        className="lg:hidden inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-medium text-stone-600 dark:text-zinc-300 hover:bg-stone-100 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <SlidersHorizontal className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                      <span className="hidden lg:inline text-xs text-stone-400 dark:text-zinc-500 whitespace-nowrap">
                        Enter to send · Shift+Enter for newline
                      </span>
                      <button
                        type="button"
                        onClick={() => setVoiceOpen(true)}
                        title="Open Live Voice Mode"
                        aria-label="Open Live Voice Mode"
                        className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-lg border border-stone-200 dark:border-zinc-700 bg-stone-50 hover:bg-stone-100 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-stone-800 dark:text-zinc-100 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Mic className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                        <span className="hidden sm:inline">Voice</span>
                      </button>
                      {isStreaming ? (
                        <button
                          type="button"
                          onClick={handleStopStreaming}
                          className="inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-2 rounded-lg bg-stone-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-medium hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Square className="w-3.5 h-3.5 fill-current" />
                          <span>Stop</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleSubmit()}
                          disabled={!inputText.trim() && pendingImages.length === 0}
                          className="inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-40 disabled:pointer-events-none text-white dark:bg-teal-600 dark:hover:bg-teal-500 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                          <span>Send</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </>
        )}
      </main>

      {activeTab === 'chat' && (
        <WorkspaceDrawer
          isOpen={workspaceOpen}
          files={workspaceFiles}
          totalBytes={workspaceBytes}
          quotaBytes={workspaceQuota}
          logs={terminalLogs}
          isRunning={terminalRunning}
          autoExecute={autoExecuteWorkspace}
          onToggleAutoExecute={() => setAutoExecuteWorkspace((a) => !a)}
          onClose={() => setWorkspaceOpen(false)}
          onOpenIde={() => {
            setWorkspaceOpen(false);
            setActiveTab('ide');
          }}
          onRefresh={() => void refreshWorkspace()}
          onRunCommand={async (cmd) => {
            await handleRunTerminalCommand(cmd);
          }}
          onCreateZip={handleCreateZip}
          onDeleteFile={handleDeleteWorkspaceFile}
          onReadFile={handleReadWorkspaceFile}
          onPruneSpace={handlePruneWorkspace}
          onClearLogs={() => setTerminalLogs([])}
        />
      )}

      <SystemMessageModal
        isOpen={systemModalOpen}
        value={activeConversation?.systemMessage || defaultSystemMessage}
        onClose={() => setSystemModalOpen(false)}
        onSave={handleSaveSystemMessage}
      />

      <MemoryModal
        isOpen={memoryModalOpen}
        memories={memories}
        onClose={() => setMemoryModalOpen(false)}
        onAddMemory={handleAddMemory}
        onDeleteMemory={handleDeleteMemory}
        onClearMemories={handleClearMemories}
      />

      <VoiceModeOverlay
        isOpen={voiceOpen}
        isStreaming={isStreaming}
        latestUserMessage={latestUserMessage}
        latestAssistantMessage={latestAssistantMessage}
        liveCueText={liveCueText}
        livePhase={livePhase}
        livePhaseLabel={livePhaseLabel}
        memories={memories}
        voiceLang={voiceLang}
        onChangeVoiceLang={setVoiceLang}
        onClose={() => setVoiceOpen(false)}
        onSendVoiceTurn={async (txt, opts) => {
          await handleSubmit(
            txt,
            undefined,
            activeModel.id,
            Boolean(opts?.generateImage),
            Boolean(opts?.webSearch),
            true
          );
        }}
        onStopStreaming={handleStopStreaming}
        onRefreshSession={handleRefreshSession}
        onOpenMemoryModal={() => setMemoryModalOpen(true)}
        onSaveImageToWorkspace={handleSaveGeneratedToWorkspace}
      />

      <ImageLightbox image={lightboxImage} onClose={() => setLightboxImage(null)} />
    </div>
  );
}
