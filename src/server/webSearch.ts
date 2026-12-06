import type { SearchSource } from '../types/chat.ts';

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n) || 32));
}

function stripHtmlToPlainText(raw: string): string {
  if (!raw) return '';
  return decodeHtmlEntities(raw)
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function safeHttpUrl(rawUrl: string): { url: string; domain: string } | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    const domain = parsed.hostname.replace(/^www\./i, '');
    if (!domain) return null;
    return { url: parsed.toString(), domain };
  } catch {
    return null;
  }
}

function buildFaviconUrl(domain: string): string {
  return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=32`;
}

export function detectWebSearchIntent(text: string): boolean {
  const clean = text.trim();
  if (!clean || clean.length < 4) return false;
  const explicitSearchRe =
    /\b(search(\s+the)?\s+web|web\s+search|look\s+up|search\s+online|google\s+this|check\s+online|find\s+latest)\b|سرچ|تلاش|انٹرنیٹ|ویب\s*سرچ|सर्च|खोजो|इंटरनेट/i;
  if (explicitSearchRe.test(clean)) return true;

  const isCodeOrImage =
    /\b(goffa-file|goffa-exec|generate\s+(an?\s+)?image|create\s+(an?\s+)?image|draw\s+|write\s+(a\s+)?(function|script|code|app))\b/i.test(
      clean
    );
  if (isCodeOrImage) return false;

  const liveQueryRe =
    /\b(latest|today|tonight|yesterday|currently|live\s+score|weather|forecast|temperature|news|headlines|price\s+of|stock\s+price|exchange\s+rate|bitcoin|btc|gold\s+rate|who\s+won|winner\s+of|release\s+date)\b|آج\s|تازہ|خبریں|خبر|موسم|قیمت|ریٹ|میچ|اسکور|کون\s+جیتا|आज\s|ताज़ा|ताजा|खबर|समाचार|मौसम|कीमत|भाव|मैच|स्कोर|कौन\s+जीता|aaj\s+ka|khabar|mausam/i;

  return liveQueryRe.test(clean);
}

async function fetchWeatherIfApplicable(
  query: string,
  signal?: AbortSignal
): Promise<SearchSource[]> {
  const isWeather = /\b(weather|forecast|temperature)\b|موسم|درجہ\s*حرارت|मौसम|तापमान|mausam/i.test(
    query
  );
  if (!isWeather) return [];

  // Extract likely city/place name cleanly
  const cleaned = query
    .replace(
      /\b(what\s+is\s+the|check|tell\s+me|weather|forecast|temperature|today|now|right\s+now|in|of|for)\b|آج|کا|کی|کے|موسم|بتاؤ|بتائیں|چیک|کیسا|ہے|आज|मौसम|बताओ|कैसा|है/gi,
      ' '
    )
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);

  if (!cleaned) return [];

  try {
    const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(cleaned)}&count=1&language=en&format=json`;
    const geoRes = await fetch(geoUrl, {
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(1800)]) : AbortSignal.timeout(1800),
    });
    if (!geoRes.ok) return [];
    const geoJson = (await geoRes.json()) as {
      results?: Array<{
        name: string;
        country?: string;
        latitude: number;
        longitude: number;
      }>;
    };
    const loc = geoJson.results?.[0];
    if (!loc) return [];

    const fcUrl = `https://api.open-meteo.com/v1/forecast?latitude=${loc.latitude}&longitude=${loc.longitude}&current=temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code&daily=temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=1`;
    const fcRes = await fetch(fcUrl, {
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(1800)]) : AbortSignal.timeout(1800),
    });
    if (!fcRes.ok) return [];
    const fcJson = (await fcRes.json()) as {
      current?: {
        temperature_2m?: number;
        relative_humidity_2m?: number;
        wind_speed_10m?: number;
      };
      daily?: {
        temperature_2m_max?: number[];
        temperature_2m_min?: number[];
      };
    };

    const temp = fcJson.current?.temperature_2m;
    if (typeof temp !== 'number') return [];
    const humidity = fcJson.current?.relative_humidity_2m;
    const wind = fcJson.current?.wind_speed_10m;
    const maxT = fcJson.daily?.temperature_2m_max?.[0];
    const minT = fcJson.daily?.temperature_2m_min?.[0];

    const summary = `Current temperature in ${loc.name}${loc.country ? `, ${loc.country}` : ''}: ${temp}°C (High ${maxT ?? temp}°C / Low ${minT ?? temp}°C), Humidity ${humidity ?? '--'}%, Wind ${wind ?? '--'} km/h.`;

    return [
      {
        title: `Live Weather — ${loc.name}${loc.country ? `, ${loc.country}` : ''}`,
        url: 'https://open-meteo.com/',
        domain: 'open-meteo.com',
        snippet: summary,
        faviconUrl: buildFaviconUrl('open-meteo.com'),
      },
    ];
  } catch {
    return [];
  }
}

