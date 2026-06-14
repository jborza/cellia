import Parser  from 'rss-parser';
import fs      from 'fs/promises';
import path    from 'path';
import crypto  from 'crypto';
import { fileURLToPath } from 'url';

const __dirname    = path.dirname(fileURLToPath(import.meta.url));
const IS_DEV            = process.argv.includes('--dev');
const IS_PAID           = process.env.USE_PAID_GEMINI === 'true';
const IS_KORBEN         = process.env.USE_KORBEN === 'true';
const IS_FOND           = process.env.USE_FOND === 'true';
const IS_MISTRAL_BOOST  = process.env.USE_MISTRAL_BOOST === 'true';
const LOCAL_MODEL = process.env.LOCAL_MODEL || '';
const IS_LOCAL    = !!LOCAL_MODEL;
const MAX_ARTICLES = IS_DEV ? 3 : IS_LOCAL ? 20 : IS_PAID || IS_FOND ? 15 : IS_KORBEN ? 20 : IS_MISTRAL_BOOST ? 15 : 10;
const WINDOW_HOURS = IS_KORBEN ? 24 : 48;

// ─── AI Providers ─────────────────────────────────────────────────────────────
// Declared as `let` — overridden in paid mode in main()
let PROVIDERS = [
  {
    name:      'Mistral',
    envKey:    'MISTRAL_API_KEY',
    type:      'openai',
    url:       'https://api.mistral.ai/v1/chat/completions',
    model:     'mistral-small-latest',
    maxTokens: 2000,
  },
  {
    name:      'Gemini',
    envKey:    'GEMINI_API_KEY',
    type:      'gemini',
    url:       'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent',
    maxTokens: 1400,
  },
  {
    name:      'Groq',
    envKey:    'GROQ_API_KEY',
    type:      'openai',
    url:       'https://api.groq.com/openai/v1/chat/completions',
    model:     'llama-3.1-8b-instant',
    maxTokens: 1400,
  },
];

const PAID_PROVIDER = {
  name:      'Gemini-Payant',
  envKey:    'GEMINI_PAID_API_KEY',
  type:      'gemini',
  url:       'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
  maxTokens: 6000,
};

const MISTRAL_BOOST_PROVIDER = {
  name:      'Mistral-Boost',
  envKey:    'MISTRAL_API_KEY',
  type:      'openai',
  url:       'https://api.mistral.ai/v1/chat/completions',
  model:     'mistral-small-latest',
  maxTokens: 3000,
  jsonMode:  true,  // active response_format: json_object
};

const LOCAL_PROVIDER = {
  name:      'Local',
  envKey:    'LOCAL_MODEL',
  type:      'openai',
  url:       'http://localhost:11434/v1/chat/completions',
  model:     LOCAL_MODEL || 'qwen3.5:9b',
  maxTokens: 4000,
  timeout:   180000,
  jsonMode:  true,
};

// ─── Wikipedia ephemeris keywords ────────────────────────────────────────────
const EPHEMERIS_KEYWORDS = [
  'computer','processor','microchip','transistor','semiconductor','microprocessor',
  'integrated circuit','circuit','chip','ram','hard disk','floppy','cd-rom','dvd',
  'usb','gpu','cpu','software','operating system','programming','algorithm','browser',
  'internet','world wide web','hypertext','email','domain','server','database',
  'encryption','open source','network','ethernet','modem','fiber optic','wi-fi',
  'bluetooth','mobile phone','smartphone','telephone','telegraph','radio','satellite',
  'spacecraft','rocket','orbit','artificial intelligence','robot','automation',
  'machine learning','apple','microsoft','google','ibm','intel','amd','nvidia',
  'amazon','facebook','twitter','youtube','spotify','netflix','atari','nintendo',
  'playstation','xbox','sega','linux','windows','macintosh','iphone','android','ipad',
  'digital','electronic','laser','pixel','display','graphics','video game','console',
  'arcade','streaming','podcast','hacker','virus','malware','cybersecurity',
  'inventor','invention','patent','laboratory','engineer','cloud','hardware',
];

const MONTHS_EN = [
  'January','February','March','April','May','June',
  'July','August','September','October','November','December',
];

// ─── ANSI logging ─────────────────────────────────────────────────────────────
const c = {
  reset:'\x1b[0m', green:'\x1b[32m', yellow:'\x1b[33m', red:'\x1b[31m',
  blue:'\x1b[34m', dim:'\x1b[2m',    bold:'\x1b[1m',    cyan:'\x1b[36m',
};
const log  = msg => console.log(`${c.blue}▸${c.reset} ${msg}`);
const ok   = msg => console.log(`${c.green}✓${c.reset} ${msg}`);
const warn = msg => console.log(`${c.yellow}⚠${c.reset} ${msg}`);
const err  = msg => console.log(`${c.red}✗${c.reset} ${msg}`);
const dim  = msg => IS_DEV && console.log(`${c.dim}  ${msg}${c.reset}`);
const info = msg => console.log(`${c.cyan}  →${c.reset} ${msg}`);

// ─── Unsplash images ──────────────────────────────────────────────────────────
const UNSPLASH_FALLBACK = {
  ai:       ['1677442135703-1787eea5ce01','1620712943543-bcc4688e7485'],
  secu:     ['1526374965328-7f61d4dc18c5','1510511459019-5dda7724fd87'],
  hardware: ['1518770660439-4636190af475','1611532736597-de2d4265fba3'],
  maker:    ['1581092160562-f4e7ce8b3e29','1518770660439-4636190af476'],
  web:      ['1461749280684-dccba630e2f6','1516116216624-53ad0571bc4c'],
  science:  ['1559757175-0eb30cd8c063','1446776811953-b23d57bd21aa'],
  auto:     ['1461749280684-dccba630e2f6','1516116216624-53ad0571bc4c'],
};
const getUnsplashImage = cat => {
  const ids = UNSPLASH_FALLBACK[cat] || UNSPLASH_FALLBACK.web;
  return `https://images.unsplash.com/photo-${ids[Math.floor(Math.random()*ids.length)]}?w=400&q=75&auto=format`;
};

const md5 = str => crypto.createHash('md5').update(str).digest('hex').slice(0,10);

function cleanText(html) {
  return (html||'')
    .replace(/<[^>]+>/g,' ')
    .replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>')
    .replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&nbsp;/g,' ')
    .replace(/\s+/g,' ').trim();
}

// Normalize an image URL: handle protocol-relative URLs and filter non-HTTP
function normalizeImgUrl(url) {
  if (!url) return null;
  url = url.trim();
  if (url.startsWith('//')) return 'https:' + url;
  if (url.startsWith('http')) return url;
  return null;
}

