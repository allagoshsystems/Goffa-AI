import {
  Archive,
  ChevronDown,
  ChevronRight,
  Disc,
  Download,
  FileCode2,
  FilePlus,
  Folder,
  FolderOpen,
  FolderPlus,
  Loader2,
  PanelRightClose,
  PanelRightOpen,
  Play,
  RefreshCw,
  Save,
  Server,
  Smartphone,
  Sparkles,
  Square,
  Terminal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { IDE_PROJECT_TEMPLATES } from '../data/presets';
import type {
  AndroidIsoMountInfo,
  ChatMessage,
  DevServerInfo,
  IdeProjectTemplate,
  TerminalLogEntry,
  WorkspaceFileEntry,
} from '../types/chat';
import { AndroidSidePanel } from './AndroidSidePanel';
import { DevServerSidePanel } from './DevServerSidePanel';

interface IdeWorkspaceProps {
  files: WorkspaceFileEntry[];
  totalBytes: number;
  quotaBytes: number;
  logs: TerminalLogEntry[];
  isRunningTerminal: boolean;
  devServers: DevServerInfo[];
  mountedIso: AndroidIsoMountInfo | null;
  onMountIso: (iso: AndroidIsoMountInfo | null) => void;
  onRefreshWorkspace: () => Promise<void>;
  onReadFile: (path: string) => Promise<{ path: string; content: string; size: number }>;
  onWriteFile: (path: string, content: string, encoding?: 'utf8' | 'base64') => Promise<void>;
  onDeleteFile: (path: string) => Promise<void>;
  onRunCommand: (
    command: string,
    cwd?: string
  ) => Promise<{ output: string; exitCode: number; cwd?: string; startedDevServer?: DevServerInfo } | void>;
  onCreateZip: () => Promise<void>;
  onBuildIso: () => Promise<WorkspaceFileEntry | null>;
  onStartDevServer: (command: string) => Promise<DevServerInfo | null>;
  onStopDevServer: (id: string) => Promise<void>;
  onRefreshServers: () => Promise<void>;
  onClearLogs: () => void;
  onAskAiInIde: (prompt: string, activePath: string | null, activeContent: string) => Promise<void>;
  isAiBusy: boolean;
  latestAssistantMessage?: ChatMessage;
  onStopAi?: () => void;
  onRetryAi?: (assistantMessageId: string) => void;
  onPruneSpace?: () => Promise<{ freedBytes: number; removedPaths: string[] } | void>;
}

interface TreeNode {
  name: string;
  path: string;
  isDir: boolean;
  size?: number;
  isZip?: boolean;
  isIso?: boolean;
  children: TreeNode[];
}

function buildFileTree(entries: WorkspaceFileEntry[]): TreeNode[] {
  const root: TreeNode[] = [];
  for (const file of entries) {
    const parts = file.path.split('/');
    let level = root;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const currentPath = parts.slice(0, i + 1).join('/');
      const isLast = i === parts.length - 1;
      let existing = level.find((n) => n.name === part && n.isDir === !isLast);
      if (!existing) {
        existing = {
          name: part,
          path: currentPath,
          isDir: !isLast,
          size: isLast ? file.size : undefined,
          isZip: isLast ? file.isZip : undefined,
          isIso: isLast ? file.isIso : undefined,
          children: [],
        };
        level.push(existing);
      }
      level = existing.children;
    }
  }

  const sortNodes = (nodes: TreeNode[]): TreeNode[] => {
    nodes.sort((a, b) => {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    nodes.forEach((n) => {
      if (n.children.length > 0) sortNodes(n.children);
    });
    return nodes;
  };
  return sortNodes(root);
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function detectLanguage(filePath: string | null): string {
  if (!filePath) return 'text';
  const ext = filePath.split('.').pop()?.toLowerCase() || '';
  const map: Record<string, string> = {
    ts: 'TypeScript',
    tsx: 'TSX',
    js: 'JavaScript',
    jsx: 'JSX',
    kt: 'Kotlin',
    java: 'Java',
    gradle: 'Gradle',
    xml: 'XML',
    py: 'Python',
    json: 'JSON',
    html: 'HTML',
    css: 'CSS',
    md: 'Markdown',
    sh: 'Shell',
    txt: 'Text',
  };
  return map[ext] || ext.toUpperCase() || 'Text';
}

export function IdeWorkspace({
  files,
  totalBytes,
  quotaBytes,
  logs,
  isRunningTerminal,
  devServers,
  mountedIso,
  onMountIso,
  onRefreshWorkspace,
  onReadFile,
  onWriteFile,
  onDeleteFile,
  onRunCommand,
  onCreateZip,
  onBuildIso,
  onStartDevServer,
  onStopDevServer,
  onRefreshServers,
  onClearLogs,
  onAskAiInIde,
  isAiBusy,
  latestAssistantMessage,
  onStopAi,
  onRetryAi,
  onPruneSpace,
}: IdeWorkspaceProps) {
  const [openTabs, setOpenTabs] = useState<string[]>([]);
  const [activeFile, setActiveFile] = useState<string | null>(null);
  const [buffers, setBuffers] = useState<Record<string, string>>({});
  const [dirtyFiles, setDirtyFiles] = useState<Record<string, boolean>>({});
  const [expandedDirs, setExpandedDirs] = useState<Record<string, boolean>>({
    app: true,
    'app/src': true,
    'app/src/main': true,
    src: true,
  });

  const [mobilePane, setMobilePane] = useState<'files' | 'code' | 'terminal' | 'android' | 'preview'>('code');
  const [terminalOpen, setTerminalOpen] = useState(true);
  const [sideOpen, setSideOpen] = useState(true);
  const [sideMode, setSideMode] = useState<'android' | 'devserver'>('android');
  const [cwd, setCwd] = useState('.');
  const [cmdInput, setCmdInput] = useState('');
  const [cmdHistory, setCmdHistory] = useState<string[]>([]);
  const [historyIdx, setHistoryIdx] = useState(-1);
  const [aiPrompt, setAiPrompt] = useState('');
  const [showAiDrawer, setShowAiDrawer] = useState(false);
  const [pruneNote, setPruneNote] = useState<string | null>(null);
  const [pruning, setPruning] = useState(false);
  const [creatingType, setCreatingType] = useState<'file' | 'folder' | null>(null);
  const [newEntryPath, setNewEntryPath] = useState('');
  const [templateMenuOpen, setTemplateMenuOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [applyingTemplate, setApplyingTemplate] = useState(false);
  const [cursorLine, setCursorLine] = useState(1);

  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const editorRef = useRef<HTMLTextAreaElement | null>(null);
  const gutterRef = useRef<HTMLDivElement | null>(null);
  const terminalEndRef = useRef<HTMLDivElement | null>(null);

  const tree = useMemo(() => buildFileTree(files), [files]);

  // Open first editable file automatically if none is selected
  useEffect(() => {
    if (!activeFile && files.length > 0) {
      const candidate =
        files.find((f) => f.path.endsWith('MainActivity.kt')) ||
        files.find((f) => f.path.endsWith('server.js')) ||
        files.find((f) => f.path.endsWith('app.py')) ||
        files.find((f) => !f.isZip && !f.isIso);
      if (candidate) {
        void openFileInEditor(candidate.path);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [files.length]);

  useEffect(() => {
    terminalEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [logs.length]);

  // Auto-refresh open clean buffers when workspace files change (e.g. AI writes a file)
  useEffect(() => {
    for (const tabPath of openTabs) {
      if (!dirtyFiles[tabPath] && files.some((f) => f.path === tabPath)) {
        onReadFile(tabPath)
          .then((res) => {
            setBuffers((prev) =>
              prev[tabPath] === res.content ? prev : { ...prev, [tabPath]: res.content }
            );
          })
          .catch(() => {});
      }
    }
  }, [files, openTabs, dirtyFiles, onReadFile]);

  const openFileInEditor = useCallback(
    async (filePath: string) => {
      if (!openTabs.includes(filePath)) {
        setOpenTabs((prev) => [...prev, filePath]);
      }
      setActiveFile(filePath);
      setMobilePane('code');
      if (
        filePath.endsWith('.kt') ||
        filePath.endsWith('.java') ||
        filePath.endsWith('AndroidManifest.xml') ||
        filePath.endsWith('.gradle') ||
        filePath.endsWith('.iso')
      ) {
        setSideMode('android');
      }
      if (buffers[filePath] === undefined) {
        try {
          const res = await onReadFile(filePath);
          setBuffers((prev) => ({ ...prev, [filePath]: res.content }));
        } catch (err) {
          setBuffers((prev) => ({
            ...prev,
            [filePath]: `/* ${err instanceof Error ? err.message : 'Unable to preview binary file'} */`,
          }));
        }
      }
    },
    [openTabs, buffers, onReadFile]
  );

  const handleCloseTab = (tabPath: string) => {
    setOpenTabs((prev) => {
      const next = prev.filter((p) => p !== tabPath);
      if (activeFile === tabPath) {
        setActiveFile(next[next.length - 1] || null);
      }
      return next;
    });
  };

  const handleSaveActive = useCallback(async () => {
    if (!activeFile) return;
    setSaving(true);
    try {
      await onWriteFile(activeFile, buffers[activeFile] ?? '', 'utf8');
      setDirtyFiles((prev) => ({ ...prev, [activeFile]: false }));
    } finally {
      setSaving(false);
    }
  }, [activeFile, buffers, onWriteFile]);

  const handleEditorKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      void handleSaveActive();
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      const target = e.currentTarget;
      const start = target.selectionStart;
      const end = target.selectionEnd;
      const current = buffers[activeFile || ''] ?? '';
      const updated = current.slice(0, start) + '  ' + current.slice(end);
      if (activeFile) {
        setBuffers((prev) => ({ ...prev, [activeFile]: updated }));
        setDirtyFiles((prev) => ({ ...prev, [activeFile]: true }));
        requestAnimationFrame(() => {
          target.selectionStart = target.selectionEnd = start + 2;
        });
      }
    }
  };

  const handleRunTerminal = async (commandText: string) => {
    const cmd = commandText.trim();
    if (!cmd) return;
    const res = await onRunCommand(cmd, cwd);
    if (res && typeof res === 'object') {
      if (res.cwd) setCwd(res.cwd);
      if (res.startedDevServer) {
        setSideOpen(true);
        setSideMode('devserver');
        setMobilePane('preview');
      }
    }
  };

  const handleTerminalSubmit = async () => {
    const cmd = cmdInput.trim();
    if (!cmd || isRunningTerminal) return;
    setCmdHistory((prev) => [cmd, ...prev.slice(0, 40)]);
    setHistoryIdx(-1);
    setCmdInput('');
    await handleRunTerminal(cmd);
  };

  const handleTerminalKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void handleTerminalSubmit();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (cmdHistory.length > 0) {
        const nextIdx = Math.min(cmdHistory.length - 1, historyIdx + 1);
        setHistoryIdx(nextIdx);
        setCmdInput(cmdHistory[nextIdx]);
      }
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (historyIdx > 0) {
        const nextIdx = historyIdx - 1;
        setHistoryIdx(nextIdx);
        setCmdInput(cmdHistory[nextIdx]);
      } else {
        setHistoryIdx(-1);
        setCmdInput('');
      }
    }
  };

  const handleApplyTemplate = async (tpl: IdeProjectTemplate) => {
    setApplyingTemplate(true);
    setTemplateMenuOpen(false);
    try {
      for (const file of tpl.files) {
        await onWriteFile(file.path, file.content, 'utf8');
        setBuffers((prev) => ({ ...prev, [file.path]: file.content }));
        setDirtyFiles((prev) => ({ ...prev, [file.path]: false }));
      }
      const primary = tpl.files[tpl.files.length - 1]?.path || tpl.files[0]?.path;
      if (primary) {
        setOpenTabs((prev) => Array.from(new Set([...prev, ...tpl.files.slice(0, 3).map((f) => f.path)])));
        setActiveFile(primary);
      }
      setSideOpen(true);
      if (tpl.category === 'android') {
        setSideMode('android');
        setMobilePane('android');
      } else {
        setSideMode('devserver');
        setMobilePane('preview');
      }
      if (tpl.startDevServer && tpl.postCommand) {
        await onStartDevServer(tpl.postCommand);
      } else if (tpl.postCommand) {
        await handleRunTerminal(tpl.postCommand);
      }
    } finally {
      setApplyingTemplate(false);
    }
  };

  const handleCreateEntry = async () => {
    const clean = newEntryPath.trim().replace(/^\/+/, '');
    if (!clean) return;
    if (creatingType === 'folder') {
      await handleRunTerminal(`mkdir -p "${clean}"`);
      setExpandedDirs((prev) => ({ ...prev, [clean]: true }));
    } else {
      await onWriteFile(clean, '', 'utf8');
      setBuffers((prev) => ({ ...prev, [clean]: '' }));
      setOpenTabs((prev) => (prev.includes(clean) ? prev : [...prev, clean]));
      setActiveFile(clean);
    }
    setCreatingType(null);
    setNewEntryPath('');
  };

  const handleUploadWorkspaceFiles = async (fileList: FileList) => {
    for (const file of Array.from(fileList)) {
      const arrayBuf = await file.arrayBuffer();
      const bytes = new Uint8Array(arrayBuf);
      let binary = '';
      for (let i = 0; i < bytes.length; i++) {
        binary += String.fromCharCode(bytes[i]);
      }
      const b64 = btoa(binary);
      await onWriteFile(file.name, b64, 'base64');
    }
  };

  const handleRunActiveFile = async () => {
    if (!activeFile) return;
    if (dirtyFiles[activeFile]) {
      await handleSaveActive();
    }
    setTerminalOpen(true);
    if (activeFile.endsWith('.py')) {
      await handleRunTerminal(`python3 ${activeFile}`);
    } else if (activeFile.endsWith('.js') || activeFile.endsWith('.mjs')) {
      await handleRunTerminal(`node ${activeFile}`);
    } else if (activeFile.endsWith('.kt') || activeFile.endsWith('.java') || activeFile.endsWith('.gradle')) {
      setSideOpen(true);
      setSideMode('android');
      await handleRunTerminal('gradle assembleDebug');
    } else if (activeFile === 'package.json') {
      await handleRunTerminal('npm start');
    } else if (activeFile.endsWith('.html')) {
      await handleRunTerminal('python3 -m http.server');
    } else {
      await handleRunTerminal(`cat ${activeFile}`);
    }
  };

  const handleSubmitAiIde = async () => {
    const q = aiPrompt.trim();
    if (!q || isAiBusy) return;
    setAiPrompt('');
    setShowAiDrawer(true);
    await onAskAiInIde(q, activeFile, activeFile ? buffers[activeFile] || '' : '');
  };

  const handlePruneClick = async () => {
    if (!onPruneSpace || pruning) return;
    setPruning(true);
    try {
      const res = await onPruneSpace();
      if (res && typeof res.freedBytes === 'number') {
        setPruneNote(
          res.freedBytes > 0
            ? `Freed ${formatBytes(res.freedBytes)}`
            : 'Workspace already clean'
        );
        setTimeout(() => setPruneNote(null), 3500);
      }
    } finally {
      setPruning(false);
    }
  };

  const activeContent = activeFile ? buffers[activeFile] ?? '' : '';
  const lineCount = activeContent ? activeContent.split('\n').length : 1;
  const quotaGb = (quotaBytes / (1024 * 1024 * 1024)).toFixed(1);
  const usedPercent = Math.min(100, Math.round((totalBytes / quotaBytes) * 100));

  const renderTree = (nodes: TreeNode[], depth = 0) =>
    nodes.map((node) => {
      if (node.isDir) {
        const expanded = expandedDirs[node.path] ?? depth < 2;
        return (
          <div key={node.path}>
            <button
              type="button"
              onClick={() =>
                setExpandedDirs((prev) => ({ ...prev, [node.path]: !expanded }))
              }
              style={{ paddingLeft: `${8 + depth * 12}px` }}
              className="w-full flex items-center gap-1.5 py-1 pr-2 rounded text-left text-xs text-stone-700 dark:text-zinc-300 hover:bg-stone-200/70 dark:hover:bg-zinc-800/70 cursor-pointer"
            >
              {expanded ? (
                <ChevronDown className="w-3.5 h-3.5 text-stone-400 shrink-0" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-stone-400 shrink-0" />
              )}
              {expanded ? (
                <FolderOpen className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
              ) : (
                <Folder className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
              )}
              <span className="truncate font-medium">{node.name}</span>
            </button>
            {expanded && <div>{renderTree(node.children, depth + 1)}</div>}
          </div>
        );
      }

      const selected = node.path === activeFile;
      return (
        <div
          key={node.path}
          style={{ paddingLeft: `${20 + depth * 12}px` }}
          className={`group flex items-center justify-between gap-1.5 py-1 pr-1.5 rounded text-xs transition-colors ${
            selected
              ? 'bg-teal-700/12 text-teal-900 dark:bg-teal-500/15 dark:text-teal-300 font-medium'
              : 'text-stone-700 dark:text-zinc-300 hover:bg-stone-200/60 dark:hover:bg-zinc-800/60'
          }`}
        >
          <button
            type="button"
            onClick={() => void openFileInEditor(node.path)}
            className="flex items-center gap-1.5 min-w-0 flex-1 text-left cursor-pointer"
          >
            {node.isIso ? (
              <Disc className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
            ) : node.isZip ? (
              <Archive className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
            ) : (
              <FileCode2 className="w-3.5 h-3.5 text-stone-400 dark:text-zinc-500 shrink-0" />
            )}
            <span className="font-mono truncate">{node.name}</span>
          </button>

          <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 shrink-0">
            <a
              href={`/api/workspace/download?path=${encodeURIComponent(node.path)}`}
              download
              aria-label={`Download ${node.path}`}
              className="p-0.5 rounded text-stone-400 hover:text-teal-700 dark:hover:text-teal-400"
            >
              <Download className="w-3 h-3" />
            </a>
            <button
              type="button"
              onClick={() => void onDeleteFile(node.path)}
              aria-label={`Delete ${node.path}`}
              className="p-0.5 rounded text-stone-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          </div>
        </div>
      );
    });

  const showSideOnMobile = mobilePane === 'android' || mobilePane === 'preview';
  const effectiveSideMode = mobilePane === 'preview' ? 'devserver' : mobilePane === 'android' ? 'android' : sideMode;

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#F8F8F6] dark:bg-[#111317] overflow-hidden">
      {/* Mobile Phone IDE Switcher Bar (< lg) */}
      <div className="lg:hidden shrink-0 px-2 py-1.5 border-b border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 flex items-center gap-1 overflow-x-auto">
        {(
          [
            { id: 'files', label: `Files (${files.length})` },
            { id: 'code', label: 'Code' },
            { id: 'terminal', label: 'Terminal' },
            { id: 'android', label: mountedIso ? 'Android · ISO' : 'Android' },
            { id: 'preview', label: devServers.length > 0 ? `Preview (${devServers.length})` : 'Preview' },
          ] as const
        ).map((tab) => {
          const active = mobilePane === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setMobilePane(tab.id);
                if (tab.id === 'android') {
                  setSideOpen(true);
                  setSideMode('android');
                } else if (tab.id === 'preview') {
                  setSideOpen(true);
                  setSideMode('devserver');
                }
              }}
              className={`px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                active
                  ? 'bg-teal-700 text-white dark:bg-teal-600'
                  : 'text-stone-600 dark:text-zinc-300 bg-stone-100 dark:bg-zinc-800'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Main Responsive IDE Workspace */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {/* Left: File Explorer (252px desktop, full screen on mobile 'files' tab) */}
        <aside
          className={`${
            mobilePane === 'files' ? 'flex flex-1' : 'hidden lg:flex'
          } w-full lg:w-[252px] shrink-0 border-b lg:border-b-0 lg:border-r border-stone-200 dark:border-zinc-800 bg-[#F1F0EC] dark:bg-zinc-950 flex-col min-h-0`}
        >
          <div className="px-3 py-2 border-b border-stone-200 dark:border-zinc-800 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-stone-800 dark:text-zinc-200">
              Explorer
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setCreatingType('file')}
                title="New File"
                aria-label="New File"
                className="p-1 rounded text-stone-600 dark:text-zinc-400 hover:bg-stone-200 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <FilePlus className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setCreatingType('folder')}
                title="New Folder"
                aria-label="New Folder"
                className="p-1 rounded text-stone-600 dark:text-zinc-400 hover:bg-stone-200 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <FolderPlus className="w-3.5 h-3.5" />
              </button>
              <input
                ref={uploadInputRef}
                type="file"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files?.length) void handleUploadWorkspaceFiles(e.target.files);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => uploadInputRef.current?.click()}
                title="Upload Files"
                aria-label="Upload Files"
                className="p-1 rounded text-stone-600 dark:text-zinc-400 hover:bg-stone-200 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => void onRefreshWorkspace()}
                title="Refresh Tree"
                aria-label="Refresh Tree"
                className="p-1 rounded text-stone-600 dark:text-zinc-400 hover:bg-stone-200 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Starter Template Picker */}
          <div className="px-2.5 py-2 border-b border-stone-200 dark:border-zinc-800 flex items-center gap-1.5 relative">
            <button
              type="button"
              onClick={() => setTemplateMenuOpen((o) => !o)}
              disabled={applyingTemplate}
              className="flex-1 inline-flex items-center justify-between px-2.5 py-1.5 rounded-md border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-xs font-medium text-stone-800 dark:text-zinc-200 hover:border-teal-700/60 whitespace-nowrap cursor-pointer"
            >
              <span>{applyingTemplate ? 'Loading template...' : 'New Starter Project'}</span>
              <ChevronDown className="w-3.5 h-3.5 text-stone-400" />
            </button>
            <button
              type="button"
              onClick={() => void onCreateZip()}
              disabled={files.length === 0}
              title="Bundle workspace into ZIP"
              aria-label="Bundle workspace into ZIP"
              className="p-1.5 rounded-md border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-stone-700 dark:text-zinc-300 hover:bg-stone-100 dark:hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
            >
              <Archive className="w-3.5 h-3.5" />
            </button>

            {templateMenuOpen && (
              <div className="absolute left-2 right-2 top-full mt-1 rounded-lg border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-lg py-1 z-30">
                {IDE_PROJECT_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => void handleApplyTemplate(tpl)}
                    className="w-full text-left px-3 py-2 hover:bg-stone-50 dark:hover:bg-zinc-800 cursor-pointer"
                  >
                    <div className="text-xs font-semibold text-stone-900 dark:text-zinc-100">
                      {tpl.name}
                    </div>
                    <div className="text-[11px] text-stone-500 dark:text-zinc-400 mt-0.5 leading-snug">
                      {tpl.summary}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {creatingType && (
            <div className="p-2 border-b border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 flex items-center gap-1">
              <input
                type="text"
                value={newEntryPath}
                onChange={(e) => setNewEntryPath(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleCreateEntry();
                  if (e.key === 'Escape') setCreatingType(null);
                }}
                placeholder={creatingType === 'folder' ? 'src/components' : 'app/Main.kt'}
                autoFocus
                className="flex-1 min-w-0 px-2 py-1 rounded border border-stone-300 dark:border-zinc-700 bg-stone-50 dark:bg-zinc-950 text-[16px] sm:text-xs font-mono focus:outline-none focus:ring-1 focus:ring-teal-600"
              />
              <button
                type="button"
                onClick={() => void handleCreateEntry()}
                className="px-2 py-1 rounded bg-teal-700 text-white text-xs cursor-pointer"
              >
                Add
              </button>
            </div>
          )}

          <div className="flex-1 overflow-y-auto p-1.5 space-y-0.5">
            {files.length === 0 ? (
              <div className="p-3 space-y-2">
                <p className="text-xs text-stone-500 dark:text-zinc-400">
                  Workspace is empty. Load a starter template:
                </p>
                <div className="space-y-1.5">
                  {IDE_PROJECT_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => void handleApplyTemplate(tpl)}
                      className="w-full text-left p-2 rounded-lg border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-teal-700/60 text-xs cursor-pointer"
                    >
                      <div className="font-medium text-stone-900 dark:text-zinc-100">{tpl.name}</div>
                      <div className="text-[11px] text-stone-500 dark:text-zinc-400 mt-0.5 line-clamp-2">
                        {tpl.summary}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              renderTree(tree)
            )}
          </div>

          {/* 5 GB Self-Freeing Storage Quota Bar */}
          <div className="px-3 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] lg:pb-2 border-t border-stone-200 dark:border-zinc-800 space-y-1.5 bg-white/60 dark:bg-zinc-900/50">
            <div className="flex items-center justify-between text-[11px] text-stone-600 dark:text-zinc-400 tabular-nums">
              <span>Auto-Free Space</span>
              <span>
                {formatBytes(totalBytes)} / {quotaGb} GB ({usedPercent}%)
              </span>
            </div>
            <div className="h-1.5 rounded-full bg-stone-200 dark:bg-zinc-800 overflow-hidden">
              <div
                className="h-full bg-teal-700 dark:bg-teal-500 transition-all"
                style={{ width: `${Math.max(usedPercent, totalBytes > 0 ? 2 : 0)}%` }}
              />
            </div>
            {onPruneSpace && (
              <div className="flex items-center justify-between gap-2 pt-0.5">
                <span className="text-[10px] text-stone-500 dark:text-zinc-400 truncate">
                  {pruneNote || 'Self-cleaning at 88%'}
                </span>
                <button
                  type="button"
                  onClick={() => void handlePruneClick()}
                  disabled={pruning}
                  className="text-[11px] font-medium text-teal-700 dark:text-teal-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {pruning ? 'Cleaning...' : 'Free Space'}
                </button>
              </div>
            )}
          </div>
        </aside>

        {/* Center: Code Editor + AI Bar + Integrated Terminal */}
        <section
          className={`${
            mobilePane === 'code' || mobilePane === 'terminal' ? 'flex' : 'hidden lg:flex'
          } flex-1 min-w-0 min-h-0 flex-col`}
        >
          {/* AI Inline Copilot Bar */}
          <div className="px-2.5 sm:px-3 py-2 border-b border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
            <input
              type="text"
              value={aiPrompt}
              onChange={(e) => setAiPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleSubmitAiIde();
              }}
              placeholder={
                activeFile
                  ? `Ask Goffa 1.0 to edit ${activeFile} or run npm/pip/gradle...`
                  : 'Ask Goffa 1.0 to create an Android app, Vite server, or Python API...'
              }
              aria-label="Ask Goffa 1.0 in IDE"
              className="flex-1 min-w-0 bg-transparent text-[16px] sm:text-xs text-stone-900 dark:text-zinc-100 placeholder:text-stone-400 dark:placeholder:text-zinc-500 focus:outline-none"
            />
            {isAiBusy && onStopAi ? (
              <button
                type="button"
                onClick={onStopAi}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-stone-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Square className="w-3 h-3 fill-current" />
                <span>Stop</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleSubmitAiIde()}
                disabled={!aiPrompt.trim() || isAiBusy}
                className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-md bg-teal-700 hover:bg-teal-800 disabled:opacity-40 text-white dark:bg-teal-600 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isAiBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{isAiBusy ? 'Working...' : 'Apply AI'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setSideOpen((o) => !o)}
              aria-label="Toggle right integration panel"
              className="hidden lg:inline-flex p-1.5 rounded-md border border-stone-200 dark:border-zinc-700 text-stone-600 dark:text-zinc-300 hover:bg-stone-100 dark:hover:bg-zinc-800 cursor-pointer shrink-0"
            >
              {sideOpen ? <PanelRightClose className="w-4 h-4" /> : <PanelRightOpen className="w-4 h-4" />}
            </button>
          </div>

          {/* Live AI Copilot Status & Output Drawer */}
          {(showAiDrawer || isAiBusy || Boolean(latestAssistantMessage?.error)) && latestAssistantMessage && (
            <div className="px-3 py-2 border-b border-stone-200 dark:border-zinc-800 bg-teal-50/50 dark:bg-zinc-900/90 text-xs flex flex-col gap-1.5 max-h-40 overflow-y-auto">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-medium text-stone-800 dark:text-zinc-200">
                  {isAiBusy ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-700 dark:text-teal-400" />
                      <span>Goffa 1.0 is generating IDE code & commands...</span>
                    </>
                  ) : latestAssistantMessage.error ? (
                    <span className="text-red-700 dark:text-red-300">
                      {latestAssistantMessage.error}
                    </span>
                  ) : (
                    <span className="text-teal-800 dark:text-teal-300">
                      Goffa 1.0 response synced to workspace
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {latestAssistantMessage.error && onRetryAi && (
                    <button
                      type="button"
                      onClick={() => onRetryAi(latestAssistantMessage.id)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white dark:bg-zinc-800 border border-stone-300 dark:border-zinc-700 text-[11px] font-medium hover:bg-stone-100 cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Retry</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowAiDrawer(false)}
                    aria-label="Hide AI output banner"
                    className="text-stone-400 hover:text-stone-700 dark:hover:text-zinc-200 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              {!latestAssistantMessage.error && latestAssistantMessage.text && (
                <pre className="whitespace-pre-wrap break-words font-mono text-[11px] text-stone-700 dark:text-zinc-300 leading-relaxed max-h-24 overflow-y-auto">
                  {latestAssistantMessage.text}
                </pre>
              )}
            </div>
          )}

          {/* Code Pane (Desktop always visible; Mobile visible when mobilePane === 'code') */}
          <div
            className={`${
              mobilePane === 'code' ? 'flex flex-1' : 'hidden lg:flex lg:flex-1'
            } min-h-0 flex-col overflow-hidden`}
          >
            {/* Editor Tabs & Toolbar */}
            <div className="h-10 shrink-0 px-2 border-b border-stone-200 dark:border-zinc-800 bg-[#F1F0EC] dark:bg-zinc-950 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1 overflow-x-auto min-w-0">
                {openTabs.map((tabPath) => {
                  const active = tabPath === activeFile;
                  const dirty = dirtyFiles[tabPath];
                  const name = tabPath.split('/').pop() || tabPath;
                  return (
                    <div
                      key={tabPath}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-mono whitespace-nowrap shrink-0 border ${
                        active
                          ? 'bg-white dark:bg-zinc-900 border-stone-200 dark:border-zinc-700 text-stone-900 dark:text-zinc-100'
                          : 'border-transparent text-stone-600 dark:text-zinc-400 hover:bg-stone-200/60 dark:hover:bg-zinc-900/60'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setActiveFile(tabPath)}
                        className="cursor-pointer"
                      >
                        {name}
                        {dirty ? ' *' : ''}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCloseTab(tabPath)}
                        aria-label={`Close ${name}`}
                        className="text-stone-400 hover:text-stone-800 dark:hover:text-zinc-200 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {activeFile && (
                  <>
                    <span className="hidden sm:inline text-[11px] text-stone-500 dark:text-zinc-400 tabular-nums">
                      {detectLanguage(activeFile)} · Ln {cursorLine}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleSaveActive()}
                      disabled={saving || !dirtyFiles[activeFile]}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-stone-900 hover:bg-stone-800 disabled:opacity-40 text-white dark:bg-zinc-100 dark:text-zinc-900 text-xs font-medium whitespace-nowrap cursor-pointer"
                    >
                      <Save className="w-3 h-3" />
                      <span>{saving ? 'Saving' : 'Save'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleRunActiveFile()}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-teal-700 hover:bg-teal-800 text-white dark:bg-teal-600 text-xs font-medium whitespace-nowrap cursor-pointer"
                    >
                      <Play className="w-3 h-3" />
                      <span>Run</span>
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setTerminalOpen((o) => !o)}
                  className={`hidden lg:inline-flex items-center gap-1 px-2.5 py-1 rounded border text-xs font-medium whitespace-nowrap cursor-pointer ${
                    terminalOpen
                      ? 'border-teal-700 bg-teal-50 text-teal-800 dark:border-teal-500 dark:bg-teal-950/40 dark:text-teal-300'
                      : 'border-stone-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-stone-700 dark:text-zinc-300'
                  }`}
                >
                  <Terminal className="w-3 h-3" />
                  <span>Terminal</span>
                </button>
              </div>
            </div>

            {/* Code Editor Surface */}
            <div className="flex-1 min-h-0 flex overflow-hidden bg-white dark:bg-[#0D1015]">
              {activeFile ? (
                <div className="flex-1 flex min-h-0 overflow-hidden relative">
                  <div
                    ref={gutterRef}
                    aria-hidden="true"
                    className="w-10 sm:w-12 py-3 pr-2 text-right font-mono text-xs leading-6 text-stone-400 dark:text-zinc-600 bg-stone-50 dark:bg-zinc-950 border-r border-stone-200 dark:border-zinc-800 select-none overflow-hidden tabular-nums shrink-0"
                  >
                    {Array.from({ length: lineCount }, (_, i) => (
                      <div key={i}>{i + 1}</div>
                    ))}
                  </div>
                  <textarea
                    ref={editorRef}
                    value={activeContent}
                    onChange={(e) => {
                      const val = e.target.value;
                      setBuffers((prev) => ({ ...prev, [activeFile]: val }));
                      setDirtyFiles((prev) => ({ ...prev, [activeFile]: true }));
                    }}
                    onScroll={(e) => {
                      if (gutterRef.current) {
                        gutterRef.current.scrollTop = e.currentTarget.scrollTop;
                      }
                    }}
                    onClick={(e) => {
                      const pos = e.currentTarget.selectionStart;
                      setCursorLine(e.currentTarget.value.slice(0, pos).split('\n').length);
                    }}
                    onKeyUp={(e) => {
                      const pos = e.currentTarget.selectionStart;
                      setCursorLine(e.currentTarget.value.slice(0, pos).split('\n').length);
                    }}
                    onKeyDown={handleEditorKeyDown}
                    spellCheck={false}
                    aria-label={`Code editor for ${activeFile}`}
                    className="flex-1 p-3 font-mono text-[16px] sm:text-xs leading-6 text-stone-900 dark:text-zinc-100 bg-transparent resize-none focus:outline-none overflow-auto whitespace-pre"
                  />
                </div>
              ) : (
                <div className="flex-1 flex flex-col items-center justify-center p-6 sm:p-8 text-center">
                  <FileCode2 className="w-9 h-9 text-stone-300 dark:text-zinc-700 mb-3" />
                  <h3 className="text-sm font-semibold text-stone-800 dark:text-zinc-200">
                    Goffa 1.0 IDE Ready (5 GB Self-Freeing)
                  </h3>
                  <p className="text-xs text-stone-500 dark:text-zinc-400 mt-1 max-w-md">
                    Open a file from Files, choose a starter template (Android Kotlin, Node Dev Server, or Python + pip), or ask Goffa AI above to scaffold your project.
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Integrated Modern Terminal (always full-screen on mobile 'terminal' tab; bottom pane on desktop when open) */}
          <div
            className={`${
              mobilePane === 'terminal'
                ? 'flex flex-1 min-h-0'
                : terminalOpen
                  ? 'hidden lg:flex lg:h-56 shrink-0'
                  : 'hidden'
            } border-t border-stone-200 dark:border-zinc-800 bg-stone-950 text-stone-100 flex-col`}
          >
            <div className="px-3 py-1.5 border-b border-zinc-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 overflow-x-auto">
                <span className="text-[11px] font-mono text-teal-400 whitespace-nowrap shrink-0 mr-1">
                  {cwd === '.' ? '/workspace' : `/workspace/${cwd}`}
                </span>
                {[
                  'npm install',
                  'npm run dev',
                  'pip list',
                  'gradle assembleDebug',
                  'iso-pull auto',
                  'workspace-gc',
                  'df',
                ].map((quickCmd) => (
                  <button
                    key={quickCmd}
                    type="button"
                    onClick={() => void handleRunTerminal(quickCmd)}
                    disabled={isRunningTerminal}
                    className="px-2 py-0.5 rounded bg-zinc-900 hover:bg-zinc-800 text-zinc-300 font-mono text-[11px] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {quickCmd}
                  </button>
                ))}
              </div>
              {logs.length > 0 && (
                <button
                  type="button"
                  onClick={onClearLogs}
                  className="text-[11px] text-zinc-400 hover:text-zinc-200 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-2 font-mono text-xs">
              {logs.length === 0 ? (
                <div className="text-zinc-500">
                  Modern Sandbox CLI ready: npm, npx, node, pip, python3, git, gradle, adb, mkisofs, iso-pull, workspace-gc, df (5 GB). Type &quot;help&quot;.
                </div>
              ) : (
                logs.map((entry) => (
                  <div key={entry.id} className="space-y-0.5">
                    <div className="flex items-center justify-between gap-2 text-teal-400">
                      <span className="break-all">$ {entry.command}</span>
                      <span className="text-[10px] text-zinc-500 tabular-nums shrink-0">
                        exit {entry.exitCode} · {entry.durationMs}ms
                      </span>
                    </div>
                    {entry.output && (
                      <pre
                        className={`whitespace-pre-wrap break-words leading-relaxed ${
                          entry.exitCode === 0 ? 'text-zinc-200' : 'text-red-300'
                        }`}
                      >
                        {entry.output}
                      </pre>
                    )}
                  </div>
                ))
              )}
              <div ref={terminalEndRef} />
            </div>

            <div className="px-3 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] lg:pb-2 border-t border-zinc-800 flex items-center gap-2 bg-zinc-900/80">
              <span className="font-mono text-xs text-teal-400">$</span>
              <input
                type="text"
                value={cmdInput}
                onChange={(e) => setCmdInput(e.target.value)}
                onKeyDown={handleTerminalKeyDown}
                placeholder="npm install, pip install <pkg>, npm run dev, iso-pull auto, workspace-gc..."
                aria-label="IDE terminal command input"
                className="flex-1 min-w-0 bg-transparent text-[16px] sm:text-xs font-mono text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => void handleTerminalSubmit()}
                disabled={!cmdInput.trim() || isRunningTerminal}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-teal-600 hover:bg-teal-500 disabled:opacity-40 text-white text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Play className="w-3 h-3" />
                <span>Run</span>
              </button>
            </div>
          </div>
        </section>

        {/* Right: Integrated Side Panel (Android + Auto ISO OR Live Dev Server) */}
        <aside
          className={`${
            showSideOnMobile
              ? 'flex flex-1 min-h-0'
              : sideOpen
                ? 'hidden lg:flex'
                : 'hidden'
          } w-full lg:w-[400px] xl:w-[430px] shrink-0 border-t lg:border-t-0 lg:border-l border-stone-200 dark:border-zinc-800 flex-col min-h-0`}
        >
          <div className="hidden lg:flex h-10 shrink-0 px-2.5 border-b border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 items-center justify-between gap-2">
            <div className="flex items-center gap-1 p-0.5 rounded-lg bg-stone-100 dark:bg-zinc-800">
              <button
                type="button"
                onClick={() => setSideMode('android')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  effectiveSideMode === 'android'
                    ? 'bg-white dark:bg-zinc-900 text-stone-900 dark:text-zinc-100 shadow-xs'
                    : 'text-stone-600 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-zinc-100'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" />
                <span>Android Side</span>
              </button>
              <button
                type="button"
                onClick={() => setSideMode('devserver')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  effectiveSideMode === 'devserver'
                    ? 'bg-white dark:bg-zinc-900 text-stone-900 dark:text-zinc-100 shadow-xs'
                    : 'text-stone-600 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-zinc-100'
                }`}
              >
                <Server className="w-3.5 h-3.5" />
                <span>Dev Server</span>
                {devServers.length > 0 && (
                  <span className="tabular-nums opacity-75">· {devServers.length}</span>
                )}
              </button>
            </div>

            {mountedIso && effectiveSideMode === 'android' && (
              <span className="text-[11px] font-mono text-teal-700 dark:text-teal-400 truncate">
                ISO Ready
              </span>
            )}
          </div>

          <div className="flex-1 min-h-0 overflow-hidden">
            {effectiveSideMode === 'android' ? (
              <AndroidSidePanel
                workspaceFiles={files}
                activeFileContent={activeContent}
                activeFilePath={activeFile}
                devServers={devServers}
                mountedIso={mountedIso}
                onMountIso={onMountIso}
                onRunCommand={(cmd) => handleRunTerminal(cmd)}
                onBuildProjectIso={onBuildIso}
                onReadFile={onReadFile}
                onRefreshWorkspace={() => void onRefreshWorkspace()}
              />
            ) : (
              <DevServerSidePanel
                servers={devServers}
                workspaceFiles={files}
                onStartServer={onStartDevServer}
                onStopServer={onStopDevServer}
                onRefreshServers={onRefreshServers}
              />
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
