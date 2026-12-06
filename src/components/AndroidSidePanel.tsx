import {
  Activity,
  AppWindow,
  BatteryCharging,
  ChevronLeft,
  Circle,
  Cpu,
  Disc,
  Download,
  ExternalLink,
  FolderArchive,
  HardDrive,
  Home,
  Play,
  Power,
  RefreshCw,
  Square,
  Terminal,
  Upload,
  Wifi,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  AndroidIsoCatalogItem,
  AndroidIsoMountInfo,
  AndroidPullProgress,
  DevServerInfo,
  WorkspaceFileEntry,
} from '../types/chat';
import { inspectIsoFileInBrowser } from '../utils/isoReader';

interface AndroidSidePanelProps {
  workspaceFiles: WorkspaceFileEntry[];
  activeFileContent?: string;
  activeFilePath?: string | null;
  devServers: DevServerInfo[];
  mountedIso: AndroidIsoMountInfo | null;
  onMountIso: (iso: AndroidIsoMountInfo | null) => void;
  onRunCommand: (command: string) => Promise<{ output: string; exitCode: number } | void>;
  onBuildProjectIso: () => Promise<WorkspaceFileEntry | null>;
  onReadFile: (path: string) => Promise<{ path: string; content: string; size: number }>;
  onRefreshWorkspace: () => void;
}