function extractImage(item) {
  // media:content (plusieurs formats possibles)
  const mc = item['media:content'];
  if (mc?.$.url)                             return normalizeImgUrl(mc.$.url);
  if (Array.isArray(mc) && mc[0]?.$.url)    return normalizeImgUrl(mc[0].$.url);

  // media:thumbnail
  if (item.mediaThumbnail?.$.url)            return normalizeImgUrl(item.mediaThumbnail.$.url);

  // enclosure (seulement si c'est bien une image)
  if (item.enclosure?.url && /\.(jpe?g|png|webp|gif|avif)/i.test(item.enclosure.url))
    return normalizeImgUrl(item.enclosure.url);

  // itunes:image (podcasts, certains blogs)
  if (item['itunes:image']?.$.href)          return normalizeImgUrl(item['itunes:image'].$.href);

  // Champ image direct
  if (typeof item.image === 'string')        return normalizeImgUrl(item.image);
  if (item.image?.url)                       return normalizeImgUrl(item.image.url);

  // Regex dans le contenu HTML (content:encoded prioritaire sur content)
  const html = item['content:encoded'] || item.content || item.description || '';
  // og:image ou twitter:image dans le contenu
  const ogMatch = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)
    || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i);
  if (ogMatch?.[1]) return normalizeImgUrl(ogMatch[1]);

  // First <img> in the content
  const imgMatch = html.match(/<img[^>]+src=["']([^"']+)["']/i);
  if (imgMatch?.[1]) return normalizeImgUrl(imgMatch[1]);

  return null;
}

// Scoring: count keywords found per category → highest wins
// Much better than "first match" which favored categories at the top of the list
const detectCategory = (text, kws) => {
  const l = text.toLowerCase();
  let bestCat = 'web', bestScore = 0;
  for (const [cat, words] of Object.entries(kws)) {
    const score = words.filter(w => l.includes(w)).length;
    if (score > bestScore) { bestScore = score; bestCat = cat; }
  }
  return bestCat;
};

const extractDomain = url => { try { return new URL(url).hostname.replace(/^www\./,''); } catch { return url; } };
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ─── fetchWithTimeout (Promise.race — reliable even if AbortController fails) ─
function fetchWithTimeout(url, opts, ms) {
  return Promise.race([
    fetch(url, opts),
    new Promise((_,reject) => setTimeout(() => reject(new Error(`timeout ${ms}ms`)), ms)),
  ]);
}

