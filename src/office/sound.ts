// What you hear in the office: recordings (the README says whose), as nothing made up sounds like
// them. Only footsteps are made on the spot. Nearer is louder, and it comes from the side where it
// happens.
import { Vector3, type PerspectiveCamera } from 'three';
import type { Point } from './floor';
import cheer1 from './assets/cheer1.mp3?url';
import cheer2 from './assets/cheer2.mp3?url';
import cheer3 from './assets/cheer3.mp3?url';
import click1 from './assets/click1.mp3?url';
import click2 from './assets/click2.mp3?url';
import popper from './assets/popper.mp3?url';
import sip1 from './assets/sip1.mp3?url';
import sip2 from './assets/sip2.mp3?url';
import slap1 from './assets/slap1.mp3?url';
import slap2 from './assets/slap2.mp3?url';
import slap3 from './assets/slap3.mp3?url';
import slap4 from './assets/slap4.mp3?url';
import slap5 from './assets/slap5.mp3?url';
import stamp from './assets/stamp.mp3?url';
import sweep1 from './assets/sweep1.mp3?url';
import sweep2 from './assets/sweep2.mp3?url';
import sweep3 from './assets/sweep3.mp3?url';
import swish from './assets/swish.mp3?url';
import truck from './assets/truck.mp3?url';
import typing1 from './assets/typing1.mp3?url';
import typing2 from './assets/typing2.mp3?url';
import typing3 from './assets/typing3.mp3?url';
import typing4 from './assets/typing4.mp3?url';

/** How far away a sound is half as loud: on foot, and from above, where everything is far. */
const HALF_M = { near: 2.2, above: 8 };
const LOUDNESS = 0.8;
const TOO_QUIET = 0.012;
/** These take turns. */
const SLAPS = [slap1, slap2, slap3, slap4, slap5];
const CHEERS = [cheer1, cheer2, cheer3];
const SWEEPS = [sweep1, sweep2, sweep3];
const TYPING = [typing1, typing2, typing3, typing4];
const CLICKS = [click1, click2];
const SIPS = [sip1, sip2];

const oneOf = (records: string[]): string => records[Math.floor(Math.random() * records.length)]!;

/** A sound that goes on, and how to end it early. */
export interface Heard {
  lasts: number;
  stop: () => void;
}
/** What happens at the dock is heard everywhere, so never from too far. */
const DOCK_LEAST = 0.45;

interface Burst {
  /** The colour of the noise, in Hz. */
  tone: number;
  lasts: number;
  loud: number;
  type?: BiquadFilterType;
}

export class Sound {
  private isOn = true;
  private isAllowed = false;
  private context?: AudioContext;
  private out?: GainNode;
  private noise?: AudioBuffer;
  private readonly records = new Map<string, AudioBuffer>();
  /** Whose turn it is. */
  private turns = { slap: 0, cheer: 0, sweep: 0 };
  private readonly ear = new Vector3();
  private readonly right = new Vector3(1, 0, 0);
  private half = HALF_M.above;

  /** NOTE: a browser allows sound only after a click or a key, so this waits for the first one. */
  wake(): void {
    this.isAllowed = true;
    if (!this.isOn) return;
    if (!this.context) this.start();
    void this.context?.resume();
  }

  setOn(isOn: boolean): void {
    this.isOn = isOn;
    if (isOn && this.isAllowed) this.wake();
    if (!isOn) this.rest();
  }

  /** Quiet while nobody can see the page. */
  rest(): void {
    void this.context?.suspend();
  }

  dispose(): void {
    void this.context?.close();
  }

  /** Hears from where the camera is. */
  listen(camera: PerspectiveCamera, isOnFoot: boolean): void {
    this.ear.setFromMatrixPosition(camera.matrixWorld);
    this.right.setFromMatrixColumn(camera.matrixWorld, 0);
    this.half = isOnFoot ? HALF_M.near : HALF_M.above;
  }

  typing(at: Point, isFast: boolean): Heard | undefined {
    return this.playClose(oneOf(TYPING), isFast ? 0.75 : 0.5, at, isFast ? 1.45 : 1);
  }

  click(at: Point): Heard | undefined {
    return this.playClose(oneOf(CLICKS), 0.4, at);
  }

  sip(at: Point): void {
    this.playClose(oneOf(SIPS), 0.6, at);
  }

  step(at?: Point): void {
    const tone: number = 170 + Math.random() * 60;
    this.burst(at, { tone, lasts: 0.09, loud: at ? 0.4 : 0.2, type: 'lowpass' });
  }

  smack(wait: number): void {
    this.play(SLAPS[this.turns.slap++ % SLAPS.length]!, 0.9, wait);
  }

  stamp(): void {
    this.play(stamp, 0.8, 0.12);
  }

