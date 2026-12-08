import type { LyricLine } from '../model';

/**
 * The lyrics editor's document: LRC as ESLyric (foobar2000) reads and writes it.
 *
 *   [ti:Title]                         metadata tags, kept as they are
 *   [00:12.30]A plain line             line-synced
 *   [00:15.00]<00:15.00>Word <00:15.40>by <00:15.90>word<00:16.60>
 *                                      word-synced (enhanced LRC); the last stamp ends the line
 *   [00:15.00]A translation            a second line on the same stamp: ESLyric's reference line.
 *                                      Here it's a "sub" line, it rides on the one above.
 *
 * `[00:12.00][00:45.00]Chorus` is opened as one line per stamp, and an `[offset:]` is baked
 * into the times, so what's saved is what plays. SRT captions open too (cue starts, with a
 * blank line where a cue ends well before the next).
 *
 * Every operation returns a new document, which is all the undo history needs.
 */

export interface EdWord {
  /** null until tapped. */
  t: number | null;
  /** As written, trailing space included, so the words join back into the line. */
  text: string;
}

export interface EdLine {
  id: number;
  /** null until synced. */
  t: number | null;
  text: string;
  /** Word timing (enhanced LRC); null for a line-synced line. */
  words: EdWord[] | null;
  /** The closing word stamp: when the last word stops. */
  end: number | null;
  /** A reference line (translation, romanisation): written on the stamp of the line above. */
  sub: boolean;
}

export interface EdDoc {
  tags: [string, string][];
  lines: EdLine[];
}

let nextId = 1;
const mk = (t: number | null, text: string, extra: Partial<EdLine> = {}): EdLine => ({
  id: nextId++,
  t,
  text,
  words: null,
  end: null,
  sub: false,
  ...extra,
});

// ---- Time -------------------------------------------------------------------------------------

/** mm:ss.xx, centiseconds, the form every LRC reader takes. */
export function formatStamp(ms: number): string {
  const cs = Math.max(0, Math.round(ms / 10));
  const m = Math.floor(cs / 6000);
  return `${String(m).padStart(2, '0')}:${String(Math.floor(cs / 100) % 60).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`;
}

/** "1:05.3" or "12.30": a typed time, or null. */
export function parseStamp(text: string): number | null {
  const m = /^\s*(?:(\d{1,3}):)?(\d{1,2}(?:\.\d{1,3})?)\s*$/.exec(text);
  if (!m) return null;
  return Math.round((Number(m[1] ?? 0) * 60 + Number(m[2])) * 1000);
}

const stampMs = (m: string, s: string, f: string) => Number(m) * 60_000 + Number(s) * 1000 + (f.length === 3 ? Number(f) : Number(f.padEnd(2, '0')) * 10);

// ---- Reading ----------------------------------------------------------------------------------