async function fetchNewsRss(query: string, signal?: AbortSignal): Promise<SearchSource[]> {
  const isHindi = /[\u0900-\u097F]/.test(query);
  const isUrdu = /[\u0600-\u06FF\u0750-\u077F]/.test(query);
  const params = isHindi
    ? 'hl=hi&gl=IN&ceid=IN:hi'
    : isUrdu
      ? 'hl=en-PK&gl=PK&ceid=PK:en'
      : 'hl=en-US&gl=US&ceid=US:en';

  try {
    const url = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&${params}`;
    const res = await fetch(url, {
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(2100)]) : AbortSignal.timeout(2100),
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/rss+xml, application/xml, text/xml',
      },
    });
    if (!res.ok) return [];
    const xml = await res.text();
    const out: SearchSource[] = [];
    const itemRe = /<item>([\s\S]*?)<\/item>/gi;
    let itemMatch: RegExpExecArray | null;
    while ((itemMatch = itemRe.exec(xml)) !== null) {
      const chunk = itemMatch[1];
      const title = stripHtmlToPlainText(chunk.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || '');
      const linkRaw = decodeHtmlEntities(chunk.match(/<link>([\s\S]*?)<\/link>/i)?.[1] || '').trim();
      const pubDate = stripHtmlToPlainText(chunk.match(/<pubDate>([\s\S]*?)<\/pubDate>/i)?.[1] || '');
      const sourceUrlRaw = decodeHtmlEntities(chunk.match(/<source[^>]*url=["']([^"']+)["']/i)?.[1] || '') || linkRaw;
      const parsedLink = safeHttpUrl(linkRaw);
      const parsedSource = safeHttpUrl(sourceUrlRaw) || parsedLink;
      if (!parsedLink || !parsedSource || !title) continue;
      out.push({
        title: title.slice(0, 140),
        url: parsedLink.url,
        domain: parsedSource.domain,
        snippet: pubDate ? `Published ${pubDate}` : 'Live news report',
        faviconUrl: buildFaviconUrl(parsedSource.domain),
      });
      if (out.length >= 4) break;
    }
    return out;
  } catch {
    return [];
  }
}

async function fetchInstantAnswer(query: string, signal?: AbortSignal): Promise<SearchSource[]> {
  try {
    const url = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`;
    const res = await fetch(url, {
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(1900)]) : AbortSignal.timeout(1900),
      headers: { 'User-Agent': 'GoffaStudio/1.0', Accept: 'application/json' },
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      Heading?: string;
      Abstract?: string;
      AbstractURL?: string;
      RelatedTopics?: Array<{ Text?: string; FirstURL?: string }>;
    };
    const out: SearchSource[] = [];
    if (data.Abstract && data.AbstractURL) {
      const parsed = safeHttpUrl(data.AbstractURL);
      if (parsed) {
        out.push({
          title: (data.Heading || query).slice(0, 140),
          url: parsed.url,
          domain: parsed.domain,
          snippet: data.Abstract.slice(0, 260),
          faviconUrl: buildFaviconUrl(parsed.domain),
        });
      }
    }
    for (const rel of data.RelatedTopics || []) {
      if (out.length >= 3) break;
      if (rel.Text && rel.FirstURL) {
        const parsed = safeHttpUrl(rel.FirstURL);
        if (parsed) {
          out.push({
            title: rel.Text.slice(0, 100),
            url: parsed.url,
            domain: parsed.domain,
            snippet: rel.Text.slice(0, 240),
            faviconUrl: buildFaviconUrl(parsed.domain),
          });
        }
      }
    }
    return out;
  } catch {
    return [];
  }
}