interface ParsedAndroidScreen {
  appName: string;
  packageName: string;
  hasAndroidProject: boolean;
  texts: string[];
  buttons: string[];
  cards: Array<{ title: string; subtitle: string }>;
  webPreviewPath?: string;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function AndroidSidePanel({
  workspaceFiles,
  activeFileContent,
  activeFilePath,
  devServers,
  mountedIso,
  onMountIso,
  onRunCommand,
  onBuildProjectIso,
  onReadFile,
  onRefreshWorkspace,
}: AndroidSidePanelProps) {
  const [catalog, setCatalog] = useState<AndroidIsoCatalogItem[]>([]);
  const [pullProgress, setPullProgress] = useState<AndroidPullProgress>({
    catalogId: null,
    fileName: null,
    status: 'idle',
    downloadedBytes: 0,
    totalBytes: 0,
  });
  const [isoMenuOpen, setIsoMenuOpen] = useState(false);
  const [poweredOn, setPoweredOn] = useState(true);
  const [screenMode, setScreenMode] = useState<'app' | 'home' | 'logcat'>('app');
  const [buildingApk, setBuildingApk] = useState(false);
  const [buildingIso, setBuildingIso] = useState(false);
  const [androidLogs, setAndroidLogs] = useState<string[]>([
    'Android Runtime initialized (x86_64 · API 35 Bridge)',
    'Waiting for project build or ISO mount...',
  ]);
  const [manifestText, setManifestText] = useState('');
  const [mainKtText, setMainKtText] = useState('');
  const [layoutXmlText, setLayoutXmlText] = useState('');
  const [clickCounter, setClickCounter] = useState(0);
  const [lastInteraction, setLastInteraction] = useState<string | null>(null);
  const [userCancelledAutoIso, setUserCancelledAutoIso] = useState(false);
  const isoInputRef = useRef<HTMLInputElement | null>(null);
  const autoPullStartedRef = useRef(false);

  useEffect(() => {
    fetch('/api/android/catalog')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { catalog?: AndroidIsoCatalogItem[]; pullProgress?: AndroidPullProgress } | null) => {
        if (data?.catalog) setCatalog(data.catalog);
        if (data?.pullProgress) setPullProgress(data.pullProgress);
      })
      .catch(() => {
        // ignore
      });
  }, []);

  // Auto-mount existing workspace ISO or automatically start downloading default Android ISO
  useEffect(() => {
    if (mountedIso || catalog.length === 0) return;

    const existingIso = workspaceFiles.find((f) => f.isIso || f.path.toLowerCase().endsWith('.iso'));
    if (existingIso) {
      const matched = catalog.find((c) => existingIso.path.endsWith(c.fileName));
      onMountIso({
        id: matched?.id || `ws_${existingIso.path}`,
        fileName: existingIso.path.split('/').pop() || existingIso.path,
        volumeId: matched ? matched.id.toUpperCase() : 'ANDROID_X86',
        systemId: 'ANDROID-X86-ISO',
        sizeBytes: existingIso.size,
        source: 'workspace-iso',
        bootable: true,
        androidVersion: matched?.version || 'Android 9.0 Pie (x86_64)',
        arch: matched?.arch || 'x86_64',
        mountedAt: Date.now(),
        workspacePath: existingIso.path,
      });
      setAndroidLogs((prev) => [
        ...prev.slice(-30),
        `Auto-mounted workspace ISO: ${existingIso.path}`,
      ]);
      return;
    }

    if (
      !autoPullStartedRef.current &&
      !userCancelledAutoIso &&
      pullProgress.status === 'idle'
    ) {
      autoPullStartedRef.current = true;
      fetch('/api/android/pull', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ catalogId: 'auto' }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((data: { pullProgress?: AndroidPullProgress } | null) => {
          if (data?.pullProgress) setPullProgress(data.pullProgress);
          setAndroidLogs((prev) => [
            ...prev.slice(-30),
            'Auto-downloading Android-x86 9.0-r2 ISO into /workspace/iso/...',
          ]);
        })
        .catch(() => {
          autoPullStartedRef.current = false;
        });
    }
  }, [mountedIso, catalog, workspaceFiles, pullProgress.status, userCancelledAutoIso, onMountIso]);

  // Poll active workspace ISO pull progress
  useEffect(() => {
    if (pullProgress.status !== 'downloading') return;
    const timer = setInterval(async () => {
      try {
        const res = await fetch('/api/android/pull/status');
        if (!res.ok) return;
        const data = (await res.json()) as { pullProgress: AndroidPullProgress };
        setPullProgress(data.pullProgress);
        if (data.pullProgress.status === 'completed') {
          onRefreshWorkspace();
          const item = catalog.find((c) => c.id === data.pullProgress.catalogId) || catalog[0];
          if (item && data.pullProgress.savedPath) {
            onMountIso({
              id: `ws_${Date.now()}`,
              fileName: item.fileName,
              volumeId: item.name.toUpperCase().slice(0, 24),
              systemId: 'ANDROID_X86_ISO',
              sizeBytes: data.pullProgress.downloadedBytes || item.sizeBytes,
              source: 'workspace-iso',
              bootable: true,
              androidVersion: item.version,
              arch: item.arch,
              mountedAt: Date.now(),
              workspacePath: data.pullProgress.savedPath,
            });
            setAndroidLogs((prev) => [
              ...prev.slice(-30),
              `Auto-mounted Android ISO: ${data.pullProgress.savedPath}`,
            ]);
          }
        }
      } catch {
        // ignore
      }
    }, 900);
    return () => clearInterval(timer);
  }, [pullProgress.status, catalog, onMountIso, onRefreshWorkspace]);

  // Auto-load Android project files for live Android side rendering
  useEffect(() => {
    let active = true;
    const manifestEntry = workspaceFiles.find((f) => f.path.endsWith('AndroidManifest.xml'));
    const ktEntry = workspaceFiles.find(
      (f) => f.path.endsWith('MainActivity.kt') || f.path.endsWith('.kt') || f.path.endsWith('MainActivity.java')
    );
    const xmlEntry = workspaceFiles.find(
      (f) => f.path.endsWith('activity_main.xml') || (f.path.includes('/layout/') && f.path.endsWith('.xml'))
    );

    if (manifestEntry) {
      onReadFile(manifestEntry.path)
        .then((r) => active && setManifestText(r.content))
        .catch(() => {});
    } else {
      setManifestText('');
    }

    if (ktEntry) {
      onReadFile(ktEntry.path)
        .then((r) => active && setMainKtText(r.content))
        .catch(() => {});
    } else {
      setMainKtText('');
    }

    if (xmlEntry) {
      onReadFile(xmlEntry.path)
        .then((r) => active && setLayoutXmlText(r.content))
        .catch(() => {});
    } else {
      setLayoutXmlText('');
    }

    return () => {
      active = false;
    };
  }, [workspaceFiles, onReadFile]);

  const parsedApp = useMemo<ParsedAndroidScreen>(() => {
    const activeKt = activeFilePath?.endsWith('.kt') || activeFilePath?.endsWith('.java') ? activeFileContent || '' : '';
    const sourceKt = activeKt || mainKtText;
    const sourceXml = activeFilePath?.endsWith('.xml') ? activeFileContent || '' : layoutXmlText;
    const hasManifest = workspaceFiles.some((f) => f.path.endsWith('AndroidManifest.xml'));
    const hasGradle = workspaceFiles.some(
      (f) => f.path.endsWith('build.gradle') || f.path.endsWith('build.gradle.kts')
    );
    const hasWebPreview = workspaceFiles.find(
      (f) => f.path === 'web-preview/index.html' || f.path === 'android-preview.html'
    );

    const labelMatch = manifestText.match(/android:label=["']([^"']+)["']/);
    const pkgMatch =
      manifestText.match(/package=["']([^"']+)["']/) ||
      sourceKt.match(/package\s+([a-zA-Z0-9_.]+)/);

    const appName = labelMatch?.[1] || (hasGradle ? 'Goffa Android App' : 'Android App');
    const packageName = pkgMatch?.[1] || 'com.goffa.app';

    const texts: string[] = [];
    const buttons: string[] = [];
    const cards: Array<{ title: string; subtitle: string }> = [];

    // Parse Compose / Kotlin strings and XML widgets
    const combined = `${sourceKt}\n${sourceXml}`;
    const cardRegex = /\/\/\s*Card:\s*"([^"]+)"(?:\s*·\s*"([^"]+)")?/g;
    let m: RegExpExecArray | null;
    while ((m = cardRegex.exec(combined)) !== null) {
      cards.push({ title: m[1], subtitle: m[2] || '' });
    }

    const btnCommentRegex = /\/\/\s*Button:\s*"([^"]+)"/g;
    while ((m = btnCommentRegex.exec(combined)) !== null) {
      buttons.push(m[1]);
    }

    const composeTextRegex = /\bText\(\s*(?:text\s*=\s*)?["']([^"']+)["']/g;
    while ((m = composeTextRegex.exec(combined)) !== null) {
      if (!texts.includes(m[1])) texts.push(m[1]);
    }

    const xmlTextRegex = /android:text=["']([^"']+)["']/g;
    while ((m = xmlTextRegex.exec(sourceXml)) !== null) {
      if (!texts.includes(m[1]) && !buttons.includes(m[1])) {
        if (sourceXml.slice(Math.max(0, m.index - 180), m.index).includes('<Button')) {
          buttons.push(m[1]);
        } else {
          texts.push(m[1]);
        }
      }
    }

    const hasAndroidProject = Boolean(hasManifest || hasGradle || sourceKt || sourceXml);

    return {
      appName,
      packageName,
      hasAndroidProject,
      texts: texts.slice(0, 8),
      buttons: buttons.slice(0, 5),
      cards: cards.slice(0, 4),
      webPreviewPath: hasWebPreview?.path,
    };
  }, [activeFileContent, activeFilePath, layoutXmlText, mainKtText, manifestText, workspaceFiles]);

  const workspaceIsos = useMemo(
    () => workspaceFiles.filter((f) => f.isIso || f.path.toLowerCase().endsWith('.iso')),
    [workspaceFiles]
  );

  const runningDevServer = useMemo(
    () => devServers.find((s) => s.status === 'running' || s.status === 'starting'),
    [devServers]
  );

  const handleLocalIsoUpload = async (file: File) => {
    try {
      const info = await inspectIsoFileInBrowser(file);
      onMountIso(info);
      setPoweredOn(true);
      setIsoMenuOpen(false);
      setAndroidLogs((prev) => [
        ...prev.slice(-30),
        `Mounted browser ISO: ${info.fileName} (${info.volumeId}, ${formatSize(info.sizeBytes)})`,
        `Booted ${info.androidVersion} [${info.arch}]`,
      ]);
    } catch (err) {
      setAndroidLogs((prev) => [
        ...prev.slice(-30),
        `ISO read error: ${err instanceof Error ? err.message : 'Invalid ISO file'}`,
      ]);
    }
  };

  const handleStartPullToWorkspace = async (item: AndroidIsoCatalogItem) => {
    try {
      const res = await fetch('/api/android/pull', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ catalogId: item.id }),
      });
      const data = (await res.json()) as { pullProgress?: AndroidPullProgress; error?: string };
      if (data.pullProgress) setPullProgress(data.pullProgress);
      if (data.error) {
        setAndroidLogs((prev) => [...prev.slice(-30), `ISO pull error: ${data.error}`]);
      }
    } catch {
      // ignore
    }
  };

  const handleCancelPull = async () => {
    setUserCancelledAutoIso(true);
    const res = await fetch('/api/android/pull/cancel', { method: 'POST' });
    if (res.ok) {
      const data = (await res.json()) as { pullProgress: AndroidPullProgress };
      setPullProgress(data.pullProgress);
    }
  };

  const handleGradleBuildAndInstall = async () => {
    setBuildingApk(true);
    setAndroidLogs((prev) => [...prev.slice(-30), '$ gradle assembleDebug && adb install']);
    try {
      const res = await onRunCommand(
        'gradle assembleDebug && adb install app/build/outputs/apk/debug/app-debug-unsigned.zip'
      );
      if (res && typeof res === 'object' && 'output' in res) {
        setAndroidLogs((prev) => [
          ...prev.slice(-30),
          ...res.output.split('\n').slice(0, 6),
        ]);
      }
      setPoweredOn(true);
      setScreenMode('app');
    } finally {
      setBuildingApk(false);
    }
  };

  const handleBuildWorkspaceIso = async () => {
    setBuildingIso(true);
    try {
      const entry = await onBuildProjectIso();
      if (entry) {
        onMountIso({
          id: `ws_${Date.now()}`,
          fileName: entry.path.split('/').pop() || 'goffa-android.iso',
          volumeId: 'GOFFA_ANDROID',
          systemId: 'GOFFA_ANDROID_IDE',
          sizeBytes: entry.size,
          source: 'workspace-iso',
          bootable: true,
          androidVersion: 'Goffa Android App ISO (API 35)',
          arch: 'x86_64',
          mountedAt: Date.now(),
          workspacePath: entry.path,
        });
        setIsoMenuOpen(false);
        setAndroidLogs((prev) => [
          ...prev.slice(-30),
          `Built & mounted ISO-9660 image: ${entry.path} (${formatSize(entry.size)})`,
        ]);
      }
    } finally {
      setBuildingIso(false);
    }
  };

  return (
    <div className="h-full flex flex-col bg-stone-50 dark:bg-zinc-950">
      {/* ISO Bar */}
      <div className="px-3.5 py-2.5 border-b border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Disc className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-semibold text-stone-900 dark:text-zinc-100 truncate">
                {mountedIso ? mountedIso.fileName : 'Android Side Runtime'}
              </div>
              <div className="text-[11px] text-stone-500 dark:text-zinc-400 truncate tabular-nums">
                {mountedIso
                  ? `${mountedIso.androidVersion} · ${formatSize(mountedIso.sizeBytes)}`
                  : 'Download or mount an Android ISO'}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setIsoMenuOpen((o) => !o)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-stone-200 dark:border-zinc-700 bg-stone-50 dark:bg-zinc-800 hover:bg-stone-100 dark:hover:bg-zinc-700 text-xs font-medium text-stone-800 dark:text-zinc-200 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{isoMenuOpen ? 'Close ISO' : 'Android ISO'}</span>
          </button>
        </div>

        {/* Always-visible auto-download status strip when downloading */}
        {!isoMenuOpen && pullProgress.status === 'downloading' && (
          <div className="p-2 rounded-lg border border-teal-700/30 bg-teal-50/70 dark:bg-teal-950/30 space-y-1 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-stone-800 dark:text-zinc-200 truncate">
                Auto-downloading {pullProgress.fileName}
              </span>
              <button
                type="button"
                onClick={() => void handleCancelPull()}
                className="text-red-600 dark:text-red-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                Cancel
              </button>
            </div>
            <div className="h-1.5 w-full rounded-full bg-stone-200 dark:bg-zinc-800 overflow-hidden">
              <div
                className="h-full bg-teal-600 transition-all"
                style={{
                  width: `${
                    pullProgress.totalBytes > 0
                      ? Math.min(100, Math.round((pullProgress.downloadedBytes / pullProgress.totalBytes) * 100))
                      : 10
                  }%`,
                }}
              />
            </div>
            <div className="text-[11px] text-stone-500 dark:text-zinc-400 tabular-nums">
              {formatSize(pullProgress.downloadedBytes)} / {formatSize(pullProgress.totalBytes)}
            </div>
          </div>
        )}

        {/* ISO Manager Drawer */}
        {isoMenuOpen && (
          <div className="pt-2 border-t border-stone-200 dark:border-zinc-800 space-y-2.5 text-xs">
            <div className="flex flex-wrap gap-1.5">
              <input
                ref={isoInputRef}
                type="file"
                accept=".iso,.img,.apk"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleLocalIsoUpload(f);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => isoInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-stone-900 hover:bg-stone-800 text-white dark:bg-zinc-100 dark:text-zinc-900 font-medium whitespace-nowrap cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Mount Local .iso</span>
              </button>
              <button
                type="button"
                onClick={() => void handleBuildWorkspaceIso()}
                disabled={buildingIso || workspaceFiles.length === 0}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-teal-700 hover:bg-teal-800 disabled:opacity-40 text-white dark:bg-teal-600 dark:hover:bg-teal-500 font-medium whitespace-nowrap cursor-pointer"
              >
                <FolderArchive className="w-3.5 h-3.5" />
                <span>{buildingIso ? 'Building ISO...' : 'Build App .iso'}</span>
              </button>
              {mountedIso?.workspacePath && (
                <a
                  href={`/api/workspace/download?path=${encodeURIComponent(mountedIso.workspacePath)}`}
                  download={mountedIso.fileName}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-teal-700/40 text-teal-700 dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/30 font-medium whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download .iso</span>
                </a>
              )}
            </div>

            {pullProgress.status === 'downloading' && (
              <div className="p-2 rounded-lg border border-teal-700/30 bg-teal-50/60 dark:bg-teal-950/30 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-stone-800 dark:text-zinc-200 truncate">
                    Downloading {pullProgress.fileName}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCancelPull()}
                    className="text-red-600 dark:text-red-400 hover:underline whitespace-nowrap cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
                <div className="h-1.5 w-full rounded-full bg-stone-200 dark:bg-zinc-800 overflow-hidden">
                  <div
                    className="h-full bg-teal-600 transition-all"
                    style={{
                      width: `${
                        pullProgress.totalBytes > 0
                          ? Math.min(100, Math.round((pullProgress.downloadedBytes / pullProgress.totalBytes) * 100))
                          : 15
                      }%`,
                    }}
                  />
                </div>
                <div className="text-[11px] text-stone-500 dark:text-zinc-400 tabular-nums">
                  {formatSize(pullProgress.downloadedBytes)} / {formatSize(pullProgress.totalBytes)}
                </div>
              </div>
            )}

            {pullProgress.status === 'error' && pullProgress.error && (
              <div className="p-2 rounded-md border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-[11px] text-amber-900 dark:text-amber-200">
                {pullProgress.error}
              </div>
            )}

            {workspaceIsos.length > 0 && (
              <div className="space-y-1">
                <div className="text-[11px] font-medium text-stone-500 dark:text-zinc-400">
                  Workspace ISO Images
                </div>
                {workspaceIsos.map((iso) => (
                  <div
                    key={iso.path}
                    className="flex items-center justify-between gap-2 px-2 py-1.5 rounded border border-stone-200 dark:border-zinc-800 bg-stone-50 dark:bg-zinc-950"
                  >
                    <span className="font-mono truncate text-stone-800 dark:text-zinc-200">
                      {iso.path} · {formatSize(iso.size)}
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          onMountIso({
                            id: `ws_${iso.path}`,
                            fileName: iso.path.split('/').pop() || iso.path,
                            volumeId: 'WORKSPACE_ISO',
                            systemId: 'ISO-9660',
                            sizeBytes: iso.size,
                            source: 'workspace-iso',
                            bootable: true,
                            androidVersion: 'Android-x86 / App ISO',
                            arch: 'x86_64',
                            mountedAt: Date.now(),
                            workspacePath: iso.path,
                          });
                          setIsoMenuOpen(false);
                        }}
                        className="text-teal-700 dark:text-teal-400 hover:underline font-medium cursor-pointer"
                      >
                        Mount
                      </button>
                      <a
                        href={`/api/workspace/download?path=${encodeURIComponent(iso.path)}`}
                        download
                        className="text-stone-600 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-zinc-100"
                      >
                        Download
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-1.5 max-h-48 overflow-y-auto pr-0.5">
              <div className="text-[11px] font-medium text-stone-500 dark:text-zinc-400">
                Official Android ISO Catalog (Browser & 5 GB Self-Freeing Workspace)
              </div>
              {catalog.map((item) => (
                <div
                  key={item.id}
                  className="p-2 rounded-lg border border-stone-200 dark:border-zinc-800 bg-stone-50/70 dark:bg-zinc-950/60 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-stone-900 dark:text-zinc-100 truncate">
                      {item.name}
                    </span>
                    <span className="text-[11px] text-stone-500 dark:text-zinc-400 tabular-nums shrink-0">
                      {item.sizeLabel}
                    </span>
                  </div>
                  <p className="text-[11px] text-stone-500 dark:text-zinc-400 leading-snug">
                    {item.description}
                  </p>
                  <div className="flex items-center gap-2 pt-0.5">
                    <a
                      href={item.downloadUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      download={item.fileName}
                      onClick={() => {
                        onMountIso({
                          id: item.id,
                          fileName: item.fileName,
                          volumeId: item.id.toUpperCase(),
                          systemId: 'ANDROID-X86',
                          sizeBytes: item.sizeBytes,
                          source: 'official-catalog',
                          bootable: true,
                          androidVersion: item.version,
                          arch: item.arch,
                          mountedAt: Date.now(),
                          downloadUrl: item.downloadUrl,
                        });
                        setAndroidLogs((prev) => [
                          ...prev.slice(-30),
                          `Browser download started for ${item.fileName}`,
                        ]);
                      }}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded bg-teal-700 hover:bg-teal-800 text-white dark:bg-teal-600 dark:hover:bg-teal-500 text-[11px] font-medium whitespace-nowrap"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>Download in Browser</span>
                    </a>
                    <button
                      type="button"
                      onClick={() => void handleStartPullToWorkspace(item)}
                      disabled={pullProgress.status === 'downloading'}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded border border-stone-300 dark:border-zinc-700 text-stone-700 dark:text-zinc-300 hover:bg-stone-100 dark:hover:bg-zinc-800 disabled:opacity-40 text-[11px] font-medium whitespace-nowrap cursor-pointer"
                    >
                      <HardDrive className="w-3 h-3" />
                      <span>Save to Workspace</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Android Action Strip */}
      <div className="px-3.5 py-2 border-b border-stone-200 dark:border-zinc-800 flex items-center justify-between gap-2 bg-stone-100/70 dark:bg-zinc-900/60">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void handleGradleBuildAndInstall()}
            disabled={buildingApk}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white dark:bg-teal-600 dark:hover:bg-teal-500 text-xs font-medium whitespace-nowrap cursor-pointer"
          >
            <Play className="w-3 h-3" />
            <span>{buildingApk ? 'Building...' : 'Build & Install'}</span>
          </button>
          <button
            type="button"
            onClick={() => setScreenMode((m) => (m === 'logcat' ? 'app' : 'logcat'))}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-xs font-medium whitespace-nowrap cursor-pointer ${
              screenMode === 'logcat'
                ? 'border-teal-700 bg-teal-50 text-teal-800 dark:border-teal-500 dark:bg-teal-950/40 dark:text-teal-300'
                : 'border-stone-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-stone-700 dark:text-zinc-300'
            }`}
          >
            <Terminal className="w-3 h-3" />
            <span>Logcat</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => setPoweredOn((p) => !p)}
          aria-label={poweredOn ? 'Power off Android device' : 'Power on Android device'}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-stone-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs text-stone-700 dark:text-zinc-300 hover:bg-stone-50 dark:hover:bg-zinc-800 whitespace-nowrap cursor-pointer"
        >
          <Power className="w-3 h-3" />
          <span>{poweredOn ? 'On' : 'Boot'}</span>
        </button>
      </div>

      {/* Android Device Frame */}
      <div className="flex-1 overflow-y-auto p-3 flex items-center justify-center">
        <div className="w-full max-w-[268px] sm:max-w-[304px] rounded-[26px] border-[5px] sm:border-[6px] border-zinc-800 dark:border-zinc-700 bg-zinc-950 shadow-xl overflow-hidden flex flex-col aspect-[9/16] sm:aspect-[9/17]">
          {/* Android Status Bar */}
          <div className="h-7 px-4 bg-zinc-950 text-zinc-200 flex items-center justify-between text-[10px] font-mono tabular-nums shrink-0">
            <span>{mountedIso ? mountedIso.arch : 'x86_64'}</span>
            <div className="w-14 h-3 rounded-full bg-zinc-900 border border-zinc-800" />
            <div className="flex items-center gap-1.5">
              <Wifi className="w-3 h-3" />
              <BatteryCharging className="w-3.5 h-3.5 text-teal-400" />
            </div>
          </div>

          {/* Screen Viewport */}
          <div className="flex-1 min-h-0 bg-white dark:bg-zinc-900 text-stone-900 dark:text-zinc-100 flex flex-col overflow-hidden">
            {!poweredOn ? (
              <div className="flex-1 bg-zinc-950 text-zinc-400 flex flex-col items-center justify-center p-6 text-center gap-3">
                <Cpu className="w-8 h-8 text-zinc-600" />
                <div className="text-xs font-medium text-zinc-300">Android Device Powered Off</div>
                <button
                  type="button"
                  onClick={() => setPoweredOn(true)}
                  className="px-3 py-1.5 rounded-md bg-teal-600 text-white text-xs font-medium cursor-pointer"
                >
                  Boot {mountedIso ? mountedIso.fileName : 'Android Runtime'}
                </button>
              </div>
            ) : screenMode === 'logcat' ? (
              <div className="flex-1 bg-zinc-950 text-zinc-200 p-3 font-mono text-[11px] overflow-y-auto space-y-1.5">
                <div className="flex items-center justify-between pb-1.5 border-b border-zinc-800 text-teal-400">
                  <span>adb logcat</span>
                  <button
                    type="button"
                    onClick={() => setAndroidLogs(['Logcat buffer cleared.'])}
                    className="text-zinc-400 hover:text-zinc-200 cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
                {androidLogs.map((line, i) => (
                  <div key={i} className="leading-snug break-words text-zinc-300">
                    {line}
                  </div>
                ))}
              </div>
            ) : screenMode === 'home' ? (
              <div className="flex-1 bg-gradient-to-b from-slate-900 via-slate-800 to-teal-950 text-white p-4 flex flex-col justify-between">
                <div>
                  <div className="text-xs text-slate-300 tabular-nums">
                    {mountedIso ? mountedIso.androidVersion : 'Android 14 · Goffa Runtime'}
                  </div>
                  <div className="text-lg font-display font-semibold mt-0.5">
                    {mountedIso ? mountedIso.volumeId : 'Goffa Virtual Device'}
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3 my-auto">
                  <button
                    type="button"
                    onClick={() => setScreenMode('app')}
                    className="flex flex-col items-center gap-1.5 p-2 rounded-xl hover:bg-white/10 cursor-pointer"
                  >
                    <div className="w-11 h-11 rounded-2xl bg-teal-600 flex items-center justify-center">
                      <AppWindow className="w-5 h-5 text-white" />
                    </div>
                    <span className="text-[11px] truncate max-w-full">
                      {parsedApp.appName}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setScreenMode('logcat')}
                    className="flex flex-col items-center gap-1.5 p-2 rounded-xl hover:bg-white/10 cursor-pointer"
                  >
                    <div className="w-11 h-11 rounded-2xl bg-zinc-700 flex items-center justify-center">
                      <Terminal className="w-5 h-5 text-white" />
                    </div>
                    <span className="text-[11px]">Logcat</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsoMenuOpen(true)}
                    className="flex flex-col items-center gap-1.5 p-2 rounded-xl hover:bg-white/10 cursor-pointer"
                  >
                    <div className="w-11 h-11 rounded-2xl bg-amber-600 flex items-center justify-center">
                      <Disc className="w-5 h-5 text-white" />
                    </div>
                    <span className="text-[11px]">ISO Disk</span>
                  </button>
                </div>

                <div className="text-[11px] text-slate-300/80 text-center">
                  Tap an app icon to launch inside the side runtime
                </div>
              </div>
            ) : parsedApp.webPreviewPath && runningDevServer ? (
              <iframe
                title="Android WebView Live Preview"
                src={runningDevServer.previewPath}
                className="w-full h-full border-0 bg-white"
              />
            ) : parsedApp.hasAndroidProject ? (
              <div className="flex-1 flex flex-col overflow-hidden bg-stone-50 dark:bg-zinc-900">
                {/* Material 3 App Top Bar */}
                <div className="px-3.5 py-2.5 bg-teal-700 dark:bg-teal-800 text-white flex items-center justify-between gap-2 shrink-0">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold truncate">{parsedApp.appName}</div>
                    <div className="text-[10px] opacity-80 font-mono truncate">
                      {parsedApp.packageName}
                    </div>
                  </div>
                  <Activity className="w-4 h-4 opacity-80 shrink-0" />
                </div>

                <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
                  {mountedIso && (
                    <div className="px-2.5 py-1.5 rounded-lg bg-stone-200/70 dark:bg-zinc-800 text-[11px] text-stone-700 dark:text-zinc-300">
                      ISO Mounted: <span className="font-mono">{mountedIso.fileName}</span>
                    </div>
                  )}

                  {parsedApp.cards.map((card, i) => (
                    <div
                      key={i}
                      className="p-2.5 rounded-xl bg-white dark:bg-zinc-950 border border-stone-200 dark:border-zinc-800"
                    >
                      <div className="text-xs font-semibold text-stone-900 dark:text-zinc-100">
                        {card.title}
                      </div>
                      {card.subtitle && (
                        <div className="text-[11px] text-stone-500 dark:text-zinc-400 mt-0.5">
                          {card.subtitle}
                        </div>
                      )}
                    </div>
                  ))}

                  {parsedApp.texts.map((txt, i) => (
                    <div
                      key={i}
                      className="text-xs text-stone-800 dark:text-zinc-200 px-1 leading-relaxed"
                    >
                      {txt}
                    </div>
                  ))}

                  {parsedApp.cards.length === 0 && parsedApp.texts.length === 0 && (
                    <div className="p-3 rounded-xl bg-white dark:bg-zinc-950 border border-stone-200 dark:border-zinc-800 text-xs text-stone-600 dark:text-zinc-400">
                      Android project active. Edit <span className="font-mono">MainActivity.kt</span> or{' '}
                      <span className="font-mono">activity_main.xml</span> to update components live.
                    </div>
                  )}

                  <div className="space-y-1.5 pt-1">
                    {(parsedApp.buttons.length > 0 ? parsedApp.buttons : ['Run Action']).map(
                      (btnLabel, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => {
                            const next = clickCounter + 1;
                            setClickCounter(next);
                            setLastInteraction(`Tapped "${btnLabel}" (#${next})`);
                            setAndroidLogs((prev) => [
                              ...prev.slice(-30),
                              `UI Event: onClick("${btnLabel}") in ${parsedApp.packageName}`,
                            ]);
                          }}
                          className="w-full py-2 px-3 rounded-lg bg-teal-700 hover:bg-teal-800 text-white dark:bg-teal-600 text-xs font-medium transition-colors cursor-pointer"
                        >
                          {btnLabel}
                        </button>
                      )
                    )}
                  </div>

                  {lastInteraction && (
                    <div className="text-[11px] font-mono text-teal-700 dark:text-teal-400 px-1 pt-1 tabular-nums">
                      {lastInteraction}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex-1 p-4 flex flex-col items-center justify-center text-center gap-3 bg-stone-50 dark:bg-zinc-900">
                <AppWindow className="w-8 h-8 text-teal-700 dark:text-teal-400" />
                <div>
                  <div className="text-xs font-semibold text-stone-900 dark:text-zinc-100">
                    Android Side Emulator Ready
                  </div>
                  <p className="text-[11px] text-stone-500 dark:text-zinc-400 mt-1 leading-relaxed">
                    Load the Android Kotlin template in the File Explorer or ask Goffa 1.0 to build an Android app.
                  </p>
                </div>
                {mountedIso && (
                  <div className="text-[11px] font-mono text-teal-700 dark:text-teal-400">
                    ISO: {mountedIso.fileName}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Android Navigation Bar */}
          <div className="h-9 px-8 bg-zinc-950 text-zinc-400 flex items-center justify-between shrink-0">
            <button
              type="button"
              onClick={() => setScreenMode('home')}
              aria-label="Android Back"
              className="p-1 hover:text-white cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setScreenMode('home')}
              aria-label="Android Home"
              className="p-1 hover:text-white cursor-pointer"
            >
              <Circle className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setScreenMode((m) => (m === 'app' ? 'logcat' : 'app'))}
              aria-label="Android App Switcher"
              className="p-1 hover:text-white cursor-pointer"
            >
              <Square className="w-3 h-3" />
            </button>
          </div>
        </div>
      </div>

      {/* Bottom Quick Device Info */}
      <div className="px-3.5 py-2 border-t border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 flex items-center justify-between text-[11px] text-stone-500 dark:text-zinc-400 tabular-nums">
        <span className="truncate">
          {mountedIso ? `${mountedIso.volumeId} · ${mountedIso.bootable ? 'Bootable' : 'Mounted'}` : 'ADB: goffa-android-x86-5554'}
        </span>
        <button
          type="button"
          onClick={() => setScreenMode('home')}
          className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Home className="w-3 h-3" />
          <span>Home</span>
        </button>
      </div>
    </div>
  );
}
