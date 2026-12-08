import {
  ChevronLeft,
  CornerDownRight,
  Ellipsis,
  Hand,
  Pause,
  Play,
  Plus,
  Redo2,
  RotateCcw,
  RotateCw,
  Trash2,
  Undo2,
} from 'lucide-react';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Menu, MenuHeader, MenuItem, MenuSeparator } from '@/components/Menu';
import { desktop } from '@/desktop';
import {
  activeLine,
  clearAll,
  clearWords,
  deleteLine,
  docFromLines,
  formatStamp,
  fromHere,
  insertLine,
  nextTapLine,
  nextWord,
  parseDoc,
  parseStamp,
  serializeDoc,
  setText,
  shiftLines,
  stampLine,
  stampWord,
  toggleSub,
  unsyncedCount,
  wordsOf,
  type EdDoc,
  type EdLine,
} from '@/lyrics/editor/doc';
import { setLyricsOffset, useLyricsOffsets } from '@/lyrics/local';
import { looksLikeKaraoke, parseProvider } from '@/lyrics/parse';
import { relookupLyrics, useLyrics } from '@/lyrics/useLyrics';
import { closeLyricsEditor, type LyricsEditorTarget } from '@/state/lyricsEditor';
import { getAudio, getPlayhead, usePlayer } from '@/state/player';
import { toast } from '@/state/toast';

/**
 * The lyrics editor: the whole window, for the songs the simple Earlier/Later
 * sync can't fix. Its document is ESLyric's LRC (lyrics/editor/doc.ts).
 *
 *  - Lines: tap Space as each line starts. Reference lines (translations) ride on the line above.
 *  - Words: tap Space as each word starts; Shift+Space marks where the line's singing stops.
 *  - Text: the LRC itself, for typing, pasting, or fixing words.
 *
 * Kept light for slow laptops: no lyric renderer, one plain list whose rows only
 * re-render when their own line changes, and one animation frame loop that writes
 * the clock straight into the DOM and runs only while the song plays.
 */

type Mode = 'line' | 'word' | 'text';

const HISTORY = 200;
const SEEK_MS = 2000;
const NUDGE_MS = 50;
const DELAY_KEY = 'avyra:lyrics-editor-delay';
const DELAYS = [0, 50, 100, 150, 200, 300];

function readDelay(): number {
  try {
    const v = Number(localStorage.getItem(DELAY_KEY));
    return DELAYS.includes(v) ? v : 0;
  } catch {
    return 0;
  }
}

const seekMs = (ms: number) => usePlayer.getState().seek(Math.max(0, ms) / 1000);

const nowMs = () => Math.round((getPlayhead()?.sec ?? getAudio()?.currentTime ?? 0) * 1000);

const typing = (t: EventTarget | null) => t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement;

/** Any provider's text, or a file's: TTML and QRC/YRC through the player's own parsers, the rest as LRC/SRT. */
function docFromText(text: string): EdDoc {
  const trimmed = text.trimStart();
  if (trimmed.startsWith('<') || looksLikeKaraoke(trimmed)) {
    const parsed = parseProvider(text);
    if (parsed) return docFromLines(parsed.lines, 0, parsed.lines.some((l) => l.timeMs > 0 || l.words.length));
  }
  return parseDoc(text);
}