const LINE_STAMP = /^\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/;
const WORD_STAMP = /<(\d{1,3}):(\d{1,2})[.:](\d{1,3})>/g;
const TAG = /^\[([A-Za-z#]+):(.*)\]$/;
const SRT_TIME = /(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})\s*-->\s*(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})/;

/** A line's body: its words, when it carries `<mm:ss.xx>` stamps. */
function readBody(body: string): Pick<EdLine, 'text' | 'words' | 'end'> {
  const marks = [...body.matchAll(WORD_STAMP)];
  if (!marks.length) return { text: body.trim(), words: null, end: null };
  const lead = body.slice(0, marks[0]!.index).trim();
  const words: EdWord[] = [];
  let end: number | null = null;
  marks.forEach((mark, i) => {
    const t = stampMs(mark[1]!, mark[2]!, mark[3]!);
    const text = body.slice(mark.index! + mark[0].length, marks[i + 1]?.index ?? body.length);
    if (text.trim()) words.push({ t, text: text.replace(/^\s+/, '') });
    else if (i === marks.length - 1) end = t;
    // A stamp followed only by a space is a word's own end: the next word's stamp says the same.
  });
  if (lead) words.unshift({ t: words[0]?.t ?? null, text: lead + ' ' });
  const text = words.map((w) => w.text).join('').trim();
  return { text, words: words.length ? words : null, end };
}

function fromSrt(text: string): EdDoc {
  const lines: EdLine[] = [];
  const cues = text.replace(/\r/g, '').split(/\n\s*\n/);
  let lastEnd = -1;
  for (const cue of cues) {
    const rows = cue.split('\n');
    const at = rows.findIndex((r) => SRT_TIME.test(r));
    if (at < 0) continue;
    const m = SRT_TIME.exec(rows[at]!)!;
    const start = (+m[1]! * 3600 + +m[2]! * 60 + +m[3]!) * 1000 + +m[4]!.padEnd(3, '0');
    const end = (+m[5]! * 3600 + +m[6]! * 60 + +m[7]!) * 1000 + +m[8]!.padEnd(3, '0');
    const words = rows
      .slice(at + 1)
      .join(' ')
      .replace(/<[^>]+>|\{[^}]+\}/g, '')
      .trim();
    if (!words) continue;
    if (lastEnd >= 0 && start - lastEnd > 1500) lines.push(mk(lastEnd, ''));
    lines.push(mk(start, words));
    lastEnd = end;
  }
  if (lastEnd >= 0) lines.push(mk(lastEnd, ''));
  return { tags: [], lines };
}

export const looksLikeSrt = (text: string) => SRT_TIME.test(text) && !LINE_STAMP.test(text.trimStart());

/** Any LRC (plain, enhanced, ESLyric's reference lines), SRT, or plain text (every line unsynced). */
export function parseDoc(text: string): EdDoc {
  if (looksLikeSrt(text)) return fromSrt(text);
  const tags: [string, string][] = [];
  const rows: { t: number | null; order: number; line: EdLine }[] = [];
  let offset = 0;
  let order = 0;
  for (const raw of text.replace(/^﻿/, '').split(/\r?\n/)) {
    const trimmed = raw.trim();
    const stamps: number[] = [];
    let rest = trimmed;
    for (let m = LINE_STAMP.exec(rest); m; m = LINE_STAMP.exec(rest)) {
      stamps.push(stampMs(m[1]!, m[2]!, m[3] ?? '0'));
      rest = rest.slice(m[0].length);
    }
    if (!stamps.length) {
      const tag = TAG.exec(trimmed);
      if (tag) {
        if (tag[1]!.toLowerCase() === 'offset') offset = Number(tag[2]) || 0;
        else tags.push([tag[1]!, tag[2]!.trim()]);
        continue;
      }
      // Unstamped words wait to be synced; blank rows in a plain text are just spacing.
      if (trimmed) rows.push({ t: null, order: order++, line: mk(null, trimmed) });
      continue;
    }
    for (const t of stamps) rows.push({ t, order: order++, line: mk(t, '', readBody(rest)) });
  }
  // A fully stamped file goes in time order (stable, so a reference line stays under its original,
  // and `[a][b]Chorus` lands at both). One still being synced keeps the order it was written in.
  if (rows.every((r) => r.t !== null)) rows.sort((a, b) => a.t! - b.t! || a.order - b.order);
  const lines = rows.map((r) => r.line);
  // ESLyric: a line on the same stamp as the one above is its reference line.
  for (let i = 1; i < lines.length; i++) {
    const prev = lines[i - 1]!;
    const cur = lines[i]!;
    if (cur.t !== null && cur.t === prev.t && cur.text && prev.text) cur.sub = true;
  }
  // [offset:+ms] shows the lyrics sooner: bake it in.
  return offset ? shiftLines({ tags, lines }, lines.map((_, i) => i), -offset) : { tags, lines };
}