  /** A hand through the air. */
  whoosh(): void {
    this.play(swish, 0.7, 0.05);
  }

  cheer(at: Point): void {
    this.play(CHEERS[this.turns.cheer++ % CHEERS.length]!, 1.3, 0.15, at);
  }

  pop(at: Point, wait: number): void {
    this.play(popper, 0.8, wait, at);
  }

  /** One stroke of a broom. */
  sweep(at: Point): void {
    this.playClose(SWEEPS[this.turns.sweep++ % SWEEPS.length]!, 0.35, at);
  }

  driveOff(at: Point): void {
    this.play(truck, 1.1, 0, at);
  }

  private async load(context: AudioContext): Promise<void> {
    const read = async (url: string): Promise<void> => {
      const file: ArrayBuffer = await (await fetch(url)).arrayBuffer();
      this.records.set(url, await context.decodeAudioData(file));
    };
    await Promise.all(
      [swish, popper, truck, stamp, SLAPS, CHEERS, SWEEPS, TYPING, CLICKS, SIPS].flat().map(read),
    );
  }

  private play(record: string, gain: number, wait: number, at?: Point): void {
    const { context: c, out } = this;
    const buffer: AudioBuffer | undefined = this.records.get(record);
    if (!c || !out || !buffer || !this.isHeard()) return;
    const { loud, side } = this.from(at);
    // Never twice quite the same.
    const playbackRate: number = 0.96 + Math.random() * 0.08;
    const source = new AudioBufferSourceNode(c, { buffer, playbackRate });
    source
      .connect(new GainNode(c, { gain: gain * Math.max(loud, DOCK_LEAST) }))
      .connect(new StereoPannerNode(c, { pan: side }))
      .connect(out);
    source.start(c.currentTime + wait);
  }

  /** Only for who stands near: a room full of it would get on your nerves. */
  private playClose(record: string, gain: number, at: Point, rate = 1): Heard | undefined {
    const { context: c, out } = this;
    const buffer: AudioBuffer | undefined = this.records.get(record);
    const { loud, side } = this.from(at, HALF_M.near);
    const heard: number = gain * loud * loud;
    if (!c || !out || !buffer || !this.isHeard() || heard < TOO_QUIET) return undefined;
    const playbackRate: number = rate * (0.94 + Math.random() * 0.12);
    const source = new AudioBufferSourceNode(c, { buffer, playbackRate });
    const volume = new GainNode(c, { gain: heard });
    source
      .connect(volume)
      .connect(new StereoPannerNode(c, { pan: side }))
      .connect(out);
    source.start();

    return {
      lasts: buffer.duration / playbackRate,
      stop: () => volume.gain.setTargetAtTime(0, c.currentTime, 0.015),
    };
  }

  private isHeard(): boolean {
    return this.isOn && this.context?.state === 'running';
  }

  private start(): void {
    const c = new AudioContext();
    this.context = c;
    // NOTE: one that does not load stays silent, and all else goes on.
    this.load(c).catch(() => undefined);
    this.out = new GainNode(c, { gain: LOUDNESS });
    this.out.connect(c.destination);
    this.noise = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const wave: Float32Array = this.noise.getChannelData(0);
    for (let i = 0; i < wave.length; i += 1) wave[i] = Math.random() * 2 - 1;
  }

  /** How loud something there is, and how far to the side. Without a place, it is right here. */
  private from(at?: Point, half = this.half): { loud: number; side: number } {
    if (!at) return { loud: 1, side: 0 };
    const [x, y, z] = [at.x - this.ear.x, 0.8 - this.ear.y, at.z - this.ear.z];
    const far: number = Math.hypot(x, y, z) || 1;
    const side: number = (x * this.right.x + z * this.right.z) / far;

    return { loud: 1 / (1 + (far / half) ** 2), side: side * 0.7 };
  }

  private burst(at: Point | undefined, { tone, lasts, loud, type }: Burst): void {
    const { context: c, out, noise } = this;
    const heard = this.from(at);
    if (!c || !out || !noise || !this.isHeard() || heard.loud < TOO_QUIET) return;
    const t: number = c.currentTime;
    const source = new AudioBufferSourceNode(c, { buffer: noise });
    const volume = new GainNode(c, { gain: 0 });
    volume.gain.setValueAtTime(loud * heard.loud, t);
    volume.gain.exponentialRampToValueAtTime(0.0001, t + lasts);
    source
      .connect(new BiquadFilterNode(c, { type: type ?? 'bandpass', frequency: tone, Q: 0.7 }))
      .connect(volume)
      .connect(new StereoPannerNode(c, { pan: heard.side }))
      .connect(out);
    source.start(t, Math.random() * (1 - lasts), lasts);
  }
}
