// The voice of the tour: Kokoro, a small open model that reads aloud, run here in the browser and off
// the page's own thread. Only the model is fetched; the words stay on this computer.
import { env, KokoroTTS } from 'kokoro-js';
// NOTE: not exported by the package. From our own server; else the program would come from a CDN.
import wasm from '../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.jsep.wasm?url';

const MODEL = 'onnx-community/Kokoro-82M-v1.0-ONNX';
/** The best one it has. */
const VOICE = 'af_heart';
/** A breath between sentences. */
const BREATH_S = 0.3;
const RATE = 24_000;

export type Told = { text: string; sound?: Blob } | { loaded: number };

const tell = (told: Told): void => self.postMessage(told);

Object.assign(env, { wasmPaths: { wasm } });

async function load(): Promise<KokoroTTS> {
  const hasGpu: boolean =
    'gpu' in navigator && !!(await (navigator.gpu as GPU).requestAdapter().catch(() => null));

  // The small one is for a computer without a usable graphics chip, where the full one is too slow.
  return KokoroTTS.from_pretrained(MODEL, {
    device: hasGpu ? 'webgpu' : 'wasm',
    dtype: hasGpu ? 'fp32' : 'q8',
    progress_callback: (step) => {
      if (step.status === 'progress' && step.file.endsWith('.onnx'))
        tell({ loaded: step.progress });
    },
  });
}

/** One sentence at a time: the model cuts off what is too long for it. */
async function say(voice: KokoroTTS, text: string): Promise<Blob> {
  const parts: BlobPart[] = [];
  for (const { segment } of new Intl.Segmenter('en', { granularity: 'sentence' }).segment(text)) {
    if (!/\w/.test(segment)) continue;
    const { audio } = await voice.generate(segment.trim(), { voice: VOICE });
    const samples = Int16Array.from(audio, (v) => Math.max(-1, Math.min(1, v)) * 0x7fff);
    parts.push(samples, new Int16Array(BREATH_S * RATE));
  }

  return new Blob([header(new Blob(parts).size), ...parts], { type: 'audio/wav' });
}

/** What a WAV file of 16-bit sound in one channel begins with. */
function header(bytes: number): ArrayBuffer {
  const view = new DataView(new ArrayBuffer(44));
  const write = (at: number, word: string): void =>
    [...word].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  write(0, 'RIFF');
  view.setUint32(4, 36 + bytes, true);
  write(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, RATE, true);
  view.setUint32(28, RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, 'data');
  view.setUint32(40, bytes, true);

  return view.buffer;
}

const loading: Promise<KokoroTTS> = load();
let last: Promise<void> = Promise.resolve();

self.onmessage = ({ data: text }: MessageEvent<string>) => {
  last = last.then(async () => {
    const sound: Blob | undefined = await loading
      .then((voice) => say(voice, text))
      .catch((error: unknown) => {
        console.warn('The voice does not work here', error);

        return undefined;
      });
    tell({ text, sound });
  });
};