/** The player's lines (any provider, TTML included) as a document, shifted by the listener's sync offset. */
export function docFromLines(source: LyricLine[], offsetMs: number, synced: boolean): EdDoc {
  const at = (t: number) => Math.max(0, t + offsetMs);
  const lines: EdLine[] = [];
  for (const l of source) {
    if (!synced) {
      if (l.text.trim()) lines.push(mk(null, l.text.trim()));
      continue;
    }
    let words: EdWord[] | null = l.words.length ? l.words.map((w, i) => ({ t: at(w.startMs), text: w.text + (i < l.words.length - 1 ? ' ' : '') })) : null;
    let end = l.words.length ? at(l.words.at(-1)!.endMs) : null;
    let text = l.text;
    if (l.background?.text) {
      // The answering vocal, in brackets the way LRC writes it (and the parser splits it back out).
      if (words) {
        words[words.length - 1]!.text += ' ';
        words = [...words, { t: at(l.background.words[0]?.startMs ?? l.background.timeMs), text: `(${l.background.text})` }];
        end = Math.max(end ?? 0, at(l.background.words.at(-1)?.endMs ?? l.background.timeMs));
      }
      text = `${text} (${l.background.text})`;
    }
    lines.push(mk(at(l.timeMs), text, { words, end }));
  }
  return { tags: [], lines };
}

// ---- Writing ----------------------------------------------------------------------------------

export function serializeDoc(doc: EdDoc): string {
  const out = doc.tags.map(([k, v]) => `[${k}:${v}]`);
  let parent: number | null = null;
  for (const l of doc.lines) {
    const t = l.sub ? (parent ?? l.t) : l.t;
    if (!l.sub) parent = l.t;
    const stamp = t === null ? '' : `[${formatStamp(t)}]`;
    if (l.words?.some((w) => w.t !== null) && t !== null) {
      const body = l.words.map((w) => (w.t === null ? w.text : `<${formatStamp(w.t)}>${w.text}`)).join('');
      out.push(`${stamp}${body.trimEnd()}${l.end !== null ? `<${formatStamp(l.end)}>` : ''}`);
    } else out.push(stamp + l.text);
  }
  return out.join('\n') + '\n';
}

// ---- Editing ----------------------------------------------------------------------------------

const replace = (doc: EdDoc, i: number, patch: Partial<EdLine>): EdDoc => ({
  ...doc,
  lines: doc.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)),
});

/** Stamps line [i] at [t]; its reference lines follow it. */
export function stampLine(doc: EdDoc, i: number, t: number | null): EdDoc {
  const line = doc.lines[i];
  if (!line) return doc;
  const time = t === null ? null : Math.max(0, Math.round(t));
  // A word-synced line keeps its words where they are relative to each other.
  const by = time !== null && line.t !== null ? time - line.t : 0;
  const words = line.words && by ? line.words.map((w) => ({ ...w, t: w.t === null ? null : Math.max(0, w.t + by) })) : line.words;
  const end = line.end !== null && by ? Math.max(0, line.end + by) : line.end;
  let next = replace(doc, i, { t: time, words: time === null ? null : words, end: time === null ? null : end });
  for (let j = i + 1; next.lines[j]?.sub; j++) next = replace(next, j, { t: time });
  return next;
}

/** Moves [indices] by [ms]; nothing goes before 0. */
export function shiftLines(doc: EdDoc, indices: number[], ms: number): EdDoc {
  if (!ms) return doc;
  const pick = new Set(indices);
  const at = (t: number | null) => (t === null ? null : Math.max(0, Math.round(t + ms)));
  return {
    ...doc,
    lines: doc.lines.map((l, i) =>
      pick.has(i) ? { ...l, t: at(l.t), end: at(l.end), words: l.words?.map((w) => ({ ...w, t: at(w.t) })) ?? null } : l,
    ),
  };
}

/** Lines [from] to the end: the "shift everything after here" move. */
export const fromHere = (doc: EdDoc, from: number) => doc.lines.map((_, i) => i).filter((i) => i >= from);

/** New text for a line. Word timing survives only if the words are unchanged. */
export function setText(doc: EdDoc, i: number, text: string): EdDoc {
  const line = doc.lines[i];
  if (!line || line.text === text) return doc;
  return replace(doc, i, { text, words: null, end: null });
}

export function insertLine(doc: EdDoc, after: number, text = ''): EdDoc {
  const lines = [...doc.lines];
  lines.splice(after + 1, 0, mk(null, text));
  return { ...doc, lines };
}

