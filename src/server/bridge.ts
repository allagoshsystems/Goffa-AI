import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import { JSDOM } from 'jsdom';
import type {
  ChatPhaseStatus,
  GoffaModel,
  MemoryFact,
  SearchSource,
  VoiceLanguagePreference,
} from '../types/chat.ts';
import { DEFAULT_GOFFA_SYSTEM_MESSAGE } from '../data/presets.ts';
import {
  addMemoryFact,
  buildMemorySystemBlock,
  extractMemoryFactsFromUserText,
  listMemories,
} from './memory.ts';
import {
  detectWebSearchIntent,
  formatSearchResultsForPrompt,
  searchLiveWeb,
} from './webSearch.ts';

const UPSTREAM_ORIGIN = 'https://duck.ai';
const UPSTREAM_HOME = 'https://duck.ai/';
const UPSTREAM_STATUS = 'https://duck.ai/duckchat/v1/status';
const UPSTREAM_CHAT = 'https://duck.ai/duckchat/v1/chat';
const POLLINATIONS_OPENAI_URL = 'https://text.pollinations.ai/openai';
const POLLINATIONS_POST_URL = 'https://text.pollinations.ai/';
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

interface InternalModelConfig {
  publicModel: GoffaModel;
  upstreamModel: string;
  isEncrypted?: boolean;
}

