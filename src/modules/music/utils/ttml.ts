import { SyncedLyricLine, SyncedLyricWord } from '../types';

export interface ParsedTtmlLyrics {
  plain: string;
  synced: SyncedLyricLine[];
  hasWordTiming: boolean;
}

export function unescapeXml(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/**
 * Parses TTML timestamps:
 *  - "HH:MM:SS.mmm" / "HH:MM:SS"
 *  - "MM:SS.mmm" / "MM:SS"
 *  - "12.345s" / "12.345"
 *  - "12345ms"
 */
export function parseTtmlTimestamp(raw: string | undefined | null): number {
  if (!raw) return NaN;
  const s = String(raw).trim();
  if (!s) return NaN;

  if (/ms$/i.test(s)) {
    const val = parseFloat(s.slice(0, -2));
    return Number.isFinite(val) && val >= 0 ? val / 1000 : NaN;
  }

  if (/s$/i.test(s)) {
    const val = parseFloat(s.slice(0, -1));
    return Number.isFinite(val) && val >= 0 ? val : NaN;
  }

  if (s.includes(':')) {
    const parts = s.split(':').map((p) => parseFloat(p));
    if (parts.some((n) => !Number.isFinite(n) || n < 0)) return NaN;
    if (parts.length === 3) {
      return parts[0] * 3600 + parts[1] * 60 + parts[2];
    }
    if (parts.length === 2) {
      return parts[0] * 60 + parts[1];
    }
    return NaN;
  }

  const num = parseFloat(s);
  return Number.isFinite(num) && num >= 0 ? num : NaN;
}

function getAttr(attrs: string, name: string): string | undefined {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(?:^|\\s)${escaped}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
  const match = attrs.match(re);
  if (!match) return undefined;
  return unescapeXml(match[1] ?? match[2] ?? '');
}

function parseTimedSpans(fragment: string, fallbackStart: number, fallbackEnd?: number): SyncedLyricWord[] {
  const words: SyncedLyricWord[] = [];
  const spanRe = /<span\b([^>]*)>([\s\S]*?)<\/span>/gi;
  let match: RegExpExecArray | null;

  while ((match = spanRe.exec(fragment)) !== null) {
    const attrs = match[1] || '';
    const innerRaw = match[2] || '';
    // Skip container spans that still contain nested spans (handled by caller)
    if (/<span\b/i.test(innerRaw)) continue;

    const beginRaw = getAttr(attrs, 'begin');
    const endRaw = getAttr(attrs, 'end');
    const start = parseTtmlTimestamp(beginRaw);
    const parsedEnd = parseTtmlTimestamp(endRaw);

    const text = unescapeXml(innerRaw.replace(/<[^>]+>/g, '')).trim();
    if (!text) continue;

    const afterIdx = match.index + match[0].length;
    const tail = fragment.slice(afterIdx);
    const nextSpanMatch = tail.match(/^(\s*)<span\b/i);
    const spaceAfter = nextSpanMatch
      ? nextSpanMatch[1].length > 0
      : !/^\s*$/.test(tail) && tail.trimStart().startsWith('<span')
        ? false
        : true;

    const wordStart = Number.isFinite(start) ? start : fallbackStart;
    const wordEnd = Number.isFinite(parsedEnd)
      ? Math.max(parsedEnd, wordStart + 0.04)
      : fallbackEnd !== undefined && fallbackEnd > wordStart
        ? fallbackEnd
        : wordStart + 0.25;

    words.push({
      text,
      start: wordStart,
      end: wordEnd,
      spaceAfter,
    });
  }

  return words;
}

function joinWords(words: SyncedLyricWord[]): string {
  let out = '';
  for (let i = 0; i < words.length; i++) {
    out += words[i].text;
    if (i < words.length - 1 && words[i].spaceAfter !== false) {
      out += ' ';
    }
  }
  return out.trim();
}

/**
 * Extracts nested `<span ttm:role="x-bg">...</span>` background vocal blocks
 * (supporting one level of nested syllable spans) and returns the remaining main HTML.
 */
function extractBackgroundSpans(pInner: string): { main: string; backgrounds: string[] } {
  const backgrounds: string[] = [];
  let main = '';
  let i = 0;
  const openRe = /<span\b[^>]*ttm:role\s*=\s*["']x-bg["'][^>]*>/gi;

  let match: RegExpExecArray | null;
  while ((match = openRe.exec(pInner)) !== null) {
    if (match.index < i) continue;
    main += pInner.slice(i, match.index);

    // Find matching closing </span> balancing nested <span> tags
    let depth = 1;
    let cursor = match.index + match[0].length;
    const contentStart = cursor;
    const tagRe = /<\/?span\b[^>]*>/gi;
    tagRe.lastIndex = cursor;

    let tagMatch: RegExpExecArray | null;
    while ((tagMatch = tagRe.exec(pInner)) !== null) {
      if (tagMatch[0].startsWith('</')) {
        depth -= 1;
        if (depth === 0) {
          backgrounds.push(pInner.slice(contentStart, tagMatch.index));
          cursor = tagMatch.index + tagMatch[0].length;
          break;
        }
      } else if (!tagMatch[0].endsWith('/>')) {
        depth += 1;
      }
    }

    if (depth !== 0) {
      // Unbalanced tag — keep remaining content as main text
      main += pInner.slice(match.index);
      return { main, backgrounds };
    }

    i = cursor;
    openRe.lastIndex = cursor;
  }

  main += pInner.slice(i);
  return { main, backgrounds };
}

/**
 * Parses Better Lyrics / Apple Music TTML XML into structured lines and
 * word/syllable timings without relying on browser DOMParser (safe in Node & browser).
 */
export function parseTtmlLyrics(ttml: string): ParsedTtmlLyrics {
  if (!ttml || typeof ttml !== 'string' || !ttml.includes('<p')) {
    return { plain: '', synced: [], hasWordTiming: false };
  }

  // Isolate <body>...</body> so <head>/<metadata> tags never leak into lyrics
  const bodyMatch = ttml.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  const scope = bodyMatch ? bodyMatch[1] : ttml;

  const synced: SyncedLyricLine[] = [];
  let hasWordTiming = false;

  const pRe = /<p\b([^>]*)>([\s\S]*?)<\/p>/gi;
  let match: RegExpExecArray | null;

  while ((match = pRe.exec(scope)) !== null) {
    const attrs = match[1] || '';
    const inner = match[2] || '';

    const lineStart = parseTtmlTimestamp(getAttr(attrs, 'begin'));
    const lineEndRaw = parseTtmlTimestamp(getAttr(attrs, 'end'));
    const lineEnd = Number.isFinite(lineEndRaw) ? lineEndRaw : undefined;
    const agent = getAttr(attrs, 'ttm:agent');
    const role = getAttr(attrs, 'ttm:role');

    const { main, backgrounds } = extractBackgroundSpans(inner);

    const words = parseTimedSpans(main, Number.isFinite(lineStart) ? lineStart : 0, lineEnd);
    const hasSpansWithTiming = words.length > 0 && /<span\b[^>]*begin\s*=/i.test(main);
    if (hasSpansWithTiming) hasWordTiming = true;

    const mainText = words.length > 0
      ? joinWords(words)
      : unescapeXml(main.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();

    if (mainText) {
      const effectiveStart = Number.isFinite(lineStart)
        ? lineStart
        : words[0]?.start ?? NaN;

      if (Number.isFinite(effectiveStart)) {
        synced.push({
          time: effectiveStart,
          end: lineEnd ?? (words.length > 0 ? words[words.length - 1].end : undefined),
          text: mainText,
          words: hasSpansWithTiming ? words : undefined,
          agent: agent || undefined,
          isBackground: role === 'x-bg' ? true : undefined,
        });
      }
    }

    // Parse any background vocal spans as secondary synced lines right after
    for (const bg of backgrounds) {
      const bgWords = parseTimedSpans(bg, Number.isFinite(lineStart) ? lineStart : 0, lineEnd);
      const bgHasTiming = bgWords.length > 0 && /<span\b[^>]*begin\s*=/i.test(bg);
      if (bgHasTiming) hasWordTiming = true;
      const bgText = bgWords.length > 0
        ? joinWords(bgWords)
        : unescapeXml(bg.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
      if (!bgText) continue;
      const bgStart = bgWords[0]?.start ?? (Number.isFinite(lineStart) ? lineStart : NaN);
      if (!Number.isFinite(bgStart)) continue;
      synced.push({
        time: bgStart,
        end: bgWords.length > 0 ? bgWords[bgWords.length - 1].end : lineEnd,
        text: bgText,
        words: bgHasTiming ? bgWords : undefined,
        agent: agent || undefined,
        isBackground: true,
      });
    }
  }

  synced.sort((a, b) => a.time - b.time || (a.isBackground ? 1 : 0) - (b.isBackground ? 1 : 0));

  const plain = synced.map((l) => l.text).join('\n');
  return { plain, synced, hasWordTiming };
}