export function deleteLine(doc: EdDoc, i: number): EdDoc {
  return { ...doc, lines: doc.lines.filter((_, j) => j !== i) };
}

export function toggleSub(doc: EdDoc, i: number): EdDoc {
  const line = doc.lines[i];
  if (!line || i === 0) return doc;
  const sub = !line.sub;
  // Riding on the line above means taking its stamp.
  return replace(doc, i, { sub, t: sub ? (doc.lines.slice(0, i).findLast((l) => !l.sub)?.t ?? line.t) : line.t, words: sub ? null : line.words });
}

export function clearAll(doc: EdDoc): EdDoc {
  return { ...doc, lines: doc.lines.map((l) => ({ ...l, t: null, words: null, end: null })) };
}

const UNSPACED = /[㐀-鿿぀-ヿ가-힯　-〿＀-￯]/;

/** The pieces a line is tapped in: words, and each Han, kana or Hangul character on its own. */
export function splitWords(text: string): EdWord[] {
  const words: EdWord[] = [];
  for (const part of text.match(/\S+\s*/g) ?? []) {
    if (!UNSPACED.test(part)) {
      words.push({ t: null, text: part });
      continue;
    }
    // "愛してる " → 愛, し, て, る plus the space on the last.
    const chars = [...part.trimEnd()];
    const tail = part.slice(part.trimEnd().length);
    let run = '';
    chars.forEach((c, k) => {
      run += c;
      const next = chars[k + 1];
      if (UNSPACED.test(c) || !next || UNSPACED.test(next)) {
        words.push({ t: null, text: run + (k === chars.length - 1 ? tail : '') });
        run = '';
      }
    });
  }
  return words;
}

/** The line's words, split from its text if it has none yet. */
export const wordsOf = (line: EdLine): EdWord[] => line.words ?? splitWords(line.text);

/**
 * Stamps word [w] of line [i] at [t]; the first word also sets the line's stamp.
 * [w] equal to the word count stamps the end. Tapping a word clears every
 * stamp after it: a re-tap starts that part of the line again.
 */
export function stampWord(doc: EdDoc, i: number, w: number, t: number | null): EdDoc {
  const line = doc.lines[i];
  if (!line) return doc;
  const time = t === null ? null : Math.max(0, Math.round(t));
  const words = wordsOf(line).map((word, k) => (k === w ? { ...word, t: time } : k > w && time !== null ? { ...word, t: null } : word));
  const end = w >= words.length ? time : time !== null ? null : line.end;
  let next = replace(doc, i, { words, end });
  if (w === 0 && time !== null) next = { ...next, lines: next.lines.map((l, j) => (j === i ? { ...l, t: time } : l)) };
  for (let j = i + 1; next.lines[j]?.sub; j++) next = replace(next, j, { t: next.lines[i]!.t });
  return next;
}

export function clearWords(doc: EdDoc, i: number): EdDoc {
  return replace(doc, i, { words: null, end: null });
}

/** The next word of line [i] still to tap: its index, or the word count when only the end is left, or null when done. */
export function nextWord(line: EdLine): number | null {
  const words = wordsOf(line);
  const k = words.findIndex((w) => w.t === null);
  if (k >= 0) return k;
  return line.end === null ? words.length : null;
}

/** The line sung at [ms]: the last stamped, non-reference line at or before it. -1 before the first. */
export function activeLine(doc: EdDoc, ms: number): number {
  let found = -1;
  doc.lines.forEach((l, i) => {
    if (!l.sub && l.t !== null && l.t <= ms && (found < 0 || l.t >= doc.lines[found]!.t!)) found = i;
  });
  return found;
}

export const unsyncedCount = (doc: EdDoc) => doc.lines.filter((l) => l.t === null && l.text.trim()).length;

/** The next line a tap should stamp after [i]: reference lines ride along, so they're skipped. */
export function nextTapLine(doc: EdDoc, i: number): number {
  let j = i + 1;
  while (doc.lines[j]?.sub) j++;
  return Math.min(j, doc.lines.length - 1);
}