// ─── Calculate real reading time ─────────────────────────────────────────────
function calcReadingTime(body) {
  const text  = (body || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const words = text.split(' ').filter(w => w.length > 0).length;
  return Math.max(1, Math.ceil(words / 200));
}

// ─── Mode FOND : scorer les articles et choisir le meilleur ──────────────────
async function scoreBestArticle(articles) {
  const PAID_KEY = process.env.GEMINI_PAID_API_KEY;
  if (!PAID_KEY) throw new Error('GEMINI_PAID_API_KEY missing for feature mode');

  const list = articles.map((a, i) =>
    `${i}. ${a.title}\n   ${(a.snippet||'').replace(/<[^>]+>/g,' ').slice(0,180).trim()}`
  ).join('\n\n');

  const prompt = `You are a seasoned senior tech editor.
Here are ${articles.length} candidate articles (title + excerpt):

${list}

Your mission: identify the article with the most potential for a great in-depth feature story.
Criteria: originality, depth potential, lasting societal or technical impact, real journalistic value.
AVOID: deals, promos, baseless rumors, simple software update announcements.
PREFER: important discoveries, deep trend analysis, major technological stakes, topics that deserve context and investigation.

Reply ONLY with the article number (between 0 and ${articles.length-1}), nothing else.`;

  const body = JSON.stringify({
    contents: [{ role:'user', parts:[{ text: prompt }] }],
    generationConfig: { maxOutputTokens: 8, temperature: 0.1 }
  });
  const resp = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${PAID_KEY}`,
    { method:'POST', headers:{'Content-Type':'application/json'}, body, signal: AbortSignal.timeout(30000) }
  );
  if (!resp.ok) throw new Error(`Scoring HTTP ${resp.status}`);
  const data = await resp.json();
  const text  = data?.candidates?.[0]?.content?.parts?.[0]?.text || '0';
  const match = text.match(/\d+/);
  const idx   = match ? Math.min(parseInt(match[0]), articles.length - 1) : 0;
  return idx;
}

// ─── Feature long-form rewrite (works with any provider) ─────────────────
async function rewriteFeatureArticle(article, provider) {
  const useLocal = IS_LOCAL && (!provider || provider.name === 'Local');
  const prompt = `You are Korben, the legendary tech blogger for over 20 years.
You are about to write an outstanding IN-DEPTH FEATURE ARTICLE on this topic. Not a simple summary — real journalistic exploration.

TOPIC: ${article.title}
SOURCE: ${article.source}
ORIGINAL TEXT:
${(article.fullText || article.snippet || '').slice(0, 4000)}

MANDATORY INSTRUCTIONS:
- Length: 500 words MINIMUM, aim for 800 words
- Structure with 3 to 4 sections in <h2>
- SECTION 1: Punchy, unexpected hook (not "Introduction", not a generic summary)
- SECTION 2: Context and history (where it comes from, how we got here)
- SECTION 3: In-depth technical or factual analysis (with concrete details)
- FINAL SECTION: Your personal take, what happens next
- Korben style: direct, passionate, subtle geek humor, explains without condescension, pop culture or movie references where relevant
- Write in pure HTML: <h2>, <p>, <strong>, <em>, <ul><li> — NO markdown, NO code blocks
- Language: flawless English
- The article title will be provided separately, don't repeat it at the start of the body

CRITICAL JSON FORMAT:
- Reply ONLY with a valid JSON object (no backticks, no text before or after)
- The "body" value MUST be on a single line — paragraphs separated by <p></p> directly adjacent, NO real \\n
- Exact format: {"title":"...","hook":"...","body":"<p>text</p><h2>heading</h2><p>text</p>"}

Generate the article now:`;

  const sysPrompt = IS_LOCAL ? SYSTEM_PROMPT_LOCAL : SYSTEM_PROMPT;
  const prov = provider || PROVIDERS[0];
  const response = await callProvider(prov, sysPrompt, prompt);
  if (!response.ok) throw new Error(`Feature HTTP ${response.status}`);
  const data  = await response.json();
  const text  = prov.type === 'gemini'
    ? (data?.candidates?.[0]?.content?.parts?.[0]?.text || '')
    : (data?.choices?.[0]?.message?.content || '');
  if (!text) throw new Error('Empty feature response');
  return text.trim();
}
async function fetchFeedRss2Json(source, keywords, config) {
  const apiUrl = `https://api.rss2json.com/v1/api.json?rss_url=${encodeURIComponent(source.url)}&count=30`;
  try {
    const res = await fetchWithTimeout(apiUrl, {
      headers: { 'User-Agent': 'CelliA-Bot/1.0', 'Accept': 'application/json' }
    }, 10000);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (data.status !== 'ok') throw new Error(`API: ${data.message || 'unknown error'}`);

    const now = Date.now(), windowMs = WINDOW_HOURS * 3600 * 1000, items = [];
    for (const item of data.items || []) {
      const pubDate = item.pubDate ? new Date(item.pubDate).getTime() : 0;
      if (pubDate && (now - pubDate) > windowMs) continue;
      const title = cleanText(item.title || '');
      const url   = item.link || '';
      if (!title || !url) continue;
      if (source.tech_only) {
        if ((config.exclude_keywords || []).some(kw => title.toLowerCase().includes(kw))) continue;
      }
      const snippet  = cleanText(item.description || item.content || '').slice(0, 800);
      const category = source.category || detectCategory(`${title} ${snippet}`, keywords);
      const image    = item.thumbnail && item.thumbnail.startsWith('http') ? item.thumbnail : null;
      items.push({
        id:       md5(url),
        title, url,
        source:   source.source_name || extractDomain(source.url),
        date:     item.pubDate ? new Date(item.pubDate).toISOString() : new Date().toISOString(),
        image, snippet, category,
        lang:     source.lang || 'fr',
      });
    }
    dim(`  [proxy] ${source.url} → ${items.length} items`);
    return items;
  } catch (e) {
    warn(`Proxy rss2json failed: ${source.url} — ${e.message}`);
    return [];
  }
}

// ─── fetchFeed ────────────────────────────────────────────────────────────────
async function fetchFeed(source, keywords, config) {
  const ua = source.userAgent || 'CelliA-Bot/1.0 (+https://cellia.netlify.app)';
  const parser = new Parser({
    timeout: 10000,
    headers: {
      'User-Agent':      ua,
      'Accept':          'application/rss+xml, application/atom+xml, application/xml, text/xml, */*;q=0.8',
      'Accept-Language': 'fr-FR,fr;q=0.9,en;q=0.8',
      'Cache-Control':   'no-cache',
    },
    customFields: { item: [
      ['media:content','media:content',{keepArray:false}],
      ['media:thumbnail','mediaThumbnail',{keepArray:false}],
      ['content:encoded','content:encoded'],
      ['itunes:image','itunes:image',{keepArray:false}],
    ]},
  });
  let feed;
  try { feed = await parser.parseURL(source.url); }
  catch(e) { warn(`Feed unavailable: ${source.url} — ${e.message}`); return []; }

  const now = Date.now(), windowMs = WINDOW_HOURS*3600*1000, items = [];
  for (const item of feed.items||[]) {
    const pubDate = item.isoDate ? new Date(item.isoDate).getTime() : 0;
    if (pubDate && (now-pubDate) > windowMs) continue;
    // Titre — Google News ajoute " – NomSite" en suffixe → on retire
    let title = cleanText(item.title||'');
    if (source.source_name) {
      const site = source.source_name.split('.')[0];
      title = title.replace(new RegExp(`\\s*[–—-]\\s*${site}\\s*$`, 'i'), '').trim();
    }
    const url = item.link||item.url||'';
    if (!title||!url) continue;
    if (source.tech_only) {
      if ((config.exclude_keywords||[]).some(kw => title.toLowerCase().includes(kw))) continue;
    }
    const rawContent = item['content:encoded']||item.content||item.summary||'';
    const snippet    = cleanText(rawContent).slice(0,800);
    const img        = extractImage(item);
    items.push({
      id:       md5(url),
      title, url,
      source:   source.source_name || extractDomain(source.url),
      date:     item.isoDate||new Date().toISOString(),
      image:    img?.startsWith('http') ? img : null,
      snippet,
      category: source.category||detectCategory(`${title} ${snippet}`, keywords),
      lang:     source.lang||'en',
    });
  }
  dim(`  ${source.url} → ${items.length} items`);
  return items;
}

// ─── fetchFullText + extraction og:image ─────────────────────────────────────
async function fetchFullText(article) {
  try {
    const res = await fetchWithTimeout(
      article.url,
      { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; CelliA-Bot/1.0)' } },
      5000
    );
    if (!res.ok) return article.snippet;
    const html = await res.text();

    // ── Extraire og:image / twitter:image si l'article n'a pas encore d'image ──
    if (!article.image) {
      const meta =
        html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) ||
        html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i) ||
        html.match(/<meta[^>]+name=["']twitter:image(?::src)?["'][^>]+content=["']([^"']+)["']/i) ||
        html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+name=["']twitter:image/i);
      const imgUrl = normalizeImgUrl(meta?.[1]);
      if (imgUrl) article.image = imgUrl;
    }
    let container = html.match(/<article[^>]*>([\s\S]*?)<\/article>/i)?.[1]
      || html.match(/<main[^>]*>([\s\S]*?)<\/main>/i)?.[1]
      || html;
    const paragraphs=[]; let m;
    const re = /<p[^>]*>([\s\S]*?)<\/p>/gi;
    while ((m=re.exec(container))!==null) {
      const t=cleanText(m[1]); if (t.length>40) paragraphs.push(t);
      if (paragraphs.length>=8) break;
    }
    const full=paragraphs.join(' ').slice(0,2000);
    return full.length>=200 ? full : article.snippet;
  } catch { return article.snippet; }
}

// ─── Prompts ──────────────────────────────────────────────────────────────────
const SYSTEM_PROMPT = `You are Korben (korben.info), the cult-favorite tech blogger for over 20 years.

STYLE:
- Casual and conversational, like you're talking to fellow geeks — but not vulgar
- Mix up sentence lengths: some short punchy ones, some medium, some longer. Never ten ultra-short sentences in a row.
- Avoid isolated one-liners in rapid fire: "Right.", "Yikes.", "There you go.", "Nice one." alone on a line — use that technique sparingly
- "folks", "anyway", "honestly", "basically", "long story short": use them naturally, not every sentence
- Parenthetical asides for jokes or clarifications (like this)
- Strong personal opinions — you're not neutral
- Dry humor and light irony, never heavy-handed
- When something's impressive say it, when it's BS call it out

NEVER:
- "It should be noted", "In the context of", "It is important to highlight"
- Cold, neutral journalistic tone
- Overly formal or corporate language
- Boring conclusion like "In conclusion, we can say that…"`;

const SYSTEM_PROMPT_LOCAL = `You are Korben, a tech blogger for over 20 years.

STYLE:
- Casual and conversational, like talking to fellow geeks
- Mix short and long sentences
- Strong personal opinions, not neutral
- Dry humor and light irony

NEVER:
- "It should be noted", "In the context of", "It is important to highlight"
- Cold journalistic tone
- Boring "In conclusion..." endings`;

// Free mode prompt — text format with |||BODY|||
function buildFreePrompt(article) {
  const bodyTarget = IS_LOCAL ? '150 to 250 words' : '280 to 380 words';
  return `Rewrite this article in the style of Korben.

RULES:
- Rewrite entirely in English, Korben style
- Body: ${bodyTarget} — a real article, not a summary
- Use 1 or 2 <h2> for structure if relevant
- HTML: <p>, <h2>, <strong> ONLY
- Always finish your sentences

EXACT FORMAT:
TITLE: [catchy title, max 90 chars]
HOOK: [1 sentence max, 20 words, punchy]
|||BODY|||
[full HTML body]

SOURCE:
Title: ${article.title}
Source: ${article.source}
Content: ${article.fullText||article.snippet}`;
}

// Paid mode prompt — JSON format, long structured articles
function buildPaidPrompt(article) {
  const bodyTarget = IS_LOCAL ? '200 to 350 words' : '350 to 500 words';
  return `Rewrite this article ENTIRELY in the style of Korben.

RULES:
- Rewrite in English, Korben style: direct, geeky, conversational, strong opinions
- The "body" should be between ${bodyTarget} — real in-depth article, not a summary
- Structure the article with 2 or 3 <h2> to guide the reading
- Use <p>, <h2>, <strong> only. No other tags.
- The hook: a single punchy sentence, max 25 words
- The title: catchy, in English, max 90 chars
- Give your personal analysis: context, stakes, what it really changes

CRITICAL JSON FORMAT:
- Reply ONLY with a valid JSON object (no backticks, no text before or after)
- The "body" value MUST be on a single line — paragraphs separated by <p></p> directly adjacent, NO real \\n
- Exact format: {"title":"...","hook":"...","body":"<p>text</p><h2>heading</h2><p>text</p>"}

SOURCE:
Title: ${article.title}
Source: ${article.source}
Content: ${article.fullText||article.snippet}`;
}

// Feature prompt — long-form Korben style, JSON format
function buildFeaturePrompt(article) {
  return `You are Korben, the legendary tech blogger for over 20 years.
You are about to write an outstanding IN-DEPTH FEATURE ARTICLE on this topic. Not a simple summary — real journalistic exploration.

TOPIC: ${article.title}
SOURCE: ${article.source}
ORIGINAL TEXT:
${(article.fullText || article.snippet || '').slice(0, 4000)}

MANDATORY INSTRUCTIONS:
- Length: 500 words MINIMUM, aim for 800 words
- Structure with 3 to 4 sections in <h2>
- SECTION 1: Punchy, unexpected hook (not "Introduction", not a generic summary)
- SECTION 2: Context and history (where it comes from, how we got here)
- SECTION 3: In-depth technical or factual analysis (with concrete details)
- FINAL SECTION: Your personal take, what happens next
- Korben style: direct, passionate, subtle geek humor, explains without condescension, pop culture or movie references where relevant
- Write in pure HTML: <h2>, <p>, <strong>, <em>, <ul><li> — NO markdown, NO code blocks
- Language: flawless English
- The article title will be provided separately, don't repeat it at the start of the body

CRITICAL JSON FORMAT:
- Reply ONLY with a valid JSON object (no backticks, no text before or after)
- The "body" value MUST be on a single line — paragraphs separated by <p></p> directly adjacent, NO real \\n
- Exact format: {"title":"...","hook":"...","body":"<p>text</p><h2>heading</h2><p>text</p>"}

Generate the article now:`;
}

// ─── callProvider ─────────────────────────────────────────────────────────────
async function callProvider(provider, systemPrompt, userPrompt) {
  const timeout = provider.timeout || 30000;
  if (provider.type === 'gemini') {
    return fetchWithTimeout(
      `${provider.url}?key=${process.env[provider.envKey]}`,
      {
        method:'POST',
        headers:{'Content-Type':'application/json'},
        body: JSON.stringify({
          system_instruction: { parts:[{text:systemPrompt}] },
          contents:           [{ parts:[{text:userPrompt}] }],
          generationConfig: {
            temperature:     provider.name === 'Local' ? 0.65 : 0.85,
            maxOutputTokens: provider.maxTokens||1400,
            topP:            0.95,
          },
        }),
      },
      timeout
    );
  }
  const requestBody = JSON.stringify({
    model:       provider.model,
    messages:    [{role:'system',content:systemPrompt},{role:'user',content:userPrompt}],
    temperature: provider.name === 'Local' ? 0.65 : 0.85,
    max_tokens:  provider.maxTokens||1400,
    ...(provider.jsonMode ? { response_format: { type: 'json_object' } } : {}),
  });
  return fetchWithTimeout(
    provider.url,
    {
      method:'POST',
      headers:{'Content-Type':'application/json','Authorization':`Bearer ${process.env[provider.envKey]}`},
      body: requestBody,
    },
    timeout
  );
}

function extractText(provider, data) {
  if (provider.type==='gemini') {
    if (data.error) throw new Error(data.error.message||'Erreur Gemini');
    return data.candidates?.[0]?.content?.parts?.[0]?.text?.trim()||'';
  }
  return data.choices?.[0]?.message?.content?.trim()||'';
}

// ─── Parsing mode PAYANT (JSON) ───────────────────────────────────────────────

// Repair invalid JSON caused by real newlines in string values
function repairJSON(raw) {
  let result = '', inString = false, escaped = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (escaped)      { result += ch; escaped = false; continue; }
    if (ch === '\\')  { result += ch; escaped = true;  continue; }
    if (ch === '"')   { result += ch; inString = !inString; continue; }
    if (inString) {
      if (ch === '\n') { result += '\\n'; continue; }
      if (ch === '\r') { result += '\\r'; continue; }
    }
    result += ch;
  }
  return result;
}

// Regex extraction as last resort on malformed JSON
function extractBodyFromRawJSON(text, article) {
  const titleM   = text.match(/"title"\s*:\s*"((?:[^"\\]|\\.)*)"/);
  const accM     = text.match(/"hook"\s*:\s*"((?:[^"\\]|\\.)*)"/);
  // For body we accept unclosed quotes (truncated JSON)
  const bodyM    = text.match(/"body"\s*:\s*"([\s\S]+?)(?:"\s*\}|$)/);
  if (!bodyM) return null;

  let body = bodyM[1]
    .replace(/\\n/g, '\n').replace(/\\r/g, '').replace(/\\"/g, '"').replace(/\\\\/g, '\\');
  body = ensureParagraphs(body);
  if (!body || body.length < 50) return null;

  const titleEN = titleM
    ? titleM[1].replace(/\\n/g,'').replace(/\\"/g,'"').trim()
    : article.title;
  const summary = accM
    ? truncateToSentences(accM[1].replace(/\\n/g,' ').replace(/\\"/g,'"').trim())
    : article.snippet.slice(0, 200);
  const wordCount   = body.replace(/<[^>]+>/g,' ').split(/\s+/).filter(Boolean).length;
  const readingTime = Math.max(1, Math.round(wordCount/200));
  return { title: titleEN, summary, body, readingTime };
}

function cleanBodyFromJSON(body) {
  return body
    // Convert literal \\n sequences (backslash+n) to real newlines
    .split('\\n').join('\n')
    .split('\\r').join('')
    // Normalize multiple newlines
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function parsePaidResponse(rawText, article) {
  let text = rawText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```\s*$/, '')
    .trim();

  // Extract the JSON block
  const start = text.indexOf('{');
  const end   = text.lastIndexOf('}');
  if (start !== -1 && end !== -1 && end > start) text = text.slice(start, end + 1);

  // Level 1: direct JSON.parse
  try {
    const json    = JSON.parse(text);
    const titleEN = (json.title || article.title).replace(/^["«]|["»]$/g, '').trim();
    const summary = truncateToSentences(cleanText(json.hook || '')) || article.snippet.slice(0, 200);
    let   body    = cleanBodyFromJSON((json.body || '').trim());
    body          = ensureParagraphs(body);
    if (!body || body.length < 50) body = `<p>${article.snippet}</p>`;
    const wordCount   = body.replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean).length;
    const readingTime = Math.max(1, Math.round(wordCount / 200));
    ok(`    JSON parsed ✓ — ${wordCount} words`);
    return { title: titleEN, summary, body, readingTime };
  } catch (_) {}

  // Level 2: repairJSON (handles real newlines in strings)
  try {
    const repaired = repairJSON(text);
    const json     = JSON.parse(repaired);
    const titleEN  = (json.title || article.title).replace(/^["«]|["»]$/g, '').trim();
    const summary  = truncateToSentences(cleanText(json.hook || '')) || article.snippet.slice(0, 200);
    let   body     = cleanBodyFromJSON((json.body || '').trim());
    body           = ensureParagraphs(body);
    if (!body || body.length < 50) body = `<p>${article.snippet}</p>`;
    const wordCount   = body.replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean).length;
    const readingTime = Math.max(1, Math.round(wordCount / 200));
    ok(`    JSON repaired ✓ — ${wordCount} words`);
    return { title: titleEN, summary, body, readingTime };
  } catch (_) {}

  // Level 3: regex extraction (truncated or malformed JSON beyond repair)
  const regexResult = extractBodyFromRawJSON(text, article);
  if (regexResult && regexResult.body.length > 100) {
    warn(`    JSON regex ✓ — ${regexResult.body.replace(/<[^>]+>/g,' ').split(/\s+/).filter(Boolean).length} words`);
    return regexResult;
  }

  // Level 4: generic text fallback
  warn(`    JSON failed — text fallback`);
  return parseTextResponse(rawText, article);
}

// ─── Parsing mode GRATUIT (texte + |||BODY|||) ────────────────────────────────
function truncateToSentences(text, maxChars=260) {
  if (!text||text.length<=maxChars) return text||'';
  const sentences = text.match(/[^.!?]+[.!?]+/g)||[];
  let out='';
  for (const s of sentences) { if ((out+s).length>maxChars) break; out+=s; }
  return out.trim()||text.slice(0,maxChars).trim()+'…';
}

function ensureParagraphs(html) {
  if (!html) return '';
  if (!html.includes('<p')) {
    return html.split(/\n\n+/).map(b=>b.trim()).filter(Boolean).map(b=>`<p>${b}</p>`).join('\n');
  }
  return html.replace(/^<strong>([\s\S]+)<\/strong>$/i,'$1').trim();
}

function parseTextResponse(text, article) {
  // Clean backticks and preamble
  text = text.replace(/^```(?:html|json|text|markdown)?\n?/gm,'').replace(/```\s*$/gm,'').trim();
  const titleIdx = text.search(/^TITLE:/m);
  if (titleIdx>0) text = text.slice(titleIdx);

  let titleEN = article.title;
  const titleMatch = text.match(/^TITLE:\s*(.+)/m);
  if (titleMatch) titleEN = titleMatch[1].trim().replace(/^["«]|["»]$/g,'');

  let summary='', body='';

  // Look for |||BODY||| or variants (the model sometimes makes typos)
  const markers = ['|||BODY|||','|||BODY||','|||BODY|','---BODY---','## Body','### Body'];
  let foundMarker=null, markerIdx=-1;
  for (const m of markers) { const i=text.indexOf(m); if (i!==-1){foundMarker=m;markerIdx=i;break;} }

  if (foundMarker) {
    const before  = text.slice(0,markerIdx);
    const rawBody = text.slice(markerIdx+foundMarker.length).trim()
      .replace(/^```html?\n?/,'').replace(/```\s*$/,'').trim();
    body = ensureParagraphs(rawBody);
    const am = before.match(/HOOK:\s*([\s\S]+?)(?:\n{2,}|$)/);
    if (am) summary = truncateToSentences(cleanText(am[1]));
    else {
      const fp = rawBody.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
      if (fp) summary = truncateToSentences(cleanText(fp[1]));
    }
  } else {
    // No marker — check if the text contains HTML
    const htmlStart = text.search(/<p[^>]*>|<h[1-6]|<strong>/);
    if (htmlStart!==-1) {
      const before = text.slice(0,htmlStart);
      body = ensureParagraphs(text.slice(htmlStart).trim());
      const am = before.match(/HOOK:\s*([\s\S]+?)$/);
      if (am) summary = truncateToSentences(cleanText(am[1]));
    } else {
      const clean = cleanText(text)
        .replace(/^TITLE:[^\n]+\n?/m,'')
        .replace(/^HOOK:[^\n]+\n?/m,'').trim();
      const am = text.match(/HOOK:\s*([^\n]+)/);
      if (am) summary = am[1].trim();
      body = clean.split(/\n\n+/).filter(Boolean).map(b=>`<p>${b}</p>`).join('\n');
    }
  }

  body = ensureParagraphs(body);
  if (!body||body.length<50) body = `<p>${article.snippet}</p>`;
  if (!summary||summary.length<10) {
    const fp=body.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
    summary = fp ? truncateToSentences(cleanText(fp[1])) : article.snippet.slice(0,200);
  }
  // Clean markdown artifacts and residual separators from summary
  summary = summary
    .replace(/^\*+\s*/,'').replace(/\s*\*+$/,'')      // ** markdown bold
    .replace(/\|\|\|BODY\|*/gi,'').replace(/---BODY---/gi,'')  // residual separators
    .trim();
  if (summary.length>300) summary=summary.slice(0,297)+'…';
  const wordCount   = body.replace(/<[^>]+>/g,' ').split(/\s+/).filter(Boolean).length;
  const readingTime = Math.max(1, Math.round(wordCount/200));
  return { title:titleEN, summary, body, readingTime };
}

// ─── Rewrite with fallback ───────────────────────────────────────────────────
async function rewriteWithFallback(article) {
  const available = PROVIDERS.filter(p => process.env[p.envKey]);
  if (!available.length) {
    warn('No API key — fallback snippet');
    return { title:article.title, summary:article.snippet, body:`<p>${article.snippet}</p>`, readingTime:1 };
  }

  for (const provider of PROVIDERS) {
    if (!process.env[provider.envKey]) { dim(`  ${provider.name} : no key`); continue; }
    try {
      info(`${provider.name}...`);
      const isLocalProvider = provider.name === 'Local';
      const useJsonMode = IS_PAID || IS_MISTRAL_BOOST || isLocalProvider;
      const sysPrompt   = isLocalProvider ? SYSTEM_PROMPT_LOCAL : SYSTEM_PROMPT;
      const userPrompt  = isLocalProvider ? buildFeaturePrompt(article) : (useJsonMode ? buildPaidPrompt(article) : buildFreePrompt(article));
      const response    = await callProvider(provider, sysPrompt, userPrompt);

      if (response.status===429) { warn(`  ${provider.name} : 429 → next`); continue; }
      if (!response.ok) {
        const errBody = await response.text().catch(()=>'');
        warn(`  ${provider.name} : HTTP ${response.status} — ${errBody.slice(0,200)}`);
        continue;
      }

      const data = await response.json();
      const text = extractText(provider, data);
      if (!text||text.length<50) { warn(`  ${provider.name} : empty response → next`); continue; }

      // Parser selon le mode
      const result = useJsonMode ? parsePaidResponse(text, article) : parseTextResponse(text, article);

      // In JSON mode: check body length, retry if too short
      if (useJsonMode) {
        const wc = result.body.replace(/<[^>]+>/g,' ').split(/\s+/).filter(Boolean).length;
        if (wc < 150) {
          warn(`  Body too short (${wc} words) — retry...`);
          await sleep(3000);
          const r2      = await callProvider(provider, sysPrompt, buildPaidPrompt(article));
          if (r2.ok) {
            const d2 = await r2.json();
            const t2 = extractText(provider, d2);
            if (t2&&t2.length>50) {
              const r2parsed = parsePaidResponse(t2, article);
              const wc2 = r2parsed.body.replace(/<[^>]+>/g,' ').split(/\s+/).filter(Boolean).length;
              if (wc2>wc) {
                ok(`  ${provider.name} ✓ retry — ${wc2} words`);
                return r2parsed;
              }
            }
          }
        }
        const wcFinal = result.body.replace(/<[^>]+>/g,' ').split(/\s+/).filter(Boolean).length;
        ok(`  ${provider.name} ✓ — ${wcFinal} words — ${article.title.slice(0,40)}`);
      } else {
        ok(`  ${provider.name} ✓ — ${article.title.slice(0,45)}`);
      }
      return result;

    } catch(e) { warn(`  ${provider.name} : ${e.message} → next`); }
  }

  err(`All providers failed [${article.id}]`);
  return { title:article.title, summary:article.snippet, body:`<p>${article.snippet}</p>`, readingTime:1 };
}

// ─── Tech ephemeris ──────────────────────────────────────────────────────────
async function rewriteEphemerisEvent(event, day, monthEN) {
  const system = `You are Korben (korben.info). Style: direct, geeky, conversational, lightly ironic.`;
  const user   = `Rewrite this historical tech event in Korben's style for a "tech ephemeris" section.

RULES:
- 2 to 4 sentences, plain text (no HTML)
- Start with "In ${event.year}," or "Back in ${event.year},"
- Korben tone: direct, personal opinion, touch of humor where relevant

EVENT: ${event.text}`;

  for (const provider of PROVIDERS) {
    if (!process.env[provider.envKey]) continue;
    try {
      const response = await callProvider(provider, system, user);
      if (!response.ok) continue;
      const data = await response.json();
      const text = extractText(provider, data);
      if (text&&text.length>20) return text.trim();
    } catch { continue; }
  }
  return event.text;
}

async function fetchEphemeris(dateStr) {
  const [yearStr,monthStr,dayStr] = dateStr.split('-');
  const month=parseInt(monthStr), day=parseInt(dayStr), monthEN=MONTHS_EN[month-1];
  log(`Tech ephemeris: ${monthEN} ${day}...`);

  const endpoints = [
    `https://en.wikipedia.org/api/rest_v1/feed/onthisday/selected/${month}/${day}`,
    `https://en.wikipedia.org/api/rest_v1/feed/onthisday/events/${month}/${day}`,
  ];
  let techEvents=[];

  for (const url of endpoints) {
    try {
      const res = await fetchWithTimeout(url,{headers:{'User-Agent':'CelliA-Bot/1.0','Accept':'application/json'}},8000);
      if (!res.ok) continue;
      const data   = await res.json();
      const events = data.events||data.selected||[];
      techEvents   = events.filter(e => {
        if (!e.year||parseInt(e.year)>=parseInt(yearStr)) return false;
        const t=(e.text||'').toLowerCase();
        return EPHEMERIS_KEYWORDS.some(kw => t.includes(kw));
      });
      if (techEvents.length>0) break;
    } catch(e) { warn(`  Wikipedia: ${e.message}`); }
  }

  if (!techEvents.length) { warn('Ephemeris: no tech events found'); return null; }

  techEvents.sort((a,b)=>a.year-b.year);
  const selected = techEvents[0]===techEvents[techEvents.length-1]
    ? [techEvents[0]]
    : [techEvents[0], techEvents[techEvents.length-1]];

  const items=[];
  for (const event of selected) {
    const summary  = await rewriteEphemerisEvent(event, day, monthEN);
    const wikiPage = event.pages?.[0];
    items.push({
      year:          event.year,
      original:      event.text,
      summary,
      wikipedia_url: wikiPage?.content_urls?.desktop?.page||null,
      thumbnail:     wikiPage?.thumbnail?.source||null,
    });
    await sleep(2000);
  }
  ok(`Ephemeris: ${items.length} event(s) — ${monthEN} ${day}`);
  return { date:dateStr, day, month, month_en:monthEN, items };
}

// ─── MAIN ─────────────────────────────────────────────────────────────────────
async function main() {
  console.log(`\n${c.bold}${c.blue}━━━ CelliA — Tech Watch ━━━${c.reset}  ${IS_DEV?c.yellow+'[DEV]'+c.reset:''}\n`);

  // Override providers en mode payant
  if (IS_PAID) {
    PROVIDERS = [PAID_PROVIDER];
    console.log(`${c.yellow}${c.bold}  ★ PAID MODE — Gemini 2.5 Flash — JSON — 3000 tokens${c.reset}\n`);
  }

  // Mode Mistral Boost : mistral-small-latest, JSON, 3000 tokens, 20 articles
  if (IS_MISTRAL_BOOST) {
    PROVIDERS = [MISTRAL_BOOST_PROVIDER];
    console.log(`${c.cyan}${c.bold}  ★ MISTRAL BOOST MODE — mistral-small-latest — JSON — 3000 tokens — 20 articles${c.reset}\n`);
  }

  // Local mode: Ollama with configurable model (set LOCAL_MODEL env var)
  if (IS_LOCAL) {
    PROVIDERS = [LOCAL_PROVIDER];
    console.log(`${c.cyan}${c.bold}  ★ LOCAL MODE — ${LOCAL_MODEL}${c.reset}\n`);
  }

  const availableProviders = PROVIDERS.filter(p=>process.env[p.envKey]).map(p=>p.name);
  log(`Providers: ${availableProviders.join(' → ')||'none!'}`);

  // Config
  const config = JSON.parse(await fs.readFile(path.join(__dirname,'sources.json'),'utf-8'));
  log(`${config.sources.length} sources configured`);

  // Cache — read from articles-full.json (with bodies) or articles.json as fallback
  const fullPath  = path.join(__dirname,'..','dist','articles-full.json');
  const distPath  = path.join(__dirname,'..','dist','articles.json');
  let cachedData = {articles:[], ephemeris:null};
  try {
    cachedData = JSON.parse(await fs.readFile(fullPath,'utf-8'));
      ok(`Cache: ${cachedData.articles?.length||0} articles (articles-full.json)`);
  } catch {
    try {
      cachedData = JSON.parse(await fs.readFile(distPath,'utf-8'));
      ok(`Cache: ${cachedData.articles?.length||0} articles (articles.json — fallback)`);
    } catch { warn('No existing cache'); }
  }

  const cachedById={};
  for (const a of (cachedData.articles||[])) if (a.id&&a.body?.length>100) cachedById[a.id]=a;

  // Ephemeris (once per day, always — regardless of mode)
  const today = new Date().toISOString().slice(0,10);
  let ephemeris = cachedData.ephemeris||null;
  if (!ephemeris||ephemeris.date!==today) {
    ephemeris = await fetchEphemeris(today);
  } else {
    ok('Today\'s ephemeris already cached');
  }

  // RSS
  log('Fetching RSS feeds...');
  // Sources actives
  const activeSources = IS_KORBEN
    ? config.sources.filter(s => s.source_name === 'korben.info' || s.url.includes('korben'))
    : config.sources.filter(s => !s.paid_only || IS_PAID);

  if (IS_KORBEN) {
    log(`★ KORBEN SPECIAL MODE — ${activeSources.length} source(s) · 24h window · max ${MAX_ARTICLES} articles`);
  } else {
    log(`${activeSources.length} active sources${IS_PAID ? ' (paid mode — all sources)' : ''}`);
  }

  const feedResults = await Promise.allSettled(
    activeSources.map(s =>
      s.proxy === 'rss2json'
        ? fetchFeedRss2Json(s, config.keywords, config)
        : fetchFeed(s, config.keywords, config)
    )
  );
  let allArticles = feedResults.filter(r=>r.status==='fulfilled').flatMap(r=>r.value);
  ok(`${allArticles.length} raw articles fetched`);

  // 1. Deduplication by exact URL
  const seenUrls=new Set();
  allArticles=allArticles.filter(a=>{if(seenUrls.has(a.url))return false;seenUrls.add(a.url);return true;});

  // Save Korben articles before filters eliminate them (for paid mode)
  const korbenPool = [...allArticles]
    .filter(a => a.source === 'korben.info')
    .sort((a,b) => new Date(b.date) - new Date(a.date));

  // ── Source diversity: max per source (3 default, configurable) ─────────────
  if (!IS_KORBEN) {
    // Construire la map source → max_per_run
    const srcMaxMap = {};
    config.sources.forEach(s => {
      const key = s.source_name || (() => { try { return new URL(s.url).hostname.replace(/^www\./,''); } catch { return ''; } })();
      if (key && s.max_per_run) srcMaxMap[key] = s.max_per_run;
    });
    const DEFAULT_PER_SOURCE = 3;

    // Group by source, limit to N most recent
    const bySource = {};
    allArticles.forEach(a => { (bySource[a.source] = bySource[a.source]||[]).push(a); });
    const before = allArticles.length;
    allArticles = Object.entries(bySource).flatMap(([src, arts]) => {
      const limit = srcMaxMap[src] ?? DEFAULT_PER_SOURCE;
      arts.sort((a,b) => new Date(b.date) - new Date(a.date));
      return arts.slice(0, limit);
    });
    if (allArticles.length < before) ok(`Source diversity: ${before - allArticles.length} articles trimmed (max ${DEFAULT_PER_SOURCE}/source, dev.to max 2)`);
  }

  // Jaccard similarity functions (used for dedup and Korben guarantee)
  const EN_STOP = new Set(['the','a','an','of','in','to','and','or','for','with','on','at','by','from','as','be','is','are','was','were','been','have','has','had','do','does','did','but','not','what','all','can','will','would','this','that','it','its','it\'s','we','our','they','their','you','your','he','him','his','she','her','i','my','me','no','yes','so','if','up','out','about','just','also','more','very','than','then','now','new','how','why','when','where','which','who','whom']);
  function titleTokens(t) {
    return t.toLowerCase()
      .replace(/[^a-z0-9']/g,' ')
      .split(/\s+/)
      .filter(w => w.length > 2 && !EN_STOP.has(w));
  }
  function jaccard(t1, t2) {
    const s1 = new Set(titleTokens(t1));
    const s2 = new Set(titleTokens(t2));
    const inter = [...s1].filter(w => s2.has(w)).length;
    const union = new Set([...s1, ...s2]).size;
    return union === 0 ? 0 : inter / union;
  }

  // 2. Deduplication by topic — disabled in Korben mode (we want everything)
  if (!IS_KORBEN) {
    const deduped = [];
    for (const a of allArticles) {
      const isDup = deduped.some(k => jaccard(k.title, a.title) > 0.35);
      if (!isDup) deduped.push(a);
      else dim(`  [topic dup] "${a.title.slice(0,60)}…"`);
    }
    const dupCount = allArticles.length - deduped.length;
    if (dupCount > 0) ok(`${dupCount} topic duplicate(s) removed`);
    allArticles = deduped;
  }

  // Korben mode: redate articles at fetch time so they rise to the top
  if (IS_KORBEN) {
    const now = new Date().toISOString();
    allArticles = allArticles.map(a => ({ ...a, date: now }));
    ok(`Korben articles redated to now (rise to top of list)`);
  }

  allArticles.sort((a,b)=>new Date(b.date)-new Date(a.date));
  // Category filter — disabled in Korben and Local mode
  if (!IS_KORBEN && !IS_LOCAL) {
    const catCount={};
    allArticles=allArticles.filter(a=>{catCount[a.category]=(catCount[a.category]||0)+1;return catCount[a.category]<=5;});
  }
  allArticles=allArticles.slice(0,MAX_ARTICLES);

  // Paid mode: guarantee at least 1 Korben article if available
  if (IS_PAID && korbenPool.length > 0) {
    const hasKorben = allArticles.some(a => a.source === 'korben.info');
    if (!hasKorben) {
      // Take the most recent one that isn't already a topic duplicate with the current selection
      const best = korbenPool.find(k => !allArticles.some(a => jaccard(a.title, k.title) > 0.35));
      if (best) {
        allArticles[allArticles.length - 1] = best; // remplace le dernier slot
        ok(`Korben.info: guaranteed article — "${best.title.slice(0,55)}…"`);
      }
    } else {
      ok(`Korben.info: already in selection`);
    }
  }
  log(`${allArticles.length} articles retained`);

  // fetchFullText
  log('Extracting full text...');
  await Promise.all(allArticles.map(async a=>{a.fullText=await fetchFullText(a);}));

  // Rewrite
  log(`AI rewrite${IS_PAID?' (paid mode)':''}...`);
  let newCount=0, cachedCount=0;
  const total = allArticles.length;

  for (let ai=0; ai<total; ai++) {
    const article = allArticles[ai];
    const progress = total > 1 ? `[${ai+1}/${total}] ` : '';
    // In paid mode: ALWAYS rewrite, even if cached, for maximum quality
    if (!IS_PAID && cachedById[article.id]) {
      const cached=cachedById[article.id];
      article.title=cached.title; article.summary=cached.summary;
      article.body=cached.body;   article.readingTime=cached.readingTime;
      cachedCount++; dim(`${progress}Cache hit: ${article.title.slice(0,55)}`);
    } else {
      dim(`${progress}rewriting...`);
      const result=await rewriteWithFallback(article);
      article.title=result.title; article.summary=result.summary;
      article.body=result.body;   article.readingTime=result.readingTime;
      newCount++;
      await sleep(IS_PAID ? 3000 : 5000);
    }
    delete article.fullText;
  }

  // Images
  for (const a of allArticles) if (!a.image||!a.image.startsWith('http')) a.image=getUnsplashImage(a.category);

  // ── Universal redating: Paris time at CRON moment ────────────────────────
  // Ensures new articles rise to top, dated in French time
  const now = new Date();
  // Paris offset (auto handles summer +2 / winter +1)
  const parisOffsetH = (() => {
    const utcMs   = now.getTime();
    const parisMs = new Date(now.toLocaleString('en-US', { timeZone: 'Europe/Paris' })).getTime();
    return Math.round((parisMs - utcMs) / 3600000); // +1 ou +2
  })();
  const tzSuffix = `+0${parisOffsetH}:00`; // "+01:00" ou "+02:00"

  allArticles = allArticles.map((a, i) => {
    const d = new Date(now.getTime() - i * 60000 + parisOffsetH * 3600000);
    return { ...a, date: d.toISOString().replace('Z', tzSuffix) };
  });
  ok(`Articles redated to Paris time (UTC+${parisOffsetH}) — ${now.toLocaleTimeString('en-US', { timeZone:'Europe/Paris' })}`);

  // Historical merge
  const cutoff=Date.now()-90*24*3600*1000;
  const newIds=new Set(allArticles.map(a=>a.id));
  const oldArticles=(cachedData.articles||[]).filter(a=>!newIds.has(a.id)&&new Date(a.date).getTime()>cutoff);
  const finalArticles=[...allArticles,...oldArticles];
  finalArticles.sort((a,b)=>new Date(b.date)-new Date(a.date));

  // Write — two files
  await fs.mkdir(path.join(__dirname,'..','dist'),{recursive:true});

  // 1. articles-full.json — with bodies, for article.html and internal cache
  const outputFull = { generated_at:new Date().toISOString(), count:finalArticles.length, ephemeris:ephemeris||null, articles:finalArticles };
  await fs.writeFile(fullPath, JSON.stringify(outputFull), 'utf-8');

  // 2. articles.json — without bodies, lightweight, for index.html (~8x smaller)
  const indexArticles = finalArticles.map(({ body, fullText, ...rest }) => rest);
  const outputIndex   = { generated_at:new Date().toISOString(), count:finalArticles.length, ephemeris:ephemeris||null, articles:indexArticles };
  await fs.writeFile(distPath, JSON.stringify(outputIndex), 'utf-8');

  console.log(`\n${c.bold}━━━ Done ━━━${c.reset}`);
  ok(`${newCount} new | ${cachedCount} from cache | ${finalArticles.length} total`);
  if (ephemeris) ok(`Ephemeris: ${ephemeris.items.length} event(s)`);
  ok(`Written: dist/articles.json (light index) + dist/articles-full.json (full)`);
  console.log();

  // ── FEATURE mode: selection + long-form rewrite ──────────────────────────
  if (IS_FOND) {
    log('★ FEATURE ARTICLE MODE — selecting the best topic...');
    try {
      // 1. Score all articles from this run (not cache)
      const candidats = allArticles.slice(0, 30); // top 30 du run
      const bestIdx   = await scoreBestArticle(candidats);
      const chosen    = candidats[bestIdx];
      ok(`Chosen article (${bestIdx}): "${chosen.title.slice(0,70)}…"`);
      ok(`Source: ${chosen.source}`);

      // 2. Fetch full text if not already done
      if (!chosen.fullText || chosen.fullText.length < 200) {
        log('  Extracting full text...');
        chosen.fullText = await fetchFullText(chosen.url);
      }

      // 3. Long-form rewrite
      log('  Long-form rewrite (Gemini 2.5 Flash, 6000 tokens)...');
      const bodyFeature = await rewriteFeatureArticle(chosen);
      const wordsFeature = bodyFeature.replace(/<[^>]+>/g,' ').split(/\s+/).filter(Boolean).length;
      ok(`Feature article: ${wordsFeature} words`);

      // 4. Build the feature article
      const featureArticle = {
        ...chosen,
        id:          'feature-' + chosen.id,
        type:        'feature',
        title:       chosen.title,
        body:        bodyFeature,
        summary:     chosen.summary || chosen.snippet?.slice(0,200),
        readingTime: Math.max(5, Math.ceil(wordsFeature / 200)),
        featureDate: new Date().toISOString(),
      };
      delete featureArticle.fullText;

      // 5. Save to articles-fond.json
      const fondPath    = path.join(__dirname,'..','dist','articles-fond.json');
      let fondExisting  = { articles: [] };
      try { fondExisting = JSON.parse(await fs.readFile(fondPath,'utf-8')); } catch {}
      // Avoid duplicates on the same topic
      const fondFiltered = (fondExisting.articles||[]).filter(a => a.id !== featureArticle.id);
      fondFiltered.unshift(featureArticle);
      const fondOutput = {
        generated_at: new Date().toISOString(),
        count:        fondFiltered.length,
        articles:     fondFiltered,
      };
      await fs.writeFile(fondPath, JSON.stringify(fondOutput), 'utf-8');
      ok(`Written: dist/articles-fond.json (${fondFiltered.length} feature articles)`);

      // 6. Inject at top of articles-full.json — removing the normal version
      const fondForFull = { ...featureArticle };
      const updatedFull = {
        ...outputFull,
        articles: [fondForFull, ...outputFull.articles.filter(a => a.id !== chosen.id)]
      };
      await fs.writeFile(fullPath, JSON.stringify(updatedFull), 'utf-8');

      // 7. Inject at top of articles.json — removing the normal version
      const { body: _b, fullText: _ft, ...fondIndex } = fondForFull;
      const updatedIndex = {
        ...outputIndex,
        articles: [fondIndex, ...outputIndex.articles.filter(a => a.id !== chosen.id)]
      };
      await fs.writeFile(distPath, JSON.stringify(updatedIndex), 'utf-8');

      ok(`Feature article injected at top of site`);
    } catch(e) {
      err(`Feature mode failed: ${e.message}`);
    }
  }
  process.exit(0);
}

main().catch(e=>{err(`Fatal error: ${e.message}`);console.error(e);process.exit(1);});
