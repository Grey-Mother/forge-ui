import type { Told } from './voice.worker';

const LEAST_MS = 3500;
/** Reading speed, for when nothing is said aloud. */
const READ_MS = 62;
/** Between the last word and what comes next. */
const PAUSE_MS = 450;

type Sound = Blob | undefined;

let worker: Worker | undefined;
let onLoading: ((percent?: number) => void) | undefined;
const sounds = new Map<string, { sound: Promise<Sound>; settle: (sound?: Blob) => void }>();

/** As a person says it: "G M 7" and "2 hours", not "GM dash 7" and "2h". */
export const spoken = (text: string): string =>
  text
    .replace(
      /\b([A-Z]+)-(\d+)\b/g,
      (_, letters: string, n: string) => `${[...letters].join(' ')} ${n}`,
    )
    .replace(/\b(\d+)d\b/g, '$1 days')
    .replace(/\b(\d+)h\b/g, '$1 hours')
    .replace(/\b(\d+)m\b/g, '$1 minutes')
    .replace(/\b(\d+)s\b/g, '$1 seconds')
    .replace(/\b1 (day|hour|minute|second)s\b/g, '1 $1')
    .replace(/[“”`*_]/g, '');

function start(): Worker {
  const started = new Worker(new URL('./voice.worker.ts', import.meta.url), { type: 'module' });
  started.onmessage = ({ data }: MessageEvent<Told>) => {
    if ('loaded' in data) onLoading?.(data.loaded);
    else sounds.get(data.text)?.settle(data.sound);
  };
  started.onerror = () => {
    sounds.forEach(({ settle }) => settle());
    // A dead one never answers: the next text tries a new one.
    started.terminate();
    if (worker === started) worker = undefined;
  };

  return started;
}

/** Gets a text ready to be said, so that there is no silence before it. */
export function prepare(text: string): Promise<Sound> {
  const words: string = spoken(text);
  const known = sounds.get(words);
  if (known) return known.sound;
  let settle: (sound?: Blob) => void = () => undefined;
  const sound = new Promise<Sound>((resolve) => (settle = resolve));
  sounds.set(words, { sound, settle });
  worker ??= start();
  worker.postMessage(words);

  return sound;
}

/** Lets go of the voice and its memory. */
export function hush(): void {
  worker?.terminate();
  worker = undefined;
  sounds.clear();
}

/**
 * Says a text, or leaves the time to read it when it is muted or there is no voice, and then calls
 * `onEnd`. Gives back how to stop.
 */
export function speak(
  text: string,
  {
    isMuted,
    onEnd,
    onLoad,
  }: {
    isMuted: boolean;
    onEnd: () => void;
    /** How far the voice is, the first time; nothing once it speaks. */
    onLoad: (percent?: number) => void;
  },
): () => void {
  let isOver = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let audio: HTMLAudioElement | undefined;
  const endIn = (ms: number): void => {
    if (!isOver) timer = setTimeout(onEnd, ms);
  };
  const read = (): void => endIn(Math.max(LEAST_MS, text.length * READ_MS));
  const say = async (): Promise<void> => {
    const sound: Sound = await prepare(text);
    if (isOver) return;
    onLoad();
    if (!sound) {
      read();
      return;
    }
    audio = new Audio(URL.createObjectURL(sound));
    audio.onended = () => endIn(PAUSE_MS);
    // A page that was opened by its link may not make a sound before a click.
    await audio.play().catch(read);
  };
  onLoading = onLoad;
  if (isMuted) {
    onLoad();
    read();
  } else void say();

  return () => {
    isOver = true;
    clearTimeout(timer);
    audio?.pause();
    if (audio) URL.revokeObjectURL(audio.src);
  };
}