function decodeFile(bytes: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

export default function LyricsEditor({ target }: { target: LyricsEditorTarget }) {
  const { videoId } = target;
  const lyrics = useLyrics();
  const [history, setHistory] = useState<{ past: EdDoc[]; doc: EdDoc | null; future: EdDoc[] }>({ past: [], doc: null, future: [] });
  const doc = history.doc;
  const [saved, setSaved] = useState('');
  const [mode, setMode] = useState<Mode>('line');
  const [sel, setSel] = useState(0);
  const [active, setActive] = useState(-1);
  const [editing, setEditing] = useState<number | null>(null);
  const [draft, setDraft] = useState('');
  const [rate, setRate] = useState(1);
  const [delay, setDelay] = useState(readDelay);
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);
  const playingThis = usePlayer((s) => s.nowPlaying?.videoId === videoId);
  const playing = usePlayer((s) => s.status === 'playing' || s.status === 'buffering');
  const durationSec = usePlayer((s) => (s.nowPlaying?.videoId === videoId ? s.nowPlaying.durationSec : 0));
  const deck = usePlayer((s) => s.deck);
  const listRef = useRef<HTMLOListElement>(null);
  const clockRef = useRef<HTMLSpanElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // The document opens once, from whatever the panel shows: the provider's lines with the listener's offset baked in.
  useEffect(() => {
    // useLyrics follows the playing song; another one's lyrics are no starting point.
    const own = usePlayer.getState().nowPlaying?.videoId === videoId;
    if (doc || (own && lyrics.isPending)) return;
    const result = own ? lyrics.data : null;
    const offset = useLyricsOffsets.getState().byTrack[videoId] ?? 0;
    const opened = result ? docFromLines(result.lines, offset, result.synced) : { tags: [], lines: [] };
    const text = serializeDoc(opened);
    setHistory({ past: [], doc: parseDoc(text), future: [] });
    // Nothing to save until something changes, unless an offset was baked in.
    setSaved(offset ? '' : text);
    if (result && !result.synced) toast('These lyrics have no timing yet. Play the song and tap Space as each line starts.');
  }, [doc, lyrics.isPending, lyrics.data, videoId]);

  const text = useMemo(() => (doc ? serializeDoc(doc) : ''), [doc]);
  const dirty = doc !== null && text !== saved;

  const commit = useCallback((next: EdDoc | ((d: EdDoc) => EdDoc)) => {
    setHistory((h) => {
      if (!h.doc) return h;
      const value = typeof next === 'function' ? next(h.doc) : next;
      if (value === h.doc) return h;
      return { past: [...h.past.slice(-HISTORY + 1), h.doc], doc: value, future: [] };
    });
  }, []);
  const undo = useCallback(
    () => setHistory((h) => (h.past.length && h.doc ? { past: h.past.slice(0, -1), doc: h.past.at(-1)!, future: [h.doc, ...h.future] } : h)),
    [],
  );
  const redo = useCallback(
    () => setHistory((h) => (h.future.length && h.doc ? { past: [...h.past, h.doc], doc: h.future[0]!, future: h.future.slice(1) } : h)),
    [],
  );

  // ---- The clock: written into the DOM each frame, React only hears when the active line changes.
  const docRef = useRef(doc);
  docRef.current = doc;
  useEffect(() => {
    if (!playingThis) return;
    let frame = 0;
    const paint = () => {
      const ms = nowMs();
      if (clockRef.current) clockRef.current.textContent = formatStamp(ms);
      if (barRef.current && durationSec > 0) barRef.current.style.transform = `scaleX(${Math.min(1, ms / (durationSec * 1000))})`;
      const d = docRef.current;
      if (d) setActive(activeLine(d, ms));
    };
    const loop = () => {
      paint();
      frame = requestAnimationFrame(loop);
    };
    const audio = getAudio();
    if (playing) frame = requestAnimationFrame(loop);
    else paint();
    // A seek while paused moves the clock without a frame loop.
    audio?.addEventListener('seeked', paint);
    return () => {
      cancelAnimationFrame(frame);
      audio?.removeEventListener('seeked', paint);
    };
  }, [playingThis, playing, durationSec, deck, doc]);

  // Slower playback for fast passages; back to normal when the editor closes.
  useEffect(() => {
    const audio = getAudio();
    if (audio && playingThis) audio.playbackRate = rate;
  }, [rate, deck, playingThis]);
  useEffect(
    () => () => {
      const audio = getAudio();
      if (audio) audio.playbackRate = 1;
    },
    [],
  );

  // The selected line stays in view as taps move it on.
  useLayoutEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${sel}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [sel]);

  // One object for every row, so a row only re-renders when its own line, selection or highlight changes.
  const rowActions = useMemo<RowActions>(
    () => ({
      select: setSel,
      edit: setEditing,
      seek: (i, t) => (seekMs(t), setSel(i)),
      text: (i, value) => (commit((d) => setText(d, i, value)), setEditing(null)),
      stamp: (i, t) => commit((d) => stampLine(d, i, t)),
      insert: (i) => (commit((d) => insertLine(d, i)), setSel(i + 1), setEditing(i + 1)),
      remove: (i) => commit((d) => deleteLine(d, i)),
      sub: (i) => commit((d) => toggleSub(d, i)),
    }),
    [commit],
  );
  const play = () => {
    if (!usePlayer.getState().nowPlaying || usePlayer.getState().status === 'playing') return;
    usePlayer.getState().togglePlay();
  };

  // ---- Actions -----------------------------------------------------------------------------

  /** The line the last tap stamped, so Backspace takes back exactly that one (even the song's last line). */
  const lastTap = useRef<number | null>(null);
  const tap = useCallback(
    (end = false) => {
      const d = docRef.current;
      if (!d || !d.lines.length || !playingThis) return;
      const at = Math.max(0, nowMs() - delay);
      const line = d.lines[sel];
      if (!line) return;
      if (mode === 'line') {
        commit(stampLine(d, sel, at));
        lastTap.current = sel;
        setSel(nextTapLine(d, sel));
        return;
      }
      if (end) {
        commit(stampWord(d, sel, wordsOf(line).length, at));
        return;
      }
      const k = nextWord(line);
      if (k === null || k === wordsOf(line).length) {
        // This line is done (or only its end is left): the next one starts.
        const next = nextTapLine(d, sel);
        if (next === sel) return;
        commit(stampWord(d, next, 0, at));
        setSel(next);
        return;
      }
      commit(stampWord(d, sel, k, at));
    },
    [commit, delay, mode, playingThis, sel],
  );

  const stepBack = useCallback(() => {
    const d = docRef.current;
    if (!d) return;
    const line = d.lines[sel];
    if (mode === 'word' && line?.words) {
      const k = nextWord(line);
      const last = k === null ? wordsOf(line).length : k - 1;
      if (last >= 0) return commit(stampWord(d, sel, last, null));
    }
    // Back one tap: the line last tapped (else the one above), unstamped and selected again.
    const before = (i: number) => {
      let j = i - 1;
      while (j > 0 && d.lines[j]?.sub) j--;
      return j;
    };
    const prev = lastTap.current ?? before(sel);
    if (prev < 0 || !d.lines[prev]) return;
    commit(mode === 'word' ? clearWords(stampLine(d, prev, null), prev) : stampLine(d, prev, null));
    lastTap.current = before(prev) >= 0 ? before(prev) : null;
    setSel(prev);
  }, [commit, mode, sel]);

  const playFrom = (i: number) => {
    const t = docRef.current?.lines[i]?.t;
    if (t === null || t === undefined) return;
    seekMs(t - 1000);
    play();
  };

  const save = async () => {
    if (!doc) return;
    const out = serializeDoc(doc);
    if (!desktop?.lyrics?.save) return exportFile();
    if (!(await desktop.lyrics.save(videoId, out).catch(() => false))) return toast('Couldn’t save the lyrics');
    // The offset is in the times now.
    setLyricsOffset(videoId, 0);
    relookupLyrics(videoId);
    setSaved(out);
    const left = unsyncedCount(doc);
    toast(left ? `Saved. ${left} line${left === 1 ? ' isn’t' : 's aren’t'} synced yet.` : 'Lyrics saved for this song');
  };

  const exportFile = async () => {
    if (!doc) return;
    const out = serializeDoc(doc);
    const name = [target.artist, target.title].filter(Boolean).join(' - ') || 'lyrics';
    if (desktop?.lyrics?.export) {
      if (await desktop.lyrics.export(videoId, out, name).catch(() => false)) toast('Lyrics exported');
      return;
    }
    const url = URL.createObjectURL(new Blob([out], { type: 'text/plain;charset=utf-8' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `${name}.lrc` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const openFile = async (file: File | undefined) => {
    if (!file || file.size > 2 * 1024 * 1024) return;
    const next = docFromText(decodeFile(await file.arrayBuffer()));
    if (!next.lines.length) return toast('No lyrics in that file');
    commit(next);
    setSel(0);
    if (mode === 'text') setDraft(serializeDoc(next));
  };

  const close = useCallback(() => (dirty ? setConfirmClose(true) : closeLyricsEditor()), [dirty]);

  const switchMode = (next: Mode) => {
    if (next === mode) return;
    if (mode === 'text') {
      const parsed = docFromText(draft);
      if (serializeDoc(parsed) !== text) commit(parsed);
      setSel((s) => Math.min(s, Math.max(0, parsed.lines.length - 1)));
    }
    if (next === 'text') setDraft(text);
    setEditing(null);
    setMode(next);
  };

  // ---- Keys --------------------------------------------------------------------------------

  const keys = useRef<(e: KeyboardEvent) => boolean>(() => false);
  keys.current = (e) => {
    if (!doc || menu || confirmClose) return false;
    const command = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    if (command && k === 's') return void save(), true;
    if (e.key === 'Escape') {
      if (editing !== null) return false;
      return close(), true;
    }
    if (typing(e.target)) return false;
    if (command && k === 'z') return (e.shiftKey ? redo() : undo()), true;
    if (command && k === 'y') return redo(), true;
    if (mode === 'text') return false;
    const last = doc.lines.length - 1;
    switch (e.key) {
      case ' ':
        return tap(e.shiftKey), true;
      case 'Backspace':
        return stepBack(), true;
      case 'Enter':
        if (command) return commit(insertLine(doc, sel)), setSel(sel + 1), setEditing(sel + 1), true;
        return playFrom(sel), true;
      case 'F2':
        return setEditing(sel), true;
      case 'Delete':
        if (!doc.lines.length) return true;
        return commit(deleteLine(doc, sel)), setSel(Math.max(0, Math.min(sel, last - 1))), true;
      case 'ArrowUp':
        return (lastTap.current = null), setSel(Math.max(0, sel - 1)), true;
      case 'ArrowDown':
        return (lastTap.current = null), setSel(Math.min(last, sel + 1)), true;
      case 'ArrowLeft':
      case 'ArrowRight': {
        const sign = e.key === 'ArrowLeft' ? -1 : 1;
        if (e.altKey) return commit(shiftLines(doc, e.shiftKey ? fromHere(doc, sel) : [sel], sign * NUDGE_MS)), true;
        return seekMs(nowMs() + sign * (e.shiftKey ? 5000 : SEEK_MS)), true;
      }
    }
    if (k === 'p' && !command) return usePlayer.getState().togglePlay(), true;
    if (k === 't' && !command) return commit(toggleSub(doc, sel)), true;
    return false;
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!keys.current(e)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    // Space would also click a focused button on release.
    const onKeyUp = (e: KeyboardEvent) => e.key === ' ' && !typing(e.target) && e.preventDefault();
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('keyup', onKeyUp, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('keyup', onKeyUp, true);
    };
  }, []);

  // ---- View --------------------------------------------------------------------------------

  const lines = doc?.lines ?? [];
  const synced = lines.filter((l) => l.t !== null || !l.text.trim()).length;
  const pill = 'inline-flex h-8 items-center gap-1.5 rounded-pill px-3 type-callout-emphasized transition-[background-color,color,scale] active:scale-95 disabled:opacity-35';
  const iconButton =
    'grid size-8 place-items-center rounded-pill text-secondary transition-[background-color,color,scale] hover:bg-quinary hover:text-primary active:scale-95 disabled:opacity-30 disabled:hover:bg-transparent';
  const top = desktop?.windowControls && desktop.platform !== 'darwin' ? 'pt-11' : 'pt-8';

  return createPortal(
    <div
      className={`fixed inset-0 z-[calc(var(--z-web-chrome)-1)] flex flex-col bg-page text-primary ${top}`}
      role="dialog"
      aria-modal="true"
      aria-label="Lyrics editor"
    >
      <header className="flex flex-none flex-wrap items-center gap-x-4 gap-y-2 border-b-[0.5px] border-divider px-5 pb-3">
        <button className={`${pill} -ml-2 text-key hover:bg-quinary`} onClick={close}>
          <ChevronLeft size={18} strokeWidth={2.4} /> Done
        </button>
        <div className="min-w-0 flex-1">
          <h1 className="truncate type-title-2-emphasized">Lyrics Editor</h1>
          <p className="truncate type-callout text-secondary">{[target.title, target.artist].filter(Boolean).join(' · ') || 'This song'}</p>
        </div>
        <div className="flex rounded-pill bg-quinary p-0.5" role="tablist" aria-label="Editing mode">
          {(
            [
              ['line', 'Lines'],
              ['word', 'Words'],
              ['text', 'Text'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              role="tab"
              aria-selected={mode === id}
              className={`h-7 rounded-pill px-3.5 type-callout-emphasized transition-colors ${
                mode === id ? 'bg-page text-primary shadow-[0_1px_4px_rgb(0_0_0/0.18)]' : 'text-secondary hover:text-primary'
              }`}
              onClick={() => switchMode(id)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-0.5">
          <button className={iconButton} aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!history.past.length} onClick={undo}>
            <Undo2 size={17} />
          </button>
          <button className={iconButton} aria-label="Redo" title="Redo (Ctrl+Y)" disabled={!history.future.length} onClick={redo}>
            <Redo2 size={17} />
          </button>
          <button className={iconButton} aria-label="More" aria-haspopup="menu" onClick={(e) => setMenu(e.currentTarget)}>
            <Ellipsis size={18} />
          </button>
          <button
            className={`${pill} ml-1.5 bg-key px-4 text-white hover:brightness-[1.08]`}
            disabled={!doc || (!dirty && !!desktop?.lyrics?.save)}
            title={desktop?.lyrics?.save ? 'Use these lyrics for this song (Ctrl+S)' : 'Download as .lrc (Ctrl+S)'}
            onClick={() => void save()}
          >
            {desktop?.lyrics?.save ? 'Save' : 'Download'}
          </button>
        </div>
      </header>

      {!playingThis && (
        <div className="mx-5 mt-3 flex flex-none items-center gap-3 rounded-[12px] bg-quinary px-4 py-2.5 type-callout text-secondary">
          <span className="flex-1">Another song is playing. Timing taps follow the music, so play this song to keep syncing.</span>
          <button className="flex-none type-callout-emphasized text-key" onClick={() => void usePlayer.getState().playVideo(videoId)}>
            Play This Song
          </button>
        </div>
      )}

      {!doc ? (
        <div className="grid flex-1 place-items-center type-callout text-secondary">Loading lyrics…</div>
      ) : mode === 'text' ? (
        <div className="flex min-h-0 flex-1 flex-col px-5 py-4">
          <textarea
            className="min-h-0 flex-1 resize-none rounded-[14px] bg-quinary p-4 font-mono text-[13px]/[22px] text-primary ring-1 ring-white/10 outline-none focus:ring-key/60"
            value={draft}
            spellCheck={false}
            placeholder={'[00:12.30]A line, as LRC\n[00:15.00]<00:15.00>Word <00:15.40>by <00:15.90>word<00:16.60>\nOr paste plain lyrics: they wait to be synced.'}
            onChange={(e) => setDraft(e.target.value)}
          />
          <p className="mt-2 type-footnote text-secondary">
            LRC, enhanced LRC (word stamps), SRT, TTML, QRC or plain text. A second line on the same stamp is a translation. Switch tabs to apply.
          </p>
        </div>
      ) : (
        <ol ref={listRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-3 [contain:strict]">
          {lines.length === 0 && (
            <li className="flex flex-col items-center gap-3 py-16 text-center type-callout text-secondary">
              <p>No lyrics yet. Paste them in Text, or open a file.</p>
              <button className={`${pill} bg-quinary text-primary`} onClick={() => switchMode('text')}>
                Write Lyrics
              </button>
            </li>
          )}
          {lines.map((l, i) => (
            <Row
              key={l.id}
              line={l}
              index={i}
              selected={i === sel}
              active={i === active}
              words={mode === 'word' && i === sel}
              editing={editing === i}
              act={rowActions}
            />
          ))}
        </ol>
      )}

      <footer className="flex flex-none flex-col gap-2 border-t-[0.5px] border-divider px-5 pt-3 pb-4">
        <div
          className="group relative h-1.5 cursor-pointer overflow-hidden rounded-pill bg-quinary"
          role="slider"
          aria-label="Position"
          aria-valuemin={0}
          aria-valuemax={Math.round(durationSec)}
          aria-valuenow={0}
          onPointerDown={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            if (durationSec > 0 && playingThis) seekMs(((e.clientX - box.left) / box.width) * durationSec * 1000);
          }}
        >
          <div ref={barRef} className="absolute inset-0 origin-left scale-x-0 bg-primary/80" />
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="flex items-center gap-0.5">
            <button className={iconButton} aria-label="Back 2 seconds" title="Back 2 s (←)" disabled={!playingThis} onClick={() => seekMs(nowMs() - SEEK_MS)}>
              <RotateCcw size={17} />
            </button>
            <button
              className="grid size-10 place-items-center rounded-pill bg-primary text-page transition-[scale] active:scale-95 disabled:opacity-35"
              aria-label={playing ? 'Pause' : 'Play'}
              title="Play / Pause (P)"
              disabled={!playingThis}
              onClick={() => usePlayer.getState().togglePlay()}
            >
              {playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" className="translate-x-px" />}
            </button>
            <button className={iconButton} aria-label="Forward 2 seconds" title="Forward 2 s (→)" disabled={!playingThis} onClick={() => seekMs(nowMs() + SEEK_MS)}>
              <RotateCw size={17} />
            </button>
          </div>
          <span className="type-callout-emphasized tabular-nums">
            {/* DM Sans has no tabular figures ("0" is twice as wide as "1"), so the clock gets a
                box as wide as its widest reading; otherwise everything after it jitters as it ticks. */}
            <span ref={clockRef} className="inline-block min-w-[4.7em] text-right">
              00:00.00
            </span>
            <span className="text-secondary"> / {formatStamp(durationSec * 1000).slice(0, 5)}</span>
          </span>
          <div className="flex rounded-pill bg-quinary p-0.5" role="group" aria-label="Speed">
            {[0.5, 0.75, 1].map((r) => (
              <button
                key={r}
                aria-pressed={rate === r}
                className={`h-6 rounded-pill px-2.5 type-caption-2 font-semibold tabular-nums transition-colors ${
                  rate === r ? 'bg-page text-primary shadow-[0_1px_4px_rgb(0_0_0/0.18)]' : 'text-secondary hover:text-primary'
                }`}
                onClick={() => setRate(r)}
              >
                {r}×
              </button>
            ))}
          </div>
          <span className="type-callout text-secondary tabular-nums">
            {synced}/{lines.length} synced
          </span>
          <span className="flex-1" />
          {mode !== 'text' && (
            <button
              className={`${pill} h-10 bg-key px-5 text-white hover:brightness-[1.08]`}
              disabled={!playingThis || !lines.length}
              title={mode === 'word' ? 'Stamp the next word (Space). Shift+Space ends the line.' : 'Stamp this line now (Space)'}
              onClick={() => tap()}
            >
              <Hand size={16} /> Tap {mode === 'word' ? 'Word' : 'Line'}
              <kbd className="ml-1 rounded-[5px] bg-white/20 px-1.5 type-caption-2">Space</kbd>
            </button>
          )}
        </div>
        {mode !== 'text' && (
          <p className="type-caption-2 text-secondary">
            {mode === 'word' ? 'Space next word · Shift+Space line ends · ' : 'Space stamp line · '}
            Backspace step back · Enter play from line · ↑↓ select · ←→ seek · Alt+←→ nudge 50 ms (Shift: this line and after) · T translation ·
            F2 edit · Ctrl+Enter new line · P play/pause
          </p>
        )}
      </footer>

      <input ref={fileRef} type="file" hidden accept=".lrc,.txt,.srt,.ttml,.xml,.qrc" onChange={(e) => (void openFile(e.target.files?.[0]), (e.target.value = ''))} />
      {menu && (
        <Menu anchor={menu} placement="below-end" onClose={() => setMenu(null)} label="Lyrics editor">
          <MenuItem onSelect={() => (setMenu(null), fileRef.current?.click())}>Open File…</MenuItem>
          <MenuItem onSelect={() => (setMenu(null), void exportFile())}>Export .lrc…</MenuItem>
          <MenuItem onSelect={() => (setMenu(null), void navigator.clipboard.writeText(text).then(() => toast('LRC copied')))}>Copy as LRC</MenuItem>
          <MenuSeparator />
          <MenuHeader>Tap Delay</MenuHeader>
          {DELAYS.map((ms) => (
            <MenuItem
              key={ms}
              checked={delay === ms}
              onSelect={() => {
                setMenu(null);
                setDelay(ms);
                try {
                  localStorage.setItem(DELAY_KEY, String(ms));
                } catch {
                  /* only a convenience */
                }
              }}
            >
              {ms ? `${ms} ms earlier` : 'None'}
            </MenuItem>
          ))}
          <MenuSeparator />
          <MenuItem destructive disabled={!doc} onSelect={() => (setMenu(null), doc && commit(clearAll(doc)), setSel(0))}>
            Clear All Timing
          </MenuItem>
        </Menu>
      )}
      {confirmClose && (
        <ConfirmDialog
          title="Discard your changes?"
          confirmLabel="Discard"
          cancelLabel="Keep Editing"
          onConfirm={() => closeLyricsEditor()}
          onCancel={() => setConfirmClose(false)}
        >
          The lyrics have changed since they were last saved. {desktop?.lyrics?.save ? 'Save' : 'Download'} them first to keep them.
        </ConfirmDialog>
      )}
    </div>,
    document.body,
  );
}

interface RowActions {
  select: (i: number) => void;
  edit: (i: number | null) => void;
  seek: (i: number, t: number) => void;
  text: (i: number, text: string) => void;
  stamp: (i: number, t: number | null) => void;
  insert: (i: number) => void;
  remove: (i: number) => void;
  sub: (i: number) => void;
}

const Row = memo(function Row({
  line,
  index,
  selected,
  active,
  words,
  editing,
  act,
}: {
  line: EdLine;
  index: number;
  selected: boolean;
  active: boolean;
  words: boolean;
  editing: boolean;
  act: RowActions;
}) {
  const [stampDraft, setStampDraft] = useState<string | null>(null);
  const tool =
    'grid size-7 place-items-center rounded-pill text-secondary opacity-0 transition-[opacity,background-color,color] group-hover/row:opacity-100 hover:bg-quaternary hover:text-primary focus-visible:opacity-100';
  return (
    <li
      data-index={index}
      className={`group/row relative flex items-center gap-3 rounded-[10px] py-1.5 pr-2 [contain-intrinsic-size:auto_40px] [content-visibility:auto] ${
        line.sub ? 'pl-8' : 'pl-2'
      } ${selected ? 'bg-quinary ring-1 ring-key/50' : 'hover:bg-quinary/60'}`}
      onPointerDown={() => act.select(index)}
      onDoubleClick={() => act.edit(index)}
    >
      {active && <span className="absolute inset-y-2 left-0 w-[3px] rounded-pill bg-key" aria-hidden="true" />}
      {stampDraft !== null ? (
        <input
          autoFocus
          className="w-[78px] flex-none rounded-[6px] bg-page px-1.5 py-0.5 font-mono text-[13px] tabular-nums outline-none ring-1 ring-key/60"
          value={stampDraft}
          onChange={(e) => setStampDraft(e.target.value)}
          onBlur={() => setStampDraft(null)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              const t = stampDraft.trim() ? parseStamp(stampDraft) : null;
              if (t !== null || !stampDraft.trim()) act.stamp(index, t);
              setStampDraft(null);
            } else if (e.key === 'Escape') setStampDraft(null);
            e.stopPropagation();
          }}
        />
      ) : (
        <button
          type="button"
          tabIndex={-1}
          className={`w-[78px] flex-none rounded-[6px] px-1.5 py-0.5 text-left font-mono text-[13px] tabular-nums transition-colors hover:bg-quaternary ${
            line.t === null ? 'text-tertiary' : active ? 'text-key' : 'text-secondary'
          }`}
          title={line.sub ? 'Shares the stamp of the line above' : 'Click to play from here · double-click to type a time'}
          onClick={() => line.t !== null && act.seek(index, line.t)}
          onDoubleClick={(e) => (e.stopPropagation(), setStampDraft(line.t === null ? '' : formatStamp(line.t)))}
        >
          {line.t === null ? '--:--.--' : formatStamp(line.t)}
        </button>
      )}
      <div className="min-w-0 flex-1">
        {editing ? (
          <input
            autoFocus
            className="w-full rounded-[6px] bg-page px-2 py-0.5 type-body outline-none ring-1 ring-key/60"
            defaultValue={line.text}
            onBlur={(e) => (e.currentTarget.dataset.cancel ? act.edit(null) : act.text(index, e.target.value))}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
              else if (e.key === 'Escape') (e.currentTarget.dataset.cancel = '1'), e.currentTarget.blur();
              e.stopPropagation();
            }}
          />
        ) : words ? (
          <WordChips line={line} />
        ) : (
          <p
            className={`truncate ${line.sub ? 'type-callout' : 'type-body'} ${
              !line.text ? 'italic text-tertiary' : active ? 'font-semibold text-primary' : line.sub ? 'text-secondary' : 'text-primary/80'
            }`}
          >
            {line.sub && <CornerDownRight size={13} className="mr-1.5 inline -translate-y-px text-tertiary" />}
            {line.text || 'Instrumental'}
            {line.words && !line.sub && <span className="ml-2 align-middle type-caption-2 font-semibold text-key">WORDS</span>}
          </p>
        )}
      </div>
      <div className="flex flex-none items-center">
        <button type="button" tabIndex={-1} className={tool} title="Translation line (T): shares the stamp above" onClick={() => act.sub(index)}>
          <CornerDownRight size={14} />
        </button>
        <button type="button" tabIndex={-1} className={tool} title="New line below (Ctrl+Enter)" onClick={() => act.insert(index)}>
          <Plus size={15} />
        </button>
        <button type="button" tabIndex={-1} className={tool} title="Delete line (Delete)" onClick={() => act.remove(index)}>
          <Trash2 size={14} />
        </button>
      </div>
    </li>
  );
});

/** The selected line's words in Words mode: stamped ones lit, the next one to tap ringed. */
function WordChips({ line }: { line: EdLine }) {
  const list = wordsOf(line);
  const next = nextWord(line);
  return (
    <p className="flex flex-wrap items-baseline gap-x-0.5 gap-y-1 type-body">
      {list.map((w, k) => (
        <span
          key={k}
          title={w.t === null ? 'Not tapped yet' : formatStamp(w.t)}
          className={`rounded-[5px] px-1 transition-colors ${
            k === next ? 'bg-key/25 text-primary ring-1 ring-key' : w.t !== null ? 'bg-key/12 text-primary' : 'text-secondary'
          }`}
        >
          {w.text.trimEnd()}
        </span>
      ))}
      <span
        className={`ml-1 rounded-[5px] px-1 type-caption-2 ${next === list.length ? 'ring-1 ring-key text-primary' : line.end !== null ? 'text-key' : 'text-tertiary'}`}
        title="Where the singing stops (Shift+Space)"
      >
        {line.end !== null ? `end ${formatStamp(line.end)}` : 'end'}
      </span>
    </p>
  );
}
