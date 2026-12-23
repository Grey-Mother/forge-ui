import { RAD, ease, mix, type Point } from './signInScene';

/** The 0 of the 404 is an orbit: its middle, its radius, and the angle where the agent slipped off. */
const MIDDLE: Point = [320, 180];
const RADIUS: number = 84;
const SLIPPED_AT: number = -125;
/** Degrees missing from the ring while the agent is away. */
const GAP: number = 23;

const onRing = (degrees: number): Point => [
  MIDDLE[0] + RADIUS * Math.cos(degrees * RAD),
  MIDDLE[1] + RADIUS * Math.sin(degrees * RAD),
];
const EXIT: Point = onRing(SLIPPED_AT);
/** Straight on from where it left the ring: what bends its way out. */
const BEND: Point = [
  EXIT[0] - Math.sin(SLIPPED_AT * RAD) * RADIUS,
  EXIT[1] + Math.cos(SLIPPED_AT * RAD) * RADIUS,
];

const at = ([x, y]: Point): string => `${x.toFixed(2)} ${y.toFixed(2)}`;
const px = ([x, y]: Point): string => `translate(${x.toFixed(2)}px,${y.toFixed(2)}px)`;

function part(root: Element, name: string): HTMLElement | SVGElement {
  const el = root.querySelector<HTMLElement | SVGElement>(`[data-${name}]`);
  if (!el) throw new Error(`The 404 drawing has no ${name}`);

  return el;
}

/** Moves the 404's agent, frame by frame. It writes to the elements, so React renders once. */
export class LostMotion {
  private readonly root: HTMLElement;
  private readonly agent: HTMLElement | SVGElement;
  private readonly eyes: HTMLElement | SVGElement;
  private readonly ring: HTMLElement | SVGElement;
  private readonly trail: HTMLElement | SVGElement;
  private readonly home: HTMLElement | SVGElement;
  private readonly still: boolean = matchMedia('(prefers-reduced-motion: reduce)').matches;
  private readonly listening = new AbortController();
  private raf: number = 0;
  private last: number = 0;
  private time: number = 0;
  private pointer?: Point;
  private gaze: Point = [0, 0];

  private caught: boolean = false;
  /** 1 is lost in space, 0 is on the ring; and how many degrees it went round since it came back. */
  private away: number = 1;
  private round: number = 0;

  constructor(root: HTMLElement) {
    this.root = root;
    this.agent = part(root, 'agent');
    this.eyes = part(root, 'eyes');
    this.ring = part(root, 'ring');
    this.trail = part(root, 'trail');
    this.home = part(root, 'home');
  }

  start(): void {
    const { signal } = this.listening;
    this.root.addEventListener('pointermove', (e) => (this.pointer = [e.clientX, e.clientY]), {
      signal,
    });
    this.root.addEventListener('pointerleave', () => (this.pointer = undefined), { signal });
    this.draw();
    if (!this.still) this.raf = requestAnimationFrame(this.frame);
  }

  stop(): void {
    cancelAnimationFrame(this.raf);
    this.listening.abort();
  }

  /** Brings the agent back to its ring, or lets it go. */
  hold(caught: boolean): void {
    this.caught = caught;
    if (!this.still) return;
    this.away = caught ? 0 : 1;
    this.draw();
  }

  /** Moves everything on by `dt` seconds. */
  step(dt: number): void {
    this.time += dt;
    this.fly(dt);
    this.look(dt);
    this.draw();
  }

  private readonly frame = (now: number): void => {
    this.raf = requestAnimationFrame(this.frame);
    const dt: number = Math.min(0.05, (now - (this.last || now)) / 1000);
    this.last = now;
    this.step(dt);
  };

  /** Home, it circles. It leaves the ring only where it first slipped off, so it goes round to there. */
  private fly(dt: number): void {
    if (this.caught || this.home.matches(':hover, :focus')) {
      if (this.away > 0) this.away = Math.max(0, this.away - dt / 0.85);
      else this.round = (this.round + dt * 62) % 360;
      return;
    }
    if (this.away === 0 && this.round > 0) {
      this.round += dt * 260;
      if (this.round < 360) return;
    }
    this.round = 0;
    this.away = Math.min(1, this.away + dt / 1.5);
  }

  /** The eyes follow the pointer, and wander without one. */
  private look(dt: number): void {
    let to: Point = [Math.sin(this.time * 0.55) * 6, Math.cos(this.time * 0.4) * 3];
    if (this.pointer) {
      const box: DOMRect = this.agent.getBoundingClientRect();
      const x: number = this.pointer[0] - box.left - box.width / 2;
      const y: number = this.pointer[1] - box.top - box.height / 2;
      const far: number = Math.hypot(x, y) || 1;
      const reach: number = 8 * Math.min(1, far / 60);
      to = [(x / far) * reach, (y / far) * reach];
    }
    const l: number = Math.min(1, dt * 9);
    this.gaze = [mix(this.gaze[0], to[0], l), mix(this.gaze[1], to[1], l)];
  }

  private draw(): void {
    const t: number = this.time;
    const u: number = ease(this.away);
    const v: number = 1 - u;
    const lost: Point = [412 + Math.sin(t * 0.8) * 13, 42 + Math.sin(t * 1.25 + 1) * 8];
    const along = (i: 0 | 1): number => v * v * EXIT[i] + 2 * v * u * BEND[i] + u * u * lost[i];
    const flown: Point = [along(0), along(1)];
    const place: Point = this.away > 0 ? flown : onRing(SLIPPED_AT + this.round);
    this.agent.style.transform = `${px(place)} rotate(${(Math.sin(t * 0.9) * 9 * u).toFixed(2)}deg)`;
    this.eyes.style.transform = px(this.gaze);

    // The ring closes as the agent comes back. Two arcs: one cannot go all the way round.
    const gap: number = GAP * u;
    const arc = (degrees: number): string => `A${RADIUS} ${RADIUS} 0 0 1 ${at(onRing(degrees))}`;
    this.ring.setAttribute(
      'd',
      `M${at(onRing(SLIPPED_AT + gap))}${arc(SLIPPED_AT + 180 + gap / 2)}${arc(SLIPPED_AT)}`,
    );
    const bend: Point = [mix(EXIT[0], BEND[0], u), mix(EXIT[1], BEND[1], u)];
    this.trail.setAttribute('d', `M${at(EXIT)}Q${at(bend)} ${at(flown)}`);
    this.trail.setAttribute('opacity', (0.8 * Math.min(1, u * 2)).toFixed(2));
  }
}