async function fetchWikiSearch(
  query: string,
  wikiSubdomain: 'en' | 'ur' | 'hi',
  signal?: AbortSignal
): Promise<SearchSource[]> {
  try {
    const url = `https://${wikiSubdomain}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&format=json&srlimit=3&utf8=1`;
    const res = await fetch(url, {
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(2000)]) : AbortSignal.timeout(2000),
      headers: {
        'User-Agent': 'GoffaStudio/1.0',
        Accept: 'application/json',
      },
    });
    if (!res.ok) return [];
    const json = (await res.json()) as {
      query?: { search?: Array<{ title?: string; snippet?: string }> };
    };
    const rows = json.query?.search || [];
    const out: SearchSource[] = [];
    for (const row of rows) {
      const title = (row.title || '').trim();
      if (!title) continue;
      const articleUrl = `https://${wikiSubdomain}.wikipedia.org/wiki/${encodeURIComponent(title.replace(/\s+/g, '_'))}`;
      out.push({
        title: `${title} — Encyclopedia`,
        url: articleUrl,
        domain: `${wikiSubdomain}.wikipedia.org`,
        snippet: stripHtmlToPlainText(row.snippet || '').slice(0, 240),
        faviconUrl: buildFaviconUrl('wikipedia.org'),
      });
    }
    return out;
  } catch {
    return [];
  }
}

export async function searchLiveWeb(
  rawQuery: string,
  signal?: AbortSignal
): Promise<SearchSource[]> {
  const query = rawQuery
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\b(?:remember(?:\s+that)?|don'?t\s+forget)\s+[^.!?]+/gi, ' ')
    .replace(/(?:اور\s+)?(?:یاد\s+رکھنا|یہ\s+یاد\s+رکھو)[^۔!?]+/g, ' ')
    .replace(/(?:और\s+)?(?:याद\s+रखना|यह\s+याद\s+रखो)[^।!?]+/g, ' ')
    .replace(/\b(?:please|kindly|search\s+the\s+web\s+for|search\s+online\s+for|check\s+online|tell\s+me)\b/gi, ' ')
    .replace(/(?:چیک\s+کر\s+کے\s+(?:مختصر\s+)?بتائیں|بتاؤ|سرچ\s+کریں|تلاش\s+کریں)/g, ' ')
    .replace(/(?:चेक\s+करके\s+(?:संक्षेप\s+में\s+)?बताओ|बताइए|सर्च\s+करें|खोजें)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180);
  if (!query) return [];

  const isUrdu = /[\u0600-\u06FF\u0750-\u077F]/.test(query);
  const isHindi = /[\u0900-\u097F]/.test(query);
  const localWiki: 'en' | 'ur' | 'hi' = isHindi ? 'hi' : isUrdu ? 'ur' : 'en';

  const searchBudgetSignal = signal
    ? AbortSignal.any([signal, AbortSignal.timeout(2300)])
    : AbortSignal.timeout(2300);

  const [weatherResults, newsResults, wikiLocal, instantResults, wikiEn] = await Promise.all([
    fetchWeatherIfApplicable(query, searchBudgetSignal),
    fetchNewsRss(query, searchBudgetSignal),
    fetchWikiSearch(query, localWiki, searchBudgetSignal),
    fetchInstantAnswer(query, searchBudgetSignal),
    localWiki !== 'en' ? fetchWikiSearch(query, 'en', searchBudgetSignal) : Promise.resolve([]),
  ]);

  const combined = [
    ...weatherResults,
    ...newsResults,
    ...instantResults,
    ...wikiLocal,
    ...wikiEn,
  ];
  const deduped: SearchSource[] = [];
  const seenUrls = new Set<string>();
  const seenTitles = new Set<string>();

  for (const item of combined) {
    const normUrl = item.url.replace(/\/$/, '').toLowerCase();
    const normTitle = item.title.toLowerCase().slice(0, 60);
    if (seenUrls.has(normUrl) || seenTitles.has(normTitle)) continue;
    seenUrls.add(normUrl);
    seenTitles.add(normTitle);
    deduped.push(item);
    if (deduped.length >= 5) break;
  }

  return deduped;
}

export function formatSearchResultsForPrompt(sources: SearchSource[]): string {
  if (sources.length === 0) return '';
  const todayStr = new Date().toUTCString();
  const lines = sources.map(
    (s, i) => `[${i + 1}] ${s.title} (${s.domain})\nURL: ${s.url}\nSummary: ${s.snippet || 'No snippet'}`
  );
  return `[Live Web Search Results · Retrieved ${todayStr}]\nUse these verified search snippets to answer accurately with inline citations like [1], [2]. Do not mention internal search providers.\n\n${lines.join('\n\n')}`;
}