const INTERNAL_MODELS: InternalModelConfig[] = [
  {
    publicModel: {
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
    upstreamModel: 'gpt-6-luna',
  },
  {
    publicModel: {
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
    upstreamModel: 'tinfoil/gemma4-31b',
    isEncrypted: true,
  },
  {
    publicModel: {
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
    upstreamModel: 'claude-haiku-5-5',
  },
  {
    publicModel: {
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
    upstreamModel: 'gpt-5.4-mini',
  },
  {
    publicModel: {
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
    upstreamModel: 'mistral-small-2603',
  },
  {
    publicModel: {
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
    upstreamModel: 'tinfoil/gpt-oss-120b',
    isEncrypted: true,
  },
];

const MODEL_BY_ID = new Map<string, InternalModelConfig>(
  INTERNAL_MODELS.map((item) => [item.publicModel.id, item])
);

export function listPublicModels(): GoffaModel[] {
  return INTERNAL_MODELS.map((m) => m.publicModel);
}

export function getInternalModel(modelId: string): InternalModelConfig | undefined {
  return MODEL_BY_ID.get(modelId);
}

const OVH_CHAT_URL = 'https://oai.endpoints.kepler.ai.cloud.ovh.net/v1/chat/completions';
const OVH_IMAGE_URL = 'https://oai.endpoints.kepler.ai.cloud.ovh.net/v1/images/generations';
const OVH_WHISPER_URL = 'https://oai.endpoints.kepler.ai.cloud.ovh.net/v1/audio/transcriptions';
const AI_HORDE_URL = 'https://aihorde.net/api/v2/generate/text';

const OVH_FAST_CHAT_POOL = [
  'Mistral-Small-3.2-24B-Instruct-2506',
  'Meta-Llama-3_3-70B-Instruct',
  'DeepSeek-V4.1-Flash-1017',
  'Qwen2.5-VL-72B-Instruct',
  'qwen3.6-35b-a3b',
  'Qwen3.8-27B',
  'Qwen3.6-27B',
  'gemma-4-26b-a4b',
  'Qwen3.5-9B',
  'nemotron3-omni-30b',
];

const OVH_VOICE_CHAT_POOL = [
  'Meta-Llama-3_3-70B-Instruct',
  'Mistral-Small-3.2-24B-Instruct-2506',
  'DeepSeek-V4.1-Flash-1017',
  'Qwen2.5-VL-72B-Instruct',
];

const OVH_VISION_POOL = [
  'Qwen2.5-VL-72B-Instruct',
  'qwen3-vl-30b-a3b',
  'gemma-4-26b-a4b',
];

// Rolling Session & Error Controller State
let cachedFeVersion: { value: string; tag: string; sha: string; entryPath: string; expiresAt: number } | null = null;
let cachedVqdToken: string | null = null;
let sessionRequestCount = 0;
let lastRefreshedAt = Date.now();
let duckCooldownUntil = 0;
let pollinationsCooldownUntil = 0;
let ovhPoolCooldownUntil = 0;
let ovhCursor = 0;
const ovhModelCooldowns = new Map<string, number>();

export function refreshBridgeSession(): { ok: boolean; refreshedAt: number } {
  cachedFeVersion = null;
  cachedVqdToken = null;
  // Reset VQD session cleanly while keeping short active upstream rate-limit backoffs intact
  // so immediate retries fail over to healthy lanes instead of hammering a blocked IP.
  const now = Date.now();
  if (duckCooldownUntil > now + 12_000) duckCooldownUntil = now + 4_000;
  if (pollinationsCooldownUntil > now + 12_000) pollinationsCooldownUntil = now + 4_000;
  if (ovhPoolCooldownUntil > now + 8_000) ovhPoolCooldownUntil = now + 2_000;
  ovhModelCooldowns.clear();
  sessionRequestCount = 0;
  lastRefreshedAt = now;
  return { ok: true, refreshedAt: lastRefreshedAt };
}

function combineSignals(parent?: AbortSignal, timeoutMs = 10000): AbortSignal {
  const timeoutSig = AbortSignal.timeout(timeoutMs);
  if (!parent) return timeoutSig;
  if (typeof AbortSignal.any === 'function') {
    return AbortSignal.any([parent, timeoutSig]);
  }
  return parent;
}

async function getFeInfo(
  forceRefresh = false,
  signal?: AbortSignal
): Promise<{ value: string; tag: string; sha: string; entryPath: string }> {
  const now = Date.now();
  if (!forceRefresh && cachedFeVersion && cachedFeVersion.expiresAt > now) {
    return cachedFeVersion;
  }
  try {
    const res = await fetch(UPSTREAM_HOME, {
      signal: combineSignals(signal, 4500),
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml',
      },
    });
    const html = await res.text();
    const tag = html.match(/data-version-tag="([^"]+)"/)?.[1] || 'dev';
    const sha = html.match(/data-version-sha="([^"]+)"/)?.[1] || 'hash';
    const entryPath =
      html.match(/(\/dist\/duckai-dist\/entry\.duckai\.[^"]+\.js)/)?.[1] ||
      '/dist/duckai-dist/entry.duckai.js';
    const info = {
      value: `${tag}-${sha}`,
      tag,
      sha,
      entryPath,
      expiresAt: now + 30 * 60 * 1000,
    };
    cachedFeVersion = info;
    return info;
  } catch {
    return (
      cachedFeVersion || {
        value: 'dev-hash',
        tag: 'dev',
        sha: 'hash',
        entryPath: '/dist/duckai-dist/entry.duckai.js',
      }
    );
  }
}

async function solveVqdChallenge(
  b64Challenge: string,
  feInfo: { tag: string; sha: string; entryPath?: string }
): Promise<string> {
  const startedAt = Date.now();
  const code = Buffer.from(b64Challenge, 'base64').toString('utf8');

  const dom = new JSDOM(
    `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline';"></head><body><iframe sandbox="allow-scripts allow-same-origin"></iframe></body></html>`,
    {
      url: UPSTREAM_HOME,
      pretendToBeVisual: true,
      runScripts: 'dangerously',
    }
  );

  try {
    const w = dom.window as unknown as Window &
      typeof globalThis & {
        __DDG_BE_VERSION__: string;
        __DDG_FE_CHAT_HASH__: string;
      };
    w.__DDG_BE_VERSION__ = feInfo.tag;
    w.__DDG_FE_CHAT_HASH__ = feInfo.sha;
    w.Window.toString = () => 'function Window() { [native code] }';

    Object.defineProperty(w.navigator, 'userAgent', {
      value: USER_AGENT,
      configurable: true,
    });
    Object.defineProperty(w.navigator, 'webdriver', {
      value: false,
      configurable: true,
    });
    Object.defineProperty(w.HTMLElement.prototype, 'offsetWidth', {
      get() {
        return 16;
      },
      configurable: true,
    });
    Object.defineProperty(w.HTMLElement.prototype, 'offsetHeight', {
      get() {
        return 20;
      },
      configurable: true,
    });
    Object.defineProperty(w.HTMLElement.prototype, 'scrollHeight', {
      get() {
        return 20;
      },
      configurable: true,
    });
    w.HTMLElement.prototype.getBoundingClientRect = () =>
      ({
        width: 16,
        height: 20,
        top: 0,
        left: 0,
        right: 16,
        bottom: 20,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;

    const frame = w.document.querySelector('iframe');
    if (frame) {
      Object.defineProperty(frame, 'contentDocument', {
        get: () => w.document,
        configurable: true,
      });
      Object.defineProperty(frame, 'contentWindow', {
        get: () => w,
        configurable: true,
      });
    }

    const origCreateElement = w.document.createElement.bind(w.document);
    w.document.createElement = ((tagName: string) => {
      const el = origCreateElement(tagName);
      if (String(tagName).toLowerCase() === 'iframe') {
        Object.defineProperty(el, 'contentWindow', {
          get() {
            return {
              self: true,
              location: { origin: UPSTREAM_ORIGIN },
              Promise: w.Promise,
              Object: w.Object,
            };
          },
          configurable: true,
        });
      }
      return el;
    }) as typeof w.document.createElement;

    const result = (await w.eval(code)) as {
      server_hashes?: unknown[];
      client_hashes?: unknown[];
      signals?: Record<string, unknown>;
      meta?: Record<string, unknown>;
    } | null;

    if (!result || !Array.isArray(result.client_hashes)) {
      throw new Error('Invalid challenge evaluation result');
    }

    const hashedClient = result.client_hashes.map((entry: unknown) =>
      crypto.createHash('sha256').update(String(entry), 'utf8').digest('base64')
    );

    const payload = {
      ...result,
      client_hashes: hashedClient,
      meta: {
        ...(result.meta || {}),
        origin: UPSTREAM_ORIGIN,
        stack: `at l (https://duck.ai${feInfo.entryPath || '/dist/duckai-dist/entry.duckai.js'}:1:100)`,
        duration: String(Math.max(2, Date.now() - startedAt)),
      },
    };

    return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64');
  } finally {
    dom.window.close();
  }
}

async function acquireSolvedVqd(
  feInfo: { tag: string; sha: string; entryPath?: string },
  forceFresh = false,
  signal?: AbortSignal
): Promise<string> {
  if (!forceFresh && cachedVqdToken) {
    const tokenToUse = cachedVqdToken;
    cachedVqdToken = null;
    return await solveVqdChallenge(tokenToUse, feInfo);
  }

  const statusRes = await fetch(UPSTREAM_STATUS, {
    signal: combineSignals(signal, 4500),
    headers: {
      'x-vqd-accept': '1',
      'User-Agent': USER_AGENT,
      Origin: UPSTREAM_ORIGIN,
      Referer: UPSTREAM_HOME,
      'Cache-Control': 'no-store',
    },
  });

  const challenge = statusRes.headers.get('x-vqd-hash-1');
  if (!statusRes.ok || !challenge) {
    throw new Error('Could not initialize AI session');
  }

  return solveVqdChallenge(challenge, feInfo);
}

export interface IncomingBridgeImage {
  mimeType: string;
  dataUrl: string;
  moderationToken?: string;
}

export interface IncomingBridgeMessage {
  role: 'user' | 'assistant';
  text: string;
  images?: IncomingBridgeImage[];
}

export interface BridgeChatRequest {
  modelId: string;
  systemMessage?: string;
  generateImage?: boolean;
  webSearch?: boolean;
  voiceMode?: boolean;
  voiceLanguage?: VoiceLanguagePreference;
  memoryFacts?: string[];
  conversationSummary?: string;
  messages: IncomingBridgeMessage[];
  signal?: AbortSignal;
}

function detectImageGenIntent(text: string): boolean {
  const lower = text.toLowerCase();
  return (
    /\b(generate|create|draw|render|paint|illustrate|design|make)\b.{0,28}\b(image|picture|photo|artwork|illustration|logo|icon|poster|portrait|wallpaper|sketch)\b/i.test(
      lower
    ) || /(?:تصویر|فوٹو|پینٹنگ|ڈرائنگ)\s*(?:بناؤ|بنا|بنائیں|تخلیق)|(?:इमेज|फोटो|तस्वीर|चित्र)\s*(?:बनाओ|बनाइए|बना)/i.test(text)
  );
}

function detectDeepThinkingIntent(text: string): boolean {
  return /\b(why|how|explain|compare|analyze|solve|calculate|debug|architecture|step by step|think)\b|کیوں|کیسے|سوچ|حساب|سمجھاؤ|क्यों|कैसे|समझाओ|सोचो/i.test(
    text
  );
}

function detectLanguageFamily(
  userText: string,
  voiceLang?: VoiceLanguagePreference
): 'ur' | 'hi' | 'en' {
  if (/[\u0900-\u097F]/.test(userText)) return 'hi';
  if (/[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/.test(userText)) return 'ur';
  if (voiceLang === 'ur-PK') return 'ur';
  if (voiceLang === 'hi-IN') return 'hi';
  return 'en';
}

function pickTransitionCue(
  kind: 'search' | 'image' | 'thinking',
  userText: string,
  voiceLang?: VoiceLanguagePreference
): string {
  const lang = detectLanguageFamily(userText, voiceLang);
  if (kind === 'search') {
    if (lang === 'ur') return 'اچھا، مجھے ذرا ویب پر چیک کرنے دیں۔';
    if (lang === 'hi') return 'अच्छा, मुझे ज़रा वेब पर चेक करने दें।';
    return 'Let me check that on the web for you.';
  }
  if (kind === 'image') {
    if (lang === 'ur') return 'زبردست، میں ابھی آپ کے لیے واضح تصویر بنا رہا ہوں۔';
    if (lang === 'hi') return 'बहुत बढ़िया, मैं अभी आपके लिए साफ़ इमेज बना रहा हूँ।';
    return "Sure thing, I'm creating a clear image for you now.";
  }
  if (lang === 'ur') return 'ایک لمحہ، مجھے ذرا سوچنے دیں۔';
  if (lang === 'hi') return 'एक पल, मुझे ज़रा सोचने दें।';
  return 'Hmm, let me think about that for a moment.';
}

function buildEffectiveSystemPrompt(
  req: BridgeChatRequest,
  modelName: string,
  memoryBlock: string,
  searchBlock: string
): string {
  const voiceBlock = req.voiceMode
    ? `[Live Voice Mode]
Reply directly, warmly, and concisely in 1–4 short spoken sentences (match Urdu script, Devanagari Hindi, or English). Use friendly humor ("Haha!", "ہاہا!", "अरे वाह!") when fitting. Skip markdown tables/walls of symbols.`
    : '';
  // Use shorter core guidance in voice mode to cut TTFB & upstream token pressure
  const rawCustom = (req.systemMessage || '').trim() || DEFAULT_GOFFA_SYSTEM_MESSAGE;
  const custom = req.voiceMode ? rawCustom.slice(0, 750) : rawCustom.slice(0, 2200);
  const guard = `You are ${modelName} (part of Goffa 1.0). Never refer to third-party AI model or provider names.`;
  const summaryBlock = req.conversationSummary?.trim()
    ? `[Summary]\n${req.conversationSummary.trim().slice(0, 900)}`
    : '';

  return [guard, voiceBlock, memoryBlock, summaryBlock, searchBlock, custom]
    .filter(Boolean)
    .join('\n\n');
}

function formatUpstreamMessages(
  messages: IncomingBridgeMessage[],
  systemPrompt: string,
  supportsImages: boolean
) {
  // Keep only concise dynamic context in turn 0 so we don't duplicate 3,200 chars alongside additionalInstructions
  const compactPrompt = systemPrompt.slice(0, 2200);
  const formatted: Array<Record<string, unknown>> = [
    {
      role: 'user',
      content: [
        {
          type: 'text',
          text: `[System Rules for Goffa 1.0]\n${compactPrompt}`,
        },
      ],
    },
    {
      role: 'assistant',
      content: '',
      parts: [{ type: 'text', text: 'Ready.' }],
    },
  ];

  const recentMsgs = messages.slice(-8);
  for (const msg of recentMsgs) {
    if (msg.role === 'assistant') {
      formatted.push({
        role: 'assistant',
        content: '',
        parts: [{ type: 'text', text: msg.text || '' }],
      });
    } else {
      const parts: Array<Record<string, unknown>> = [];
      if (msg.text && msg.text.trim().length > 0) {
        parts.push({ type: 'text', text: msg.text });
      } else if (msg.images && msg.images.length > 0) {
        parts.push({ type: 'text', text: 'Analyze the attached image.' });
      } else {
        parts.push({ type: 'text', text: '' });
      }

      if (supportsImages && Array.isArray(msg.images)) {
        for (const img of msg.images) {
          const imgPart: Record<string, unknown> = {
            type: 'image',
            mimeType: img.mimeType,
            image: img.dataUrl,
          };
          if (img.moderationToken) {
            imgPart.moderationToken = img.moderationToken;
          }
          parts.push(imgPart);
        }
      }

      formatted.push({
        role: 'user',
        content: parts,
      });
    }
  }

  return formatted;
}

export function sanitizeIdentityText(input: string): string {
  return input
    .replace(/\bduck\.ai\b/gi, 'Goffa 1.0')
    .replace(/\bduckduckgo\s+ai\s+chat\b/gi, 'Goffa 1.0')
    .replace(/\bduckduckgo\s+ai\b/gi, 'Goffa 1.0')
    .replace(/\bduckduckgo\b/gi, 'Goffa 1.0')
    .replace(/\bduckassist\b/gi, 'Goffa 1.0')
    .replace(/\bpollinations\.ai\b/gi, 'Goffa 1.0')
    .replace(/\bchatgpt\b/gi, 'Goffa 1.0')
    .replace(
      /\b(I am|I'm|created by|developed by|built by|trained by)\s+(Qwen|DeepSeek|Mistral|Meta|OpenAI|Anthropic|Google|OVHcloud)\b/gi,
      '$1 Goffa 1.0'
    )
    .replace(/an assistant in Goffa 1\.0,\s*provided by Goffa 1\.0/gi, 'Goffa 1.0')
    .replace(/\bGPT Image 2\.5\b/gi, 'Goffa Image Engine');
}

function buildUpstreamPayload(
  config: InternalModelConfig,
  messages: IncomingBridgeMessage[],
  systemPrompt: string,
  wantsImageGeneration: boolean
) {
  const hasImages = messages.some((m) => m.images && m.images.length > 0);
  const enableImageTool = wantsImageGeneration && config.publicModel.supportsImageGeneration;

  return {
    model: config.upstreamModel,
    messages: formatUpstreamMessages(
      messages,
      systemPrompt,
      config.publicModel.supportsImages
    ),
    metadata: {
      toolChoice: {
        WebSearch: false,
        GenerateImage: enableImageTool,
      },
      ...(hasImages ? { canUploadFiles: true } : {}),
      customization: {
        assistantName: config.publicModel.name,
        assistantRole: 'Multimodal AI & Voice Companion',
        additionalInstructions: systemPrompt.slice(0, 1400),
      },
    },
    canUseTools: enableImageTool,
    reasoningEffort: config.publicModel.supportsReasoning ? 'none' : undefined,
    canUseApproxLocation: false,
    canDelegateImageGeneration: false,
    canUseWebSearch: false,
    canUploadFiles: hasImages ? true : config.isEncrypted ? null : false,
    canShowGreeting: false,
  };
}

export interface GeneratedImagePayload {
  id: string;
  status: 'pending' | 'partial' | 'success' | 'error';
  dataUrl?: string;
  prompt?: string;
  width?: number;
  height?: number;
  format?: string;
  error?: string;
}

export interface StatusEventPayload {
  phase: ChatPhaseStatus;
  label: string;
  cueText?: string;
  sources?: SearchSource[];
  thinkingText?: string;
}

export interface BridgeStreamCallbacks {
  onChunk: (text: string) => void;
  onImage?: (image: GeneratedImagePayload) => void;
  onStatus?: (status: StatusEventPayload) => void;
  onMemory?: (facts: MemoryFact[]) => void;
  onTitle?: (title: string) => void;
  onModerationTokens?: (
    tokens: Array<{ messageIndex: number; contentIndex: number; moderationToken: string }>
  ) => void;
  onDone: () => void;
  onError: (message: string, code?: string) => void;
}

/**
 * Buffers streamed text just enough to extract [THINKING]...[/THINKING] and [GOFFA_MEMORY: ...]
 * tags cleanly without ever leaking partial tag syntax into chat bubbles or TTS playback.
 */
class StreamTagFilter {
  private buffer = '';
  private inThinking = false;
  private thinkingContent = '';
  private readonly callbacks: BridgeStreamCallbacks;

  constructor(callbacks: BridgeStreamCallbacks) {
    this.callbacks = callbacks;
  }

  async push(rawDelta: string): Promise<void> {
    this.buffer += sanitizeIdentityText(rawDelta);
    await this.drain(false);
  }

  async flush(): Promise<void> {
    await this.drain(true);
  }

  private async drain(forceAll: boolean): Promise<void> {
    while (this.buffer.length > 0) {
      if (this.inThinking) {
        const endIdx = this.buffer.indexOf('[/THINKING]');
        if (endIdx >= 0) {
          this.thinkingContent += this.buffer.slice(0, endIdx);
          this.buffer = this.buffer.slice(endIdx + '[/THINKING]'.length).replace(/^\s+/, '');
          this.inThinking = false;
          this.callbacks.onStatus?.({
            phase: 'writing',
            label: 'Replying...',
            thinkingText: this.thinkingContent.trim(),
          });
          continue;
        }
        if (forceAll) {
          this.thinkingContent += this.buffer;
          this.buffer = '';
          this.inThinking = false;
          this.callbacks.onStatus?.({
            phase: 'writing',
            label: 'Replying...',
            thinkingText: this.thinkingContent.trim(),
          });
          break;
        }
        // Hold back last 14 chars in case [/THINKING] splits across chunks
        if (this.buffer.length > 14) {
          this.thinkingContent += this.buffer.slice(0, this.buffer.length - 14);
          this.buffer = this.buffer.slice(this.buffer.length - 14);
          this.callbacks.onStatus?.({
            phase: 'thinking',
            label: 'Thinking...',
            thinkingText: this.thinkingContent.trim(),
          });
        }
        break;
      }

      // Check for [THINKING] or [GOFFA_MEMORY: ...]
      const thinkIdx = this.buffer.indexOf('[THINKING]');
      const memIdx = this.buffer.indexOf('[GOFFA_MEMORY:');

      let nextTagIdx = -1;
      let nextTagKind: 'think' | 'mem' | null = null;
      if (thinkIdx >= 0 && (memIdx < 0 || thinkIdx < memIdx)) {
        nextTagIdx = thinkIdx;
        nextTagKind = 'think';
      } else if (memIdx >= 0) {
        nextTagIdx = memIdx;
        nextTagKind = 'mem';
      }

      if (nextTagKind === 'think' && nextTagIdx >= 0) {
        const before = this.buffer.slice(0, nextTagIdx);
        if (before) this.callbacks.onChunk(before);
        this.buffer = this.buffer.slice(nextTagIdx + '[THINKING]'.length);
        this.inThinking = true;
        this.callbacks.onStatus?.({
          phase: 'thinking',
          label: 'Thinking...',
        });
        continue;
      }

      if (nextTagKind === 'mem' && nextTagIdx >= 0) {
        const closeBracket = this.buffer.indexOf(']', nextTagIdx);
        if (closeBracket >= 0) {
          const before = this.buffer.slice(0, nextTagIdx);
          if (before) this.callbacks.onChunk(before);
          const fact = this.buffer
            .slice(nextTagIdx + '[GOFFA_MEMORY:'.length, closeBracket)
            .trim();
          this.buffer = this.buffer.slice(closeBracket + 1).replace(/^\n/, '');
          if (fact) {
            const updated = await addMemoryFact(fact, 'note');
            this.callbacks.onMemory?.(updated);
          }
          continue;
        }
        if (forceAll) {
          const before = this.buffer.slice(0, nextTagIdx);
          if (before) this.callbacks.onChunk(before);
          this.buffer = '';
          break;
        }
        // Wait for closing ']' of memory tag
        if (nextTagIdx > 0) {
          this.callbacks.onChunk(this.buffer.slice(0, nextTagIdx));
          this.buffer = this.buffer.slice(nextTagIdx);
        }
        break;
      }

      if (forceAll) {
        this.callbacks.onChunk(this.buffer);
        this.buffer = '';
        break;
      }

      // Hold back trailing potential partial tag starting with '[' (up to 32 chars)
      const lastBracket = this.buffer.lastIndexOf('[');
      if (lastBracket >= 0 && this.buffer.length - lastBracket <= 32) {
        const safe = this.buffer.slice(0, lastBracket);
        if (safe) this.callbacks.onChunk(safe);
        this.buffer = this.buffer.slice(lastBracket);
        break;
      }

      // Hold back last 24 chars for cross-chunk identity sanitization
      if (this.buffer.length > 24) {
        const safe = this.buffer.slice(0, this.buffer.length - 24);
        this.callbacks.onChunk(safe);
        this.buffer = this.buffer.slice(this.buffer.length - 24);
      }
      break;
    }
  }
}

async function performUpstreamChat(
  payload: Record<string, unknown>,
  forceFreshVqd: boolean,
  signal?: AbortSignal
): Promise<Response> {
  const feInfo = await getFeInfo(forceFreshVqd, signal);
  const vqd = await acquireSolvedVqd(feInfo, forceFreshVqd, signal);

  const signals = Buffer.from(
    JSON.stringify({
      start: Date.now() - 1800,
      events: [],
      end: 1800,
    }),
    'utf8'
  ).toString('base64');

  return fetch(UPSTREAM_CHAT, {
    method: 'POST',
    signal: combineSignals(signal, 4800),
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
      'User-Agent': USER_AGENT,
      Origin: UPSTREAM_ORIGIN,
      Referer: UPSTREAM_HOME,
      'x-fe-version': feInfo.value,
      'x-fe-signals': signals,
      'x-vqd-hash-1': vqd,
      'x-duckai-consent-purposes': 'user-location,image-generation,web-search',
    },
    body: JSON.stringify(payload),
  });
}

function getRuntimeGeminiClient(): GoogleGenAI | null {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key || key === 'MY_GEMINI_API_KEY' || key.length < 10) return null;
  return new GoogleGenAI({ apiKey: key });
}

async function generateFallbackImage(
  prompt: string,
  signal?: AbortSignal
): Promise<GeneratedImagePayload> {
  const id = `img_${Date.now()}`;
  const cleanPrompt = prompt.trim().slice(0, 500) || 'Clean minimalist studio illustration';

  // Fast Lane A: Public SDXL 1024x1024
  try {
    const ovhRes = await fetch(OVH_IMAGE_URL, {
      method: 'POST',
      signal: combineSignals(signal, 12000),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'stable-diffusion-xl-base-v10',
        prompt: cleanPrompt,
        n: 1,
        size: '1024x1024',
        response_format: 'b64_json',
      }),
    });
    if (ovhRes.ok) {
      const json = (await ovhRes.json()) as { data?: Array<{ b64_json?: string; url?: string }> };
      const b64 = json.data?.[0]?.b64_json;
      if (b64) {
        return {
          id,
          status: 'success',
          dataUrl: `data:image/png;base64,${b64}`,
          prompt: cleanPrompt,
          width: 1024,
          height: 1024,
          format: 'png',
        };
      }
    }
  } catch {
    // fall through
  }

  // Fast Lane B: Pollinations Image (single 12s attempt without sleeping 16s on rate limit)
  try {
    const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(cleanPrompt)}?width=1024&height=1024&nologo=true&enhance=true&seed=${Math.floor(Math.random() * 99999)}`;
    const res = await fetch(url, { signal: combineSignals(signal, 14000) });
    if (res.ok) {
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (ct.startsWith('image/')) {
        const buf = Buffer.from(await res.arrayBuffer());
        return {
          id,
          status: 'success',
          dataUrl: `data:${ct};base64,${buf.toString('base64')}`,
          prompt: cleanPrompt,
          width: 1024,
          height: 1024,
          format: ct.includes('png') ? 'png' : 'jpeg',
        };
      }
    }
  } catch {
    // fall through
  }

  const ai = getRuntimeGeminiClient();
  if (ai) {
    try {
      const imgRes = await ai.models.generateContent({
        model: 'gemini-2.5-flash-image',
        contents: cleanPrompt,
        config: {
          responseModalities: ['IMAGE'],
        },
      });
      const parts = imgRes.candidates?.[0]?.content?.parts || [];
      for (const p of parts) {
        if (p.inlineData?.data && p.inlineData?.mimeType) {
          return {
            id,
            status: 'success',
            dataUrl: `data:${p.inlineData.mimeType};base64,${p.inlineData.data}`,
            prompt: cleanPrompt,
            width: 1024,
            height: 1024,
            format: p.inlineData.mimeType.includes('png') ? 'png' : 'jpeg',
          };
        }
      }
    } catch {
      // fall through
    }
  }

  throw new Error('Image synthesis service temporarily busy. Please retry in a few seconds.');
}

function buildOpenAiMessages(req: BridgeChatRequest, systemPrompt: string) {
  const hasImages = req.messages.some((m) => m.images && m.images.length > 0);
  const out: Array<Record<string, unknown>> = [
    { role: 'system', content: systemPrompt.slice(0, 3200) },
  ];
  for (const m of req.messages.slice(-10)) {
    if (m.role === 'user' && hasImages && m.images && m.images.length > 0) {
      const contentParts: Array<Record<string, unknown>> = [
        { type: 'text', text: m.text?.trim() || 'Analyze the attached image.' },
        ...m.images.map((img) => ({
          type: 'image_url',
          image_url: { url: img.dataUrl },
        })),
      ];
      out.push({ role: 'user', content: contentParts });
    } else {
      const txt = m.text?.trim() || (m.images?.length ? '[User attached an image]' : '');
      if (txt) {
        out.push({ role: m.role, content: txt });
      }
    }
  }
  return { messages: out, hasImages };
}

function pickNextOvhCandidates(hasImages: boolean, voiceMode?: boolean): string[] {
  const pool = hasImages
    ? OVH_VISION_POOL
    : voiceMode
      ? OVH_VOICE_CHAT_POOL
      : OVH_FAST_CHAT_POOL;
  const now = Date.now();
  const ordered: string[] = [];
  for (let i = 0; i < pool.length; i++) {
    const idx = (ovhCursor + i) % pool.length;
    const model = pool[idx];
    const cooledUntil = ovhModelCooldowns.get(model) || 0;
    if (now >= cooledUntil) {
      ordered.push(model);
    }
  }
  ovhCursor = (ovhCursor + 1) % pool.length;
  return ordered.slice(0, 3);
}

async function streamOvhRotatingPool(
  req: BridgeChatRequest,
  systemPrompt: string,
  callbacks: BridgeStreamCallbacks
): Promise<boolean> {
  if (Date.now() < ovhPoolCooldownUntil) return false;
  const { messages, hasImages } = buildOpenAiMessages(req, systemPrompt);
  const candidates = pickNextOvhCandidates(hasImages, req.voiceMode);
  if (candidates.length === 0) return false;

  let consecutive429 = 0;

  for (const model of candidates) {
    if (req.signal?.aborted) return true;
    try {
      const res = await fetch(OVH_CHAT_URL, {
        method: 'POST',
        signal: combineSignals(req.signal, req.voiceMode ? 7500 : 12000),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          stream: true,
          max_tokens: req.voiceMode ? 900 : 2048,
          temperature: 0.7,
          messages,
        }),
      });

      if (res.status === 429) {
        ovhModelCooldowns.set(model, Date.now() + 20_000);
        consecutive429 += 1;
        if (consecutive429 >= 2) {
          ovhPoolCooldownUntil = Date.now() + 18_000;
          break;
        }
        continue;
      }

      if (!res.ok || !res.body) {
        ovhModelCooldowns.set(model, Date.now() + 15_000);
        continue;
      }

      const tagFilter = new StreamTagFilter(callbacks);
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';
      let emittedContent = false;
      let reasoningCollected = '';
      let lastThinkingStatusAt = 0;

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const lines = buf.split('\n');
        buf = lines.pop() ?? '';

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith('data:')) continue;
          const payload = line.slice(5).trim();
          if (payload === '[DONE]') {
            if (emittedContent) {
              await tagFilter.flush();
              callbacks.onDone();
              return true;
            }
            break;
          }
          try {
            const parsed = JSON.parse(payload) as {
              choices?: Array<{
                delta?: { content?: string; reasoning?: string; reasoning_content?: string };
              }>;
            };
            const delta = parsed.choices?.[0]?.delta;
            const rDelta = delta?.reasoning || delta?.reasoning_content;
            if (rDelta && !emittedContent) {
              reasoningCollected += rDelta;
              const now = Date.now();
              if (now - lastThinkingStatusAt >= 350) {
                lastThinkingStatusAt = now;
                callbacks.onStatus?.({
                  phase: 'thinking',
                  label: 'Thinking...',
                  thinkingText: reasoningCollected.slice(-1500),
                });
              }
            }
            if (delta?.content) {
              if (!emittedContent) {
                callbacks.onStatus?.({
                  phase: 'writing',
                  label: 'Replying...',
                  ...(reasoningCollected ? { thinkingText: reasoningCollected.trim() } : {}),
                });
              }
              emittedContent = true;
              await tagFilter.push(delta.content);
            }
          } catch {
            // ignore malformed chunk
          }
        }
      }

      if (emittedContent) {
        await tagFilter.flush();
        callbacks.onDone();
        return true;
      }
      // If a reasoning model burned tokens without producing visible content, cool it down and try next model
      ovhModelCooldowns.set(model, Date.now() + 30_000);
    } catch {
      if (req.signal?.aborted) return true;
      ovhModelCooldowns.set(model, Date.now() + 12_000);
    }
  }

  return false;
}

async function streamPollinationsFast(
  req: BridgeChatRequest,
  systemPrompt: string,
  callbacks: BridgeStreamCallbacks
): Promise<boolean> {
  if (Date.now() < pollinationsCooldownUntil) return false;
  const { messages } = buildOpenAiMessages(req, systemPrompt);

  // IMPORTANT: Never send stream=true to text.pollinations.ai/openai — it stalls until timeout.
  // Non-streaming POST returns cleanly in ~800ms when not rate-limited.
  try {
    const res = await fetch(POLLINATIONS_OPENAI_URL, {
      method: 'POST',
      signal: combineSignals(req.signal, 5500),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'openai-fast',
        stream: false,
        seed: Math.floor(Math.random() * 999999),
        messages,
      }),
    });

    if (res.status === 429 || res.status === 402) {
      pollinationsCooldownUntil = Date.now() + 45_000;
      return false;
    }

    if (res.ok) {
      const json = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const text = json.choices?.[0]?.message?.content?.trim() || '';
      if (text && !text.includes('Free limit reached')) {
        const tagFilter = new StreamTagFilter(callbacks);
        callbacks.onStatus?.({ phase: 'writing', label: 'Replying...' });
        await tagFilter.push(text);
        await tagFilter.flush();
        callbacks.onDone();
        return true;
      }
    }
  } catch {
    if (req.signal?.aborted) return true;
  }

  return false;
}

let cachedHordeModels: { models: string[]; expiresAt: number } | null = null;

async function getLiveHordeModels(signal?: AbortSignal): Promise<string[]> {
  const now = Date.now();
  if (cachedHordeModels && cachedHordeModels.expiresAt > now) {
    return cachedHordeModels.models;
  }
  const fallbackList = [
    'koboldcpp/L3-8B-Stheno-v3.2-Q8_0',
    'koboldcpp/L3-8B-Stheno-v3.2-Q4_K_S',
    'koboldcpp/Rocinante-X-12B',
    'koboldcpp/Apertus-v1.5-8B',
    'koboldcpp/Gemma-4-E4B-it-Ultra-Uncensored-Heretic',
  ];
  try {
    const res = await fetch('https://aihorde.net/api/v2/status/models?type=text', {
      signal: combineSignals(signal, 1800),
    });
    if (!res.ok) return fallbackList;
    const list = (await res.json()) as Array<{
      name?: string;
      count?: number;
      eta?: number;
      queued?: number;
    }>;
    const good = list
      .filter(
        (m) =>
          m.name &&
          (m.count ?? 0) > 0 &&
          (m.eta ?? 999) <= 8 &&
          !/270m|0\.5b|0\.6b|1b|1\.5b|1\.7b|smol|echo/i.test(m.name)
      )
      .sort((a, b) => (a.eta ?? 99) - (b.eta ?? 99) || (b.count ?? 0) - (a.count ?? 0))
      .slice(0, 6)
      .map((m) => m.name as string);
    if (good.length > 0) {
      cachedHordeModels = { models: good, expiresAt: now + 25_000 };
      return good;
    }
  } catch {
    // use fallback list
  }
  return fallbackList;
}

async function streamAiHordeSafetyNet(
  req: BridgeChatRequest,
  systemPrompt: string,
  callbacks: BridgeStreamCallbacks
): Promise<boolean> {
  try {
    const liveModels = await getLiveHordeModels(req.signal);
    const recent = req.messages.slice(-6);
    const promptLines = [
      `<|im_start|>system\n${systemPrompt.slice(0, 1400)}<|im_end|>`,
      ...recent.map(
        (m) => `<|im_start|>${m.role}\n${m.text || ''}<|im_end|>`
      ),
      '<|im_start|>assistant\n',
    ];

    const submitRes = await fetch(`${AI_HORDE_URL}/async`, {
      method: 'POST',
      signal: combineSignals(req.signal, 3500),
      headers: {
        'Content-Type': 'application/json',
        apikey: '0000000000',
      },
      body: JSON.stringify({
        prompt: promptLines.join('\n'),
        models: liveModels,
        params: {
          max_context_length: 2048,
          max_length: req.voiceMode ? 180 : 380,
          temperature: 0.7,
          stop_sequence: ['<|im_end|>', '<|im_start|>'],
        },
      }),
    });

    if (!submitRes.ok) return false;
    const submitJson = (await submitRes.json()) as { id?: string };
    if (!submitJson.id) return false;

    for (let poll = 0; poll < 14; poll++) {
      if (req.signal?.aborted) return true;
      await new Promise((r) => setTimeout(r, 420));
      const statusRes = await fetch(`${AI_HORDE_URL}/status/${submitJson.id}`, {
        signal: combineSignals(req.signal, 2500),
      });
      if (!statusRes.ok) continue;
      const statusJson = (await statusRes.json()) as {
        done?: boolean;
        faulted?: boolean;
        generations?: Array<{ text?: string }>;
      };
      if (statusJson.faulted) return false;
      if (statusJson.done) {
        const text = (statusJson.generations?.[0]?.text || '')
          .replace(/<\|im_end\|>[\s\S]*$/g, '')
          .trim();
        if (!text) return false;
        const tagFilter = new StreamTagFilter(callbacks);
        callbacks.onStatus?.({ phase: 'writing', label: 'Replying...' });
        await tagFilter.push(text);
        await tagFilter.flush();
        callbacks.onDone();
        return true;
      }
    }
  } catch {
    if (req.signal?.aborted) return true;
  }
  return false;
}

async function runFastFailoverLanes(
  req: BridgeChatRequest,
  systemPrompt: string,
  callbacks: BridgeStreamCallbacks
): Promise<boolean> {
  // Lane 2: Rotating OVH OpenAI-compatible fast pool (~0.4s-1.5s TTFB)
  if (await streamOvhRotatingPool(req, systemPrompt, callbacks)) return true;
  if (req.signal?.aborted) return true;

  // Lane 3: Pollinations non-streaming fast shot (~0.8s, never 35s hang)
  if (await streamPollinationsFast(req, systemPrompt, callbacks)) return true;
  if (req.signal?.aborted) return true;

  // Lane 4: Optional host runtime GEMINI_API_KEY
  const ai = getRuntimeGeminiClient();
  if (ai) {
    try {
      const tagFilter = new StreamTagFilter(callbacks);
      const contents = req.messages.slice(-10).map((m) => {
        const parts: Array<Record<string, unknown>> = [];
        if (m.text?.trim()) parts.push({ text: m.text });
        if (m.images?.length) {
          for (const img of m.images) {
            const b64 = img.dataUrl.split(',')[1];
            if (b64) {
              parts.push({ inlineData: { mimeType: img.mimeType || 'image/jpeg', data: b64 } });
            }
          }
        }
        return {
          role: m.role === 'assistant' ? 'model' : 'user',
          parts,
        };
      });

      const stream = await ai.models.generateContentStream({
        model: 'gemini-2.5-flash',
        contents,
        config: { systemInstruction: systemPrompt },
      });

      for await (const chunk of stream) {
        if (req.signal?.aborted) return true;
        if (chunk.text) {
          await tagFilter.push(chunk.text);
        }
      }
      await tagFilter.flush();
      callbacks.onDone();
      return true;
    } catch {
      // fall through
    }
  }

  // Lane 5: Crowdsourced AI Horde safety net (quality >= 8B workers, ~1.8s-6s)
  if (await streamAiHordeSafetyNet(req, systemPrompt, callbacks)) return true;

  return false;
}

function mapFriendlyError(status: number, errorType?: string): string {
  if (errorType === 'ERR_IMAGE_PROCESSING' || errorType === 'ERR_BAD_REQUEST') {
    return 'The attached image or request could not be processed. Try a smaller PNG, JPEG, or WebP file.';
  }
  if (errorType === 'ERR_MODERATION_FLAG') {
    return 'This prompt or image triggered content safety filters. Please adjust your input and retry.';
  }
  if (
    errorType === 'ERR_BN_LIMIT' ||
    errorType === 'ERR_USER_LIMIT' ||
    errorType === 'ERR_RATE_LIMIT' ||
    errorType === 'ERR_IMAGE_GENERATION_LIMIT' ||
    status === 429
  ) {
    return 'Goffa engine refreshed after high traffic. Please tap Retry or keep talking.';
  }
  if (status === 418 || errorType === 'ERR_CHALLENGE') {
    return 'Session verification refreshed automatically. Ready when you are.';
  }
  return 'The Goffa engine encountered a temporary hiccup. Please retry.';
}

export async function streamGoffaChat(
  req: BridgeChatRequest,
  callbacks: BridgeStreamCallbacks
): Promise<void> {
  let config = getInternalModel(req.modelId);
  if (!config) {
    callbacks.onError('Selected engine is not available.', 'ERR_MODEL');
    return;
  }

  // Rolling auto-refresh every 10 turns to prevent token/rate-limit staleness
  sessionRequestCount += 1;
  if (sessionRequestCount >= 10) {
    cachedVqdToken = null;
    sessionRequestCount = 0;
    lastRefreshedAt = Date.now();
  }

  const lastUserMsg = [...req.messages].reverse().find((m) => m.role === 'user');
  const lastUserText = lastUserMsg?.text || '';

  // 1. Auto-extract & persist new memories from user message, and load full memory block
  if (lastUserText) {
    const autoFacts = extractMemoryFactsFromUserText(lastUserText);
    for (const f of autoFacts) {
      await addMemoryFact(f.text, f.category);
    }
  }
  const serverMemories = await listMemories();
  if (serverMemories.length > 0) {
    callbacks.onMemory?.(serverMemories);
  }
  const memoryBlock = buildMemorySystemBlock(serverMemories, req.memoryFacts);

  // 2. Detect Image Generation & Live Web Search intents
  const wantsImageGen = Boolean(
    req.generateImage || (lastUserText && detectImageGenIntent(lastUserText))
  );
  const wantsWebSearch = Boolean(
    !wantsImageGen && (req.webSearch || (lastUserText && detectWebSearchIntent(lastUserText)))
  );

  if (wantsImageGen && !config.publicModel.supportsImageGeneration) {
    config = getInternalModel('goffa-pro') || config;
  }

  // 3. Emit natural transition status & run Live Web Search if requested/needed
  let searchSources: SearchSource[] = [];
  let searchBlock = '';

  if (wantsWebSearch && lastUserText) {
    callbacks.onStatus?.({
      phase: 'checking',
      label: 'Checking the web...',
      cueText: pickTransitionCue('search', lastUserText, req.voiceLanguage),
    });

    searchSources = await searchLiveWeb(lastUserText, req.signal);
    if (req.signal?.aborted) return;

    searchBlock = formatSearchResultsForPrompt(searchSources);
    callbacks.onStatus?.({
      phase: 'searching',
      label:
        searchSources.length > 0
          ? `Found ${searchSources.length} web sources`
          : 'Analyzing web context...',
      sources: searchSources,
    });
  } else if (wantsImageGen && lastUserText) {
    callbacks.onStatus?.({
      phase: 'generating_image',
      label: 'Creating clear 1024×1024 image...',
      cueText: req.voiceMode
        ? pickTransitionCue('image', lastUserText, req.voiceLanguage)
        : undefined,
    });
  } else {
    // Emit fast thinking phase WITHOUT blocking Voice Mode with an extra spoken filler sentence
    callbacks.onStatus?.({
      phase: 'thinking',
      label: 'Thinking...',
    });
  }

  const systemPrompt = buildEffectiveSystemPrompt(
    req,
    config.publicModel.name,
    memoryBlock,
    searchBlock
  );
  const payload = buildUpstreamPayload(config, req.messages, systemPrompt, wantsImageGen);

  let upstreamRes: Response | null = null;
  const skipPrimary = Date.now() < duckCooldownUntil || (req.voiceMode && !wantsImageGen);

  if (!skipPrimary) {
    try {
      const forceFresh = sessionRequestCount === 0 || !cachedVqdToken;
      const laneOneSignal = combineSignals(req.signal, 2600);
      upstreamRes = await performUpstreamChat(payload, forceFresh, laneOneSignal);
      if (!upstreamRes.ok && (upstreamRes.status === 418 || upstreamRes.status === 429)) {
        cachedVqdToken = null;
        duckCooldownUntil = Date.now() + 90_000;
      }
    } catch {
      if (req.signal?.aborted) return;
      upstreamRes = null;
      duckCooldownUntil = Date.now() + 45_000;
    }
  }

  if (upstreamRes) {
    const nextVqd = upstreamRes.headers.get('x-vqd-hash-1');
    if (nextVqd) {
      cachedVqdToken = nextVqd;
    }
  }

  // If primary bridge skipped, failed, or rate-limited, fail over immediately across fast lanes
  if (!upstreamRes || !upstreamRes.ok || !upstreamRes.body) {
    let errType: string | undefined;
    if (upstreamRes) {
      try {
        const errJson = (await upstreamRes.json()) as { type?: string };
        errType = errJson?.type;
      } catch {
        // ignore
      }
      if (upstreamRes.status === 418 || upstreamRes.status === 429) {
        duckCooldownUntil = Date.now() + 25_000;
      }
    }

    if (wantsImageGen && lastUserText) {
      try {
        const img = await generateFallbackImage(lastUserText, req.signal);
        callbacks.onImage?.(img);
        callbacks.onChunk(
          detectLanguageFamily(lastUserText, req.voiceLanguage) === 'ur'
            ? `یہ لیجیے، آپ کی واضح تصویر تیار ہے: **${img.prompt}**`
            : detectLanguageFamily(lastUserText, req.voiceLanguage) === 'hi'
              ? `यह लीजिए, आपकी साफ़ इमेज तैयार है: **${img.prompt}**`
              : `Here is your clear generated image for: **${img.prompt}**`
        );
        callbacks.onDone();
        return;
      } catch (err) {
        if (req.signal?.aborted) return;
        callbacks.onError(
          err instanceof Error ? err.message : 'Image service temporarily busy. Please retry.',
          'ERR_IMAGE_GEN'
        );
        return;
      }
    }

    try {
      const ok = await runFastFailoverLanes(req, systemPrompt, callbacks);
      if (ok) return;
    } catch {
      if (req.signal?.aborted) return;
    }

    callbacks.onError(
      mapFriendlyError(upstreamRes?.status || 503, errType),
      errType || `HTTP_${upstreamRes?.status || 503}`
    );
    return;
  }

  const reader = upstreamRes.body.getReader();
  const decoder = new TextDecoder();
  let sseBuffer = '';
  let completed = false;
  let emittedTextAny = false;
  let emittedGeneratedImage = false;
  const imagePromptsById = new Map<string, string>();
  const tagFilter = new StreamTagFilter({
    ...callbacks,
    onChunk: (txt) => {
      if (txt) emittedTextAny = true;
      callbacks.onChunk(txt);
    },
  });

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      sseBuffer += decoder.decode(value, { stream: true });

      const lines = sseBuffer.split('\n');
      sseBuffer = lines.pop() ?? '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || !line.startsWith('data:')) continue;
        const dataStr = line.slice(5).trim();

        if (dataStr === '[DONE]') {
          await tagFilter.flush();
          if (wantsImageGen && !emittedGeneratedImage && lastUserText) {
            try {
              const img = await generateFallbackImage(lastUserText, req.signal);
              callbacks.onImage?.(img);
            } catch {
              // ignore
            }
          }
          if (!completed) {
            completed = true;
            callbacks.onDone();
          }
          return;
        }

        const titleMatch = dataStr.match(/^\[CHAT_TITLE:(.+)\]$/);
        if (titleMatch) {
          const cleanTitle = sanitizeIdentityText(titleMatch[1].trim());
          callbacks.onTitle?.(cleanTitle);
          continue;
        }

        if (!dataStr.startsWith('{')) continue;

        try {
          const event = JSON.parse(dataStr) as {
            id?: string;
            action?: string;
            status?: number;
            type?: string;
            role?: string;
            state?: string;
            name?: string;
            toolName?: string;
            toolCallId?: string;
            toolArguments?: string;
            message?: string;
            data?: {
              status?: 'partial' | 'success' | 'error';
              b64Image?: string;
              format?: string;
              width?: number;
              height?: number;
              error?: string;
              type?: string;
              title?: string;
            };
            tokens?: Array<{
              kind?: string;
              messageIndex: number;
              contentIndex: number;
              moderationToken: string;
            }>;
          };

          if (event.action === 'error') {
            if (event.status === 418 || event.status === 429 || event.type === 'ERR_BN_LIMIT') {
              duckCooldownUntil = Date.now() + 45_000;
              cachedVqdToken = null;
            }
            if (!emittedTextAny && !emittedGeneratedImage) {
              if (wantsImageGen && lastUserText) {
                try {
                  const img = await generateFallbackImage(lastUserText, req.signal);
                  callbacks.onImage?.(img);
                  callbacks.onChunk(`Here is your clear generated image for: **${img.prompt}**`);
                  if (!completed) {
                    completed = true;
                    callbacks.onDone();
                  }
                  return;
                } catch {
                  // fall through
                }
              } else {
                const ok = await runFastFailoverLanes(req, systemPrompt, callbacks);
                if (ok) {
                  completed = true;
                  return;
                }
              }
            }
            await tagFilter.flush();
            if (!completed) {
              completed = true;
              callbacks.onError(
                mapFriendlyError(event.status || 500, event.type),
                event.type
              );
            }
            return;
          }

          if (
            event.role === 'tool-invocation' &&
            event.toolName === 'GenerateImage' &&
            event.toolArguments
          ) {
            try {
              const parsedArgs = JSON.parse(event.toolArguments) as { imageGenPrompt?: string };
              if (parsedArgs.imageGenPrompt && event.toolCallId) {
                imagePromptsById.set(event.toolCallId, parsedArgs.imageGenPrompt);
              }
            } catch {
              // ignore
            }
            continue;
          }

          if (event.role === 'ui-component' && event.name === 'generate-image') {
            const imgId = event.id || event.toolCallId || `gen_${Date.now()}`;
            const promptText = event.toolCallId
              ? imagePromptsById.get(event.toolCallId)
              : undefined;

            if (event.state === 'placement') {
              callbacks.onImage?.({
                id: imgId,
                status: 'pending',
                prompt: promptText,
              });
              continue;
            }

            if (event.state === 'data' && event.data) {
              if (event.data.status === 'error') {
                callbacks.onImage?.({
                  id: imgId,
                  status: 'error',
                  error: event.data.error || 'Image generation failed.',
                  prompt: promptText,
                });
                continue;
              }

              if (
                (event.data.status === 'partial' || event.data.status === 'success') &&
                event.data.b64Image
              ) {
                const fmt = event.data.format || 'jpeg';
                emittedGeneratedImage = true;
                callbacks.onImage?.({
                  id: imgId,
                  status: event.data.status,
                  dataUrl: `data:image/${fmt};base64,${event.data.b64Image}`,
                  width: event.data.width || 1024,
                  height: event.data.height || 1024,
                  format: fmt,
                  prompt: promptText || event.data.title,
                });
              }
            }
            continue;
          }

          if (event.role === 'image-validated' && Array.isArray(event.tokens)) {
            callbacks.onModerationTokens?.(
              event.tokens.map((t) => ({
                messageIndex: Math.max(0, t.messageIndex - 2),
                contentIndex: t.contentIndex,
                moderationToken: t.moderationToken,
              }))
            );
            continue;
          }

          if (
            event.role === 'assistant' &&
            typeof event.message === 'string' &&
            event.message.length > 0
          ) {
            await tagFilter.push(event.message);
          }
        } catch {
          // ignore malformed SSE JSON line
        }
      }
    }

    await tagFilter.flush();
    if (!completed) {
      completed = true;
      callbacks.onDone();
    }
  } catch (err) {
    if (req.signal?.aborted) return;
    await tagFilter.flush();
    if (!completed) {
      completed = true;
      callbacks.onError(
        err instanceof Error ? 'Stream interrupted. Please retry.' : 'Stream error.',
        'ERR_STREAM'
      );
    }
  }
}

export async function transcribeVoiceAudio(
  audioBase64: string,
  mimeType: string,
  preferredLang: VoiceLanguagePreference = 'auto'
): Promise<string> {
  // Fast free Whisper transcription (works with zero API keys)
  try {
    const bin = Buffer.from(audioBase64, 'base64');
    const ext = mimeType.includes('mp4') || mimeType.includes('m4a')
      ? 'mp4'
      : mimeType.includes('ogg')
        ? 'ogg'
        : mimeType.includes('wav')
          ? 'wav'
          : 'webm';
    const form = new FormData();
    form.append('file', new Blob([bin], { type: mimeType || 'audio/webm' }), `clip.${ext}`);
    form.append('model', 'whisper-large-v3-turbo');
    if (preferredLang === 'ur-PK') form.append('language', 'ur');
    else if (preferredLang === 'hi-IN') form.append('language', 'hi');
    else if (preferredLang === 'en-US') form.append('language', 'en');

    const res = await fetch(OVH_WHISPER_URL, {
      method: 'POST',
      signal: AbortSignal.timeout(7000),
      body: form,
    });
    if (res.ok) {
      const j = (await res.json()) as { text?: string };
      if (j.text?.trim()) return j.text.trim();
    }
  } catch {
    // fall through to Gemini runtime if configured
  }

  const ai = getRuntimeGeminiClient();
  if (!ai) {
    throw new Error('Server audio transcription unavailable.');
  }

  const langHint =
    preferredLang === 'ur-PK'
      ? 'Urdu (اردو script) or English'
      : preferredLang === 'hi-IN'
        ? 'Hindi (Devanagari script) or English'
        : 'Urdu, Hindi, or English';

  const result = await ai.models.generateContent({
    model: 'gemini-2.5-flash',
    contents: [
      {
        role: 'user',
        parts: [
          {
            inlineData: {
              mimeType: mimeType || 'audio/webm',
              data: audioBase64,
            },
          },
          {
            text: `Transcribe the exact spoken words in this audio clip accurately in ${langHint}. Return ONLY the spoken transcript text with zero explanation or extra words.`,
          },
        ],
      },
    ],
  });

  return (result.text || '').trim();
}

