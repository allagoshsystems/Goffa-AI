import {
  ArrowUp,
  Brain,
  BrainCircuit,
  Download,
  ExternalLink,
  FolderPlus,
  Globe,
  ImagePlus,
  Mic,
  MicOff,
  RefreshCw,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import type {
  ChatMessage,
  ChatPhaseStatus,
  GeneratedImageItem,
  MemoryFact,
  SearchSource,
  VoiceLanguagePreference,
} from '../types/chat';
import { BrandMark } from './BrandMark';

interface BrowserSpeechRecognitionAlternative {
  transcript: string;
}

interface BrowserSpeechRecognitionResult {
  isFinal: boolean;
  0: BrowserSpeechRecognitionAlternative;
}

interface BrowserSpeechRecognitionEvent {
  resultIndex: number;
  results: ArrayLike<BrowserSpeechRecognitionResult>;
}

interface BrowserSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onresult: ((ev: BrowserSpeechRecognitionEvent) => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

interface VoiceModeOverlayProps {
  isOpen: boolean;
  isStreaming: boolean;
  latestUserMessage?: ChatMessage;
  latestAssistantMessage?: ChatMessage;
  liveCueText: string | null;
  livePhase: ChatPhaseStatus;
  livePhaseLabel: string;
  memories: MemoryFact[];
  voiceLang: VoiceLanguagePreference;
  onChangeVoiceLang: (lang: VoiceLanguagePreference) => void;
  onClose: () => void;
  onSendVoiceTurn: (
    text: string,
    opts?: { generateImage?: boolean; webSearch?: boolean }
  ) => Promise<void>;
  onStopStreaming: () => void;
  onRefreshSession: () => Promise<void>;
  onOpenMemoryModal: () => void;
  onSaveImageToWorkspace: (img: GeneratedImageItem) => Promise<void>;
}

function getSpeechRecognitionCtor(): (new () => BrowserSpeechRecognition) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => BrowserSpeechRecognition;
    webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

function stripForSpeechClient(raw: string): string {
  return raw
    .replace(/\[THINKING\][\s\S]*?\[\/THINKING\]/gi, ' ')
    .replace(/\[GOFFA_MEMORY:[^\]]+\]/gi, ' ')
    .replace(/```[^\n]*\n[\s\S]*?```/g, ' (code updated on screen) ')
    .replace(/\[\d+\]/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/[^\s)]+/gi, '')
    .replace(/[`*_~>#|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function detectClientLang(
  text: string,
  pref: VoiceLanguagePreference
): 'ur-PK' | 'hi-IN' | 'en-US' {
  if (/[\u0900-\u097F]/.test(text)) return 'hi-IN';
  if (/[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/.test(text)) return 'ur-PK';
  if (pref === 'ur-PK' || pref === 'hi-IN' || pref === 'en-US') return pref;
  return 'en-US';
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const b64 = result.split(',')[1] || '';
      resolve(b64);
    };
    reader.onerror = () => reject(new Error('Failed to read audio'));
    reader.readAsDataURL(blob);
  });
}

export function VoiceModeOverlay({
  isOpen,
  isStreaming,
  latestUserMessage,
  latestAssistantMessage,
  liveCueText,
  livePhase,
  livePhaseLabel,
  memories,
  voiceLang,
  onChangeVoiceLang,
  onClose,
  onSendVoiceTurn,
  onStopStreaming,
  onRefreshSession,
  onOpenMemoryModal,
  onSaveImageToWorkspace,
}: VoiceModeOverlayProps) {
  const [micActive, setMicActive] = useState(false);
  const [recordingClip, setRecordingClip] = useState(false);
  const [transcribingClip, setTranscribingClip] = useState(false);
  const [micNotice, setMicNotice] = useState<string | null>(null);
  const [handsFree, setHandsFree] = useState(true);
  const [audioEnabled, setAudioEnabled] = useState(true);
  const [playbackSpeed, setPlaybackSpeed] = useState<1 | 1.15>(1);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [typedDraft, setTypedDraft] = useState('');
  const [forceImageMode, setForceImageMode] = useState(false);
  const [forceSearchMode, setForceSearchMode] = useState(false);
  const [refreshingSession, setRefreshingSession] = useState(false);
  const [sessionToast, setSessionToast] = useState<string | null>(null);
  const [brokenFavicons, setBrokenFavicons] = useState<Record<string, boolean>>({});
  const [savedImgMap, setSavedImgMap] = useState<Record<string, boolean>>({});

  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const audioQueueRef = useRef<Array<{ text: string; blobPromise: Promise<Blob> | null }>>([]);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const activeAudioUrlRef = useRef<string | null>(null);
  const audioUnlockedRef = useRef(false);
  const isPlayingQueueRef = useRef(false);
  const spokenMsgIdRef = useRef<string | null>(null);
  const spokenLengthRef = useRef(0);
  const spokenCueRef = useRef<string | null>(null);
  const ttsEndpointAvailableRef = useRef(
    typeof window !== 'undefined' && window.location.hostname.endsWith('.github.io') ? false : true
  );

  const isStreamingRef = useRef(isStreaming);
  const handsFreeRef = useRef(handsFree);
  const audioEnabledRef = useRef(audioEnabled);
  const speedRef = useRef(playbackSpeed);
  const voiceLangRef = useRef(voiceLang);
  const isOpenRef = useRef(isOpen);

  isStreamingRef.current = isStreaming;
  handsFreeRef.current = handsFree;
  audioEnabledRef.current = audioEnabled;
  speedRef.current = playbackSpeed;
  voiceLangRef.current = voiceLang;
  isOpenRef.current = isOpen;

  // Unlock iOS Safari / Android Chrome audio playback cleanly inside user gesture
  const unlockMobileAudio = useCallback(() => {
    if (audioUnlockedRef.current || typeof window === 'undefined') return;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        if (ctx.state === 'suspended') {
          void ctx.resume().catch(() => {});
        }
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        gain.gain.value = 0.0001;
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(0);
        osc.stop(ctx.currentTime + 0.01);
        window.setTimeout(() => void ctx.close().catch(() => {}), 250);
      }
      audioUnlockedRef.current = true;
    } catch {
      // ignore
    }
  }, []);

  const stopMediaRecorder = useCallback((discard = false) => {
    if (mediaRecorderRef.current) {
      try {
        if (discard) {
          mediaRecorderRef.current.ondataavailable = null;
          mediaRecorderRef.current.onstop = null;
        }
        if (mediaRecorderRef.current.state !== 'inactive') {
          mediaRecorderRef.current.stop();
        }
      } catch {
        // ignore
      }
      mediaRecorderRef.current = null;
    }
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        track.stop();
      }
      mediaStreamRef.current = null;
    }
    setRecordingClip(false);
  }, []);

  const stopRecognition = useCallback(() => {
    try {
      recognitionRef.current?.abort();
    } catch {
      // ignore
    }
    recognitionRef.current = null;
    stopMediaRecorder(true);
    setMicActive(false);
    setInterimTranscript('');
  }, [stopMediaRecorder]);

  const stopAllAudio = useCallback(() => {
    audioQueueRef.current = [];
    isPlayingQueueRef.current = false;
    if (activeAudioRef.current) {
      try {
        activeAudioRef.current.pause();
        activeAudioRef.current.src = '';
      } catch {
        // ignore
      }
      activeAudioRef.current = null;
    }
    if (activeAudioUrlRef.current) {
      URL.revokeObjectURL(activeAudioUrlRef.current);
      activeAudioUrlRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    setIsSpeaking(false);
  }, []);

  const startRecognitionRef = useRef<(fromGesture?: boolean) => Promise<void>>(async () => {});

  const fetchTtsBlob = useCallback((text: string): Promise<Blob> => {
    if (!ttsEndpointAvailableRef.current) {
      return Promise.reject(new Error('Static host TTS fallback'));
    }
    return fetch('/api/voice/tts', {
      method: 'POST',
      signal: AbortSignal.timeout(4500),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, lang: voiceLangRef.current }),
    }).then((res) => {
      if (res.status === 404 || res.status === 405) {
        ttsEndpointAvailableRef.current = false;
      }
      if (!res.ok) throw new Error('TTS request failed');
      return res.blob();
    });
  }, []);

  const playNextInQueue = useCallback(async () => {
    if (isPlayingQueueRef.current) return;
    if (!isOpenRef.current || !audioEnabledRef.current) {
      audioQueueRef.current = [];
      setIsSpeaking(false);
      return;
    }

    const nextItem = audioQueueRef.current.shift();
    if (!nextItem) {
      setIsSpeaking(false);
      if (handsFreeRef.current && !isStreamingRef.current && isOpenRef.current) {
        window.setTimeout(() => {
          if (isOpenRef.current && !isPlayingQueueRef.current && !isStreamingRef.current) {
            void startRecognitionRef.current(false);
          }
        }, 150);
      }
      return;
    }

    isPlayingQueueRef.current = true;
    setIsSpeaking(true);

    if (recognitionRef.current) {
      stopRecognition();
    }

    // Immediately warm up the next queued sentence while this one plays
    const upcoming = audioQueueRef.current[0];
    if (upcoming && !upcoming.blobPromise) {
      upcoming.blobPromise = fetchTtsBlob(upcoming.text).catch(() => {
        throw new Error('Prefetch failed');
      });
    }

    const finishItem = () => {
      if (activeAudioUrlRef.current) {
        URL.revokeObjectURL(activeAudioUrlRef.current);
        activeAudioUrlRef.current = null;
      }
      activeAudioRef.current = null;
      isPlayingQueueRef.current = false;
      void playNextInQueue();
    };

    try {
      const blob = await (nextItem.blobPromise ?? fetchTtsBlob(nextItem.text));
      if (!isOpenRef.current || !audioEnabledRef.current) {
        finishItem();
        return;
      }

      const objUrl = URL.createObjectURL(blob);
      activeAudioUrlRef.current = objUrl;
      const audio = new Audio(objUrl);
      audio.playbackRate = speedRef.current;
      activeAudioRef.current = audio;

      audio.onended = finishItem;
      audio.onerror = finishItem;
      await audio.play();
    } catch {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window && isOpenRef.current) {
        try {
          const utter = new SpeechSynthesisUtterance(nextItem.text);
          const targetLang = detectClientLang(nextItem.text, voiceLangRef.current);
          utter.lang = targetLang;
          utter.rate = speedRef.current;
          const voices = window.speechSynthesis.getVoices?.() || [];
          const langPrefix = targetLang.slice(0, 2).toLowerCase();
          const matchedVoice =
            voices.find((v) => v.lang.toLowerCase() === targetLang.toLowerCase()) ||
            voices.find((v) => v.lang.toLowerCase().startsWith(langPrefix));
          if (matchedVoice) utter.voice = matchedVoice;
          utter.onend = finishItem;
          utter.onerror = finishItem;
          window.speechSynthesis.speak(utter);
          return;
        } catch {
          // fall through
        }
      }
      finishItem();
    }
  }, [fetchTtsBlob, stopRecognition]);

  const enqueueSpeech = useCallback(
    (rawText: string) => {
      const clean = stripForSpeechClient(rawText);
      if (!clean || !audioEnabledRef.current) return;
      // Start fetching TTS immediately on enqueue so audio plays with zero wait
      const blobPromise = fetchTtsBlob(clean).catch(() => {
        throw new Error('TTS failed');
      });
      audioQueueRef.current.push({ text: clean, blobPromise });
      void playNextInQueue();
    },
    [fetchTtsBlob, playNextInQueue]
  );

  const startClipFallback = useCallback(
    async (stream: MediaStream) => {
      if (typeof MediaRecorder === 'undefined') {
        for (const t of stream.getTracks()) t.stop();
        setMicNotice('Live speech recognition is unavailable here. Type below and Goffa will reply aloud.');
        return;
      }

      stopAllAudio();
      mediaStreamRef.current = stream;
      audioChunksRef.current = [];

      const mimeType = MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : MediaRecorder.isTypeSupported('audio/mp4')
          ? 'audio/mp4'
          : '';
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      mediaRecorderRef.current = recorder;
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        setRecordingClip(false);
        setMicActive(false);
        const chunks = audioChunksRef.current;
        audioChunksRef.current = [];
        for (const track of stream.getTracks()) track.stop();
        mediaStreamRef.current = null;
        if (chunks.length === 0 || !isOpenRef.current) return;

        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size < 600) return;

        setTranscribingClip(true);
        try {
          const audioBase64 = await blobToBase64(blob);
          const res = await fetch('/api/voice/transcribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              audioBase64,
              mimeType: blob.type || 'audio/webm',
              lang: voiceLangRef.current,
            }),
          });
          if (!res.ok) {
            setMicNotice(
              'Speech recognition is unavailable in this browser. Type below and Goffa will respond aloud.'
            );
            return;
          }
          const data = (await res.json()) as { text?: string };
          if (data.text?.trim()) {
            setMicNotice(null);
            await onSendVoiceTurn(data.text.trim(), {
              generateImage: forceImageMode,
              webSearch: forceSearchMode,
            });
            setForceImageMode(false);
            setForceSearchMode(false);
          }
        } catch {
          setMicNotice('Could not transcribe audio clip. Please retry or type below.');
        } finally {
          setTranscribingClip(false);
        }
      };

      recorder.start();
      setRecordingClip(true);
      setMicActive(true);
      setMicNotice('Recording voice clip — tap the Orb when finished speaking.');
    },
    [forceImageMode, forceSearchMode, onSendVoiceTurn, stopAllAudio]
  );

  const startRecognition = useCallback(
    async (fromGesture = true) => {
      if (fromGesture) {
        unlockMobileAudio();
      }
      stopAllAudio();
      if (recognitionRef.current || mediaRecorderRef.current) {
        stopRecognition();
      }

      setMicNotice(null);

      // Step 1: Unlock hardware microphone permission via getUserMedia when available
      let unlockedStream: MediaStream | null = null;
      if (navigator.mediaDevices?.getUserMedia) {
        try {
          unlockedStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        } catch (err) {
          const errName = err instanceof DOMException ? err.name : '';
          if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
            setMicNotice('No microphone detected on this device. You can type below and hear Goffa aloud.');
            return;
          }
          const inFrame = typeof window !== 'undefined' && window.self !== window.top;
          setMicNotice(
            inFrame
              ? 'Microphone access was blocked by the browser or preview frame. Tap Start Mic to retry, allow mic in site settings, or type below.'
              : 'Microphone permission denied. Allow microphone in browser site settings and tap Start Mic.'
          );
          return;
        }
      }

      const Ctor = getSpeechRecognitionCtor();
      if (!Ctor) {
        if (unlockedStream) {
          await startClipFallback(unlockedStream);
        } else {
          setMicNotice('Microphone capture unavailable in this browser. Type below to talk aloud.');
        }
        return;
      }

      // Release probe stream so Chrome/Android/iOS SpeechRecognition owns hardware mic cleanly
      if (unlockedStream) {
        for (const t of unlockedStream.getTracks()) t.stop();
        unlockedStream = null;
      }

      try {
        const rec = new Ctor();
        rec.continuous = false;
        rec.interimResults = true;
        rec.lang =
          voiceLangRef.current === 'auto'
            ? navigator.language?.startsWith('ur')
              ? 'ur-PK'
              : navigator.language?.startsWith('hi')
                ? 'hi-IN'
                : 'en-US'
            : voiceLangRef.current;

        let finalCaptured = '';

        rec.onstart = () => {
          setMicActive(true);
          setMicNotice(null);
          setInterimTranscript('');
        };

        rec.onresult = (ev) => {
          let interim = '';
          for (let i = ev.resultIndex; i < ev.results.length; i++) {
            const piece = ev.results[i]?.[0]?.transcript || '';
            if (ev.results[i]?.isFinal) {
              finalCaptured += ` ${piece}`;
            } else {
              interim += piece;
            }
          }
          setInterimTranscript((finalCaptured + ' ' + interim).trim());
        };

        rec.onerror = async (ev) => {
          const code = ev?.error || '';
          setMicActive(false);
          recognitionRef.current = null;

          if (code === 'not-allowed' || code === 'service-not-allowed') {
            // If browser blocked SpeechRecognition inside frame/domain even after getUserMedia, fall back to MediaRecorder if possible
            if (navigator.mediaDevices?.getUserMedia) {
              try {
                const retryStream = await navigator.mediaDevices.getUserMedia({ audio: true });
                await startClipFallback(retryStream);
                return;
              } catch {
                // fall through to retry notice
              }
            }
            setMicNotice(
              'Speech recognition permission blocked. Tap Start Mic to retry, allow Microphone in browser settings, or type below.'
            );
          } else if (code === 'audio-capture') {
            setMicNotice('Microphone busy or unavailable. Tap Start Mic to try again.');
          } else if (code !== 'aborted' && code !== 'no-speech') {
            setMicNotice('Voice pickup paused. Tap Start Mic or type below.');
          }
        };

        rec.onend = () => {
          setMicActive(false);
          recognitionRef.current = null;
          const spoken = finalCaptured.trim();
          setInterimTranscript('');
          if (spoken && isOpenRef.current) {
            void onSendVoiceTurn(spoken, {
              generateImage: forceImageMode,
              webSearch: forceSearchMode,
            });
            setForceImageMode(false);
            setForceSearchMode(false);
          }
        };

        recognitionRef.current = rec;
        rec.start();
      } catch {
        setMicActive(false);
        setMicNotice('Could not start speech listener. Tap Start Mic to retry or type below.');
      }
    },
    [
      forceImageMode,
      forceSearchMode,
      onSendVoiceTurn,
      startClipFallback,
      stopAllAudio,
      stopRecognition,
      unlockMobileAudio,
    ]
  );

  startRecognitionRef.current = startRecognition;

  // On open, unlock mobile audio and auto-start mic cleanly if permitted (never force-disable on error)
  useEffect(() => {
    if (!isOpen) {
      stopRecognition();
      stopAllAudio();
      spokenMsgIdRef.current = null;
      spokenLengthRef.current = 0;
      spokenCueRef.current = null;
      return;
    }

    unlockMobileAudio();
    spokenMsgIdRef.current = latestAssistantMessage?.id || null;
    spokenLengthRef.current = latestAssistantMessage?.text.length || 0;
    spokenCueRef.current = null;
    setMicNotice(null);

    const t = window.setTimeout(() => {
      if (isOpenRef.current && !isStreamingRef.current) {
        void startRecognitionRef.current(true);
      }
    }, 180);
    return () => window.clearTimeout(t);
  }, [isOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!isOpen || !liveCueText || liveCueText === spokenCueRef.current) return;
    spokenCueRef.current = liveCueText;
    enqueueSpeech(liveCueText);
  }, [isOpen, liveCueText, enqueueSpeech]);

  useEffect(() => {
    if (!isOpen || !latestAssistantMessage) return;
    if (latestAssistantMessage.id !== spokenMsgIdRef.current) {
      spokenMsgIdRef.current = latestAssistantMessage.id;
      spokenLengthRef.current = 0;
    }

    const full = latestAssistantMessage.text || '';
    if (full.length <= spokenLengthRef.current && latestAssistantMessage.isStreaming) return;

    const unspoken = full.slice(spokenLengthRef.current);
    if (!unspoken.trim()) return;

    if (!latestAssistantMessage.isStreaming) {
      spokenLengthRef.current = full.length;
      enqueueSpeech(unspoken);
      return;
    }

    const boundaryMatches = [...unspoken.matchAll(/[.!?۔؟।]\s+|\n+/g)];
    const lastBoundary = boundaryMatches[boundaryMatches.length - 1];
    if (lastBoundary && lastBoundary.index !== undefined) {
      const cutAt = lastBoundary.index + lastBoundary[0].length;
      const readySentence = unspoken.slice(0, cutAt).trim();
      if (readySentence.length >= 8) {
        spokenLengthRef.current += cutAt;
        enqueueSpeech(readySentence);
      }
    } else if (unspoken.length >= 55) {
      const clauseMatches = [...unspoken.matchAll(/[,،;:]\s+/g)];
      const lastClause = clauseMatches[clauseMatches.length - 1];
      if (lastClause && lastClause.index !== undefined) {
        const cutAt = lastClause.index + lastClause[0].length;
        const readyClause = unspoken.slice(0, cutAt).trim();
        if (readyClause.length >= 24) {
          spokenLengthRef.current += cutAt;
          enqueueSpeech(readyClause);
        }
      }
    }
  }, [
    isOpen,
    latestAssistantMessage,
    latestAssistantMessage?.id,
    latestAssistantMessage?.text,
    latestAssistantMessage?.isStreaming,
    enqueueSpeech,
  ]);

  const handleOrbAction = () => {
    unlockMobileAudio();
    if (recordingClip && mediaRecorderRef.current) {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        stopRecognition();
      }
      return;
    }
    if (isSpeaking || isStreaming) {
      stopAllAudio();
      if (isStreaming) onStopStreaming();
      void startRecognition(true);
      return;
    }
    if (micActive) {
      try {
        recognitionRef.current?.stop();
      } catch {
        stopRecognition();
      }
      return;
    }
    void startRecognition(true);
  };

  const handleRefreshSessionClick = async () => {
    if (refreshingSession) return;
    setRefreshingSession(true);
    try {
      await onRefreshSession();
      setSessionToast('Session refreshed');
      window.setTimeout(() => setSessionToast(null), 2200);
    } finally {
      setRefreshingSession(false);
    }
  };

  const handleTypedSubmit = async (e: FormEvent) => {
    e.preventDefault();
    unlockMobileAudio();
    const clean = typedDraft.trim();
    if (!clean || isStreaming) return;
    stopAllAudio();
    stopRecognition();
    setTypedDraft('');
    const imgFlag = forceImageMode;
    const searchFlag = forceSearchMode;
    setForceImageMode(false);
    setForceSearchMode(false);
    await onSendVoiceTurn(clean, { generateImage: imgFlag, webSearch: searchFlag });
  };

  const activeVisualState = useMemo(() => {
    if (isSpeaking) return 'speaking';
    if (transcribingClip) return 'thinking';
    if (isStreaming) return livePhase === 'idle' ? 'thinking' : livePhase;
    if (micActive || recordingClip) return 'listening';
    return 'idle';
  }, [isSpeaking, transcribingClip, isStreaming, livePhase, micActive, recordingClip]);

  const phaseBanner = useMemo(() => {
    if (transcribingClip) {
      return {
        icon: <Mic className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />,
        label: 'Processing voice...',
      };
    }
    if (livePhase === 'checking' || livePhase === 'searching') {
      return {
        icon: <Globe className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />,
        label: livePhaseLabel || 'Searching the web...',
      };
    }
    if (livePhase === 'generating_image') {
      return {
        icon: <Sparkles className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />,
        label: livePhaseLabel || 'Creating clear 1024×1024 image...',
      };
    }
    if (livePhase === 'thinking' || isStreaming) {
      return {
        icon: <BrainCircuit className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />,
        label: livePhaseLabel || 'Thinking...',
      };
    }
    if (isSpeaking) {
      return {
        icon: <Volume2 className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />,
        label: 'Speaking · Tap orb to interrupt',
      };
    }
    if (recordingClip) {
      return {
        icon: <Mic className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />,
        label: 'Recording clip · Tap orb when done',
      };
    }
    if (micActive) {
      return {
        icon: <Mic className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />,
        label: 'Listening in Urdu, Hindi & English...',
      };
    }
    return null;
  }, [transcribingClip, livePhase, livePhaseLabel, isStreaming, isSpeaking, recordingClip, micActive]);

  if (!isOpen) return null;

  const sources: SearchSource[] = latestAssistantMessage?.sources || [];
  const genImages: GeneratedImageItem[] = latestAssistantMessage?.generatedImages || [];
  const displayReply = stripForSpeechClient(latestAssistantMessage?.text || '');

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-[#F8F8F6] dark:bg-[#0D1015] text-stone-900 dark:text-zinc-100"
      role="dialog"
      aria-modal="true"
      aria-label="Goffa Live Voice Mode"
    >
      {/* Top Bar — optimized cleanly for 360px+ mobile phones & desktop */}
      <header className="h-14 shrink-0 px-2.5 sm:px-6 border-b border-stone-200 dark:border-zinc-800/80 flex items-center justify-between gap-1.5 sm:gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <BrandMark size="sm" />
          <div className="min-w-0">
            <div className="font-display text-sm sm:text-base font-semibold truncate">
              Goffa Voice
            </div>
            <div className="hidden xs:block text-[11px] text-stone-500 dark:text-zinc-400 truncate">
              {sessionToast || 'اردو · हिन्दी · English'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          <select
            value={voiceLang}
            onChange={(e) => onChangeVoiceLang(e.target.value as VoiceLanguagePreference)}
            aria-label="Voice language preference"
            className="h-9 px-2 rounded-lg border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-xs font-medium text-stone-800 dark:text-zinc-200 focus:outline-none focus:ring-2 focus:ring-teal-600 max-w-[92px] sm:max-w-none"
          >
            <option value="auto">Auto</option>
            <option value="ur-PK">اردو</option>
            <option value="hi-IN">हिन्दी</option>
            <option value="en-US">English</option>
          </select>

          <button
            type="button"
            onClick={() => void handleRefreshSessionClick()}
            title="Refresh session & prevent rate limits"
            aria-label="Refresh session"
            className="h-9 inline-flex items-center gap-1.5 px-2 sm:px-2.5 rounded-lg border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:bg-stone-100 dark:hover:bg-zinc-800 text-xs font-medium text-stone-700 dark:text-zinc-300 whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshingSession ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>

          <button
            type="button"
            onClick={onOpenMemoryModal}
            aria-label="Open Goffa Memory"
            className="h-9 inline-flex items-center gap-1 px-2 sm:px-2.5 rounded-lg border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:bg-stone-100 dark:hover:bg-zinc-800 text-xs font-medium text-stone-700 dark:text-zinc-300 whitespace-nowrap cursor-pointer tabular-nums"
          >
            <Brain className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
            <span className="hidden sm:inline">Memory</span>
            <span>{memories.length}</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="End voice session"
            className="h-9 inline-flex items-center gap-1 px-2.5 sm:px-3 rounded-lg bg-stone-900 hover:bg-stone-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-900 text-xs font-medium whitespace-nowrap cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            <span className="hidden xs:inline">End</span>
          </button>
        </div>
      </header>

      {/* Main Conversational Stage */}
      <div className="flex-1 overflow-y-auto px-3 sm:px-4 py-4 sm:py-6 flex flex-col items-center">
        <div className="w-full max-w-2xl flex flex-col items-center gap-4 sm:gap-5">
          {/* Interactive Voice Orb */}
          <div className="relative flex items-center justify-center py-3 sm:py-4">
            {(activeVisualState === 'listening' ||
              activeVisualState === 'speaking' ||
              activeVisualState === 'thinking' ||
              activeVisualState === 'searching' ||
              activeVisualState === 'generating_image') && (
              <div
                aria-hidden="true"
                className={`absolute w-40 h-40 sm:w-44 sm:h-44 rounded-full transition-opacity duration-500 ${
                  activeVisualState === 'speaking'
                    ? 'bg-teal-500/20 dark:bg-teal-400/20 animate-ping'
                    : activeVisualState === 'listening'
                      ? 'bg-emerald-500/15 dark:bg-emerald-400/15 animate-pulse'
                      : 'bg-amber-500/15 dark:bg-amber-400/15 animate-pulse'
                }`}
              />
            )}

            <button
              type="button"
              onClick={handleOrbAction}
              aria-label={
                recordingClip
                  ? 'Finish recording voice clip'
                  : isSpeaking || isStreaming
                    ? 'Interrupt and speak'
                    : micActive
                      ? 'Stop listening'
                      : 'Tap to speak'
              }
              className={`relative w-32 h-32 sm:w-36 sm:h-36 rounded-full flex flex-col items-center justify-center gap-1.5 shadow-xl border transition-all duration-300 cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-teal-500/40 ${
                activeVisualState === 'speaking'
                  ? 'bg-gradient-to-br from-teal-500 to-emerald-700 border-teal-300/60 text-white scale-105'
                  : activeVisualState === 'listening'
                    ? 'bg-gradient-to-br from-stone-900 to-teal-900 dark:from-teal-700 dark:to-emerald-900 border-teal-400/50 text-white scale-105'
                    : activeVisualState === 'searching' ||
                        activeVisualState === 'checking' ||
                        activeVisualState === 'thinking' ||
                        activeVisualState === 'generating_image'
                      ? 'bg-gradient-to-br from-zinc-800 to-teal-800 border-amber-400/40 text-white'
                      : 'bg-white dark:bg-zinc-900 border-stone-300 dark:border-zinc-700 text-stone-800 dark:text-zinc-100 hover:border-teal-600'
              }`}
            >
              {activeVisualState === 'speaking' ? (
                <Volume2 className="w-8 h-8" />
              ) : activeVisualState === 'searching' || activeVisualState === 'checking' ? (
                <Globe className="w-8 h-8 animate-spin" />
              ) : activeVisualState === 'generating_image' ? (
                <Sparkles className="w-8 h-8 animate-pulse" />
              ) : activeVisualState === 'thinking' ? (
                <BrainCircuit className="w-8 h-8 animate-pulse" />
              ) : (
                <Mic className={`w-8 h-8 ${micActive ? '' : 'opacity-80'}`} />
              )}
              <span className="text-[11px] font-medium tracking-wide px-2 text-center">
                {recordingClip
                  ? 'Tap to Send'
                  : activeVisualState === 'speaking'
                    ? 'Tap to Interrupt'
                    : micActive
                      ? 'Listening'
                      : isStreaming
                        ? 'Working'
                        : 'Tap to Speak'}
              </span>
            </button>
          </div>

          {/* Live Phase & Cue Banner */}
          {phaseBanner && (
            <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-xs font-medium text-stone-800 dark:text-zinc-200 shadow-xs text-center">
              {phaseBanner.icon}
              <span>{phaseBanner.label}</span>
            </div>
          )}

          {liveCueText && (isStreaming || isSpeaking) && (
            <div className="text-xs italic text-stone-500 dark:text-zinc-400 text-center max-w-md px-2">
              &ldquo;{liveCueText}&rdquo;
            </div>
          )}

          {micNotice && (
            <div className="w-full px-3.5 py-2.5 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 text-xs text-amber-900 dark:text-amber-200 flex items-center justify-between gap-2.5 flex-wrap">
              <span className="flex-1 min-w-[200px] leading-relaxed">{micNotice}</span>
              <button
                type="button"
                onClick={() => void startRecognition(true)}
                className="px-2.5 py-1 rounded-lg bg-amber-900 text-white dark:bg-amber-500 dark:text-zinc-950 text-[11px] font-medium whitespace-nowrap cursor-pointer shrink-0"
              >
                Retry Mic
              </button>
            </div>
          )}

          {/* Live Transcript / Caption */}
          {(interimTranscript || latestUserMessage?.text) && (
            <div className="w-full rounded-xl border border-stone-200 dark:border-zinc-800 bg-white/80 dark:bg-zinc-900/70 px-3.5 py-2.5 sm:px-4 sm:py-3 text-xs sm:text-sm">
              <div className="text-[11px] font-medium text-stone-400 dark:text-zinc-500 mb-1">
                You
              </div>
              <div className="text-stone-900 dark:text-zinc-100 leading-relaxed" dir="auto">
                {interimTranscript || latestUserMessage?.text}
              </div>
            </div>
          )}

          {/* Generated Image Showcase Inside Voice Mode */}
          {genImages.length > 0 && (
            <div className="w-full grid grid-cols-1 gap-3">
              {genImages.map((img) => (
                <div
                  key={img.id}
                  className="rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden"
                >
                  {img.dataUrl ? (
                    <>
                      <img
                        src={img.dataUrl}
                        alt={img.prompt || 'Generated artwork'}
                        referrerPolicy="no-referrer"
                        className="w-full max-h-72 sm:max-h-80 object-contain bg-stone-100 dark:bg-zinc-950"
                      />
                      <div className="px-3.5 py-2.5 border-t border-stone-200 dark:border-zinc-800 flex items-center justify-between gap-2 text-xs">
                        <span className="text-stone-500 dark:text-zinc-400 truncate">
                          {img.prompt || 'Generated clear image'}
                        </span>
                        <div className="flex items-center gap-3 shrink-0">
                          <button
                            type="button"
                            onClick={async () => {
                              await onSaveImageToWorkspace(img);
                              setSavedImgMap((p) => ({ ...p, [img.id]: true }));
                            }}
                            className="inline-flex items-center gap-1 text-stone-700 dark:text-zinc-300 hover:text-teal-600 cursor-pointer"
                          >
                            <FolderPlus className="w-3.5 h-3.5" />
                            <span>{savedImgMap[img.id] ? 'Saved' : 'Workspace'}</span>
                          </button>
                          <a
                            href={img.dataUrl}
                            download={`goffa-voice-${img.id}.${img.format || 'jpg'}`}
                            className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-400 hover:underline"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>Save</span>
                          </a>
                        </div>
                      </div>
                    </>
                  ) : img.status === 'error' ? (
                    <div className="p-4 text-xs text-red-600 dark:text-red-400">{img.error}</div>
                  ) : (
                    <div className="p-5 flex items-center justify-center gap-3 text-xs text-stone-500 dark:text-zinc-400">
                      <div className="w-4 h-4 rounded-full border-2 border-teal-600 border-t-transparent animate-spin" />
                      <span>Creating clear 1024×1024 image...</span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Live Web Search Source Logos Inside Voice Mode */}
          {sources.length > 0 && (
            <div className="w-full space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-stone-500 dark:text-zinc-400">
                <Globe className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                <span>Live Web Sources ({sources.length})</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {sources.slice(0, 4).map((src, idx) => (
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
                          setBrokenFavicons((prev) => ({ ...prev, [src.url]: true }))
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

          {/* Goffa Spoken Reply Caption */}
          {displayReply && (
            <div className="w-full rounded-xl border border-teal-700/20 dark:border-teal-500/20 bg-white dark:bg-zinc-900 px-3.5 py-3 sm:px-4 sm:py-3.5 text-sm leading-relaxed text-stone-900 dark:text-zinc-100">
              <div className="text-[11px] font-medium text-teal-700 dark:text-teal-400 mb-1">
                Goffa 1.0
              </div>
              <div dir="auto">{displayReply}</div>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Controls & Fallback Type-to-Speak Bar (mobile safe-area padded) */}
      <div className="shrink-0 border-t border-stone-200 dark:border-zinc-800 bg-white/95 dark:bg-zinc-950/95 px-3 sm:px-6 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="max-w-2xl mx-auto space-y-2">
          <form onSubmit={(e) => void handleTypedSubmit(e)} className="flex items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => setForceImageMode((v) => !v)}
              title="Create clear image"
              aria-pressed={forceImageMode}
              className={`h-11 px-2.5 sm:px-3 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 shrink-0 cursor-pointer ${
                forceImageMode
                  ? 'border-teal-700 bg-teal-700 text-white'
                  : 'border-stone-200 dark:border-zinc-800 bg-stone-50 dark:bg-zinc-900 text-stone-700 dark:text-zinc-300'
              }`}
            >
              <ImagePlus className="w-4 h-4" />
              <span className="hidden sm:inline">Image</span>
            </button>
            <button
              type="button"
              onClick={() => setForceSearchMode((v) => !v)}
              title="Search live web"
              aria-pressed={forceSearchMode}
              className={`h-11 px-2.5 sm:px-3 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 shrink-0 cursor-pointer ${
                forceSearchMode
                  ? 'border-teal-700 bg-teal-700 text-white'
                  : 'border-stone-200 dark:border-zinc-800 bg-stone-50 dark:bg-zinc-900 text-stone-700 dark:text-zinc-300'
              }`}
            >
              <Globe className="w-4 h-4" />
              <span className="hidden sm:inline">Web</span>
            </button>
            <input
              type="text"
              value={typedDraft}
              onChange={(e) => setTypedDraft(e.target.value)}
              placeholder={
                forceImageMode
                  ? 'Describe image to speak & create...'
                  : 'Speak or type (اردو, हिन्दी, English)...'
              }
              dir="auto"
              className="flex-1 min-w-0 h-11 px-3 rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-[16px] sm:text-sm text-stone-900 dark:text-zinc-100 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
            <button
              type="submit"
              disabled={!typedDraft.trim() || isStreaming}
              aria-label="Send to Goffa Voice"
              className="h-11 w-11 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-40 text-white flex items-center justify-center shrink-0 cursor-pointer"
            >
              <ArrowUp className="w-4 h-4" />
            </button>
          </form>

          <div className="flex items-center justify-between gap-1.5 sm:gap-2 flex-wrap text-xs">
            <div className="flex items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={handleOrbAction}
                className={`h-10 sm:h-11 px-3 sm:px-3.5 rounded-xl font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                  micActive
                    ? 'bg-emerald-600 text-white'
                    : 'bg-stone-100 dark:bg-zinc-900 text-stone-800 dark:text-zinc-200 border border-stone-200 dark:border-zinc-800'
                }`}
              >
                {micActive ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
                <span>{recordingClip ? 'Send Clip' : micActive ? 'Mic Active' : 'Start Mic'}</span>
              </button>

              <button
                type="button"
                onClick={() => setHandsFree((h) => !h)}
                aria-pressed={handsFree}
                className={`h-10 sm:h-11 px-2.5 sm:px-3 rounded-xl border text-xs font-medium cursor-pointer ${
                  handsFree
                    ? 'border-teal-600/40 bg-teal-50 dark:bg-teal-950/50 text-teal-800 dark:text-teal-300'
                    : 'border-stone-200 dark:border-zinc-800 text-stone-600 dark:text-zinc-400'
                }`}
              >
                Auto: {handsFree ? 'On' : 'Off'}
              </button>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={() => {
                  unlockMobileAudio();
                  const next = !audioEnabled;
                  setAudioEnabled(next);
                  if (!next) stopAllAudio();
                }}
                className="h-10 sm:h-11 px-2.5 sm:px-3 rounded-xl border border-stone-200 dark:border-zinc-800 bg-stone-50 dark:bg-zinc-900 text-stone-700 dark:text-zinc-300 inline-flex items-center gap-1.5 cursor-pointer"
              >
                {audioEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                <span>{audioEnabled ? 'Audio' : 'Muted'}</span>
              </button>

              <button
                type="button"
                onClick={() => setPlaybackSpeed((s) => (s === 1 ? 1.15 : 1))}
                className="h-10 sm:h-11 px-2.5 sm:px-3 rounded-xl border border-stone-200 dark:border-zinc-800 bg-stone-50 dark:bg-zinc-900 text-stone-700 dark:text-zinc-300 tabular-nums font-medium cursor-pointer"
              >
                {playbackSpeed}×
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
