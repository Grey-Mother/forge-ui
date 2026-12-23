import {
  BEAT,
  CODE,
  QUARTERS,
  RAD,
  ROADS,
  ROWS,
  SCENE,
  STATIONS,
  WORK,
  clamp,
  cosine,
  ease,
  easeOut,
  flow,
  glide,
  hull,
  keyAt,
  lids,
  mix,
  quarter,
  review,
  ride,
  rocketAt,
  span,
  spring,
  type Point,
  type Quarter,
  type Review,
} from './signInScene';

/** Asleep until someone comes near, or with bad news. */
export type Pose = 'idle' | 'sad';

/** The big agent's ring, in its own drawing. */
export const RING = { x: 110, y: 112, r: 72 } as const;
/** What the crew looks at when there is bad news. */
const SIGN_IN: Point = [640, 250];
/** The launch button's lamp before a launch. */
export const LAMP_OFF: string = '#77777e';
/** Below this width the factory would run into the sign-in. */
const FACTORY_MIN_WIDTH: number = 960;

export type Drawn = HTMLElement | SVGElement;

function all(root: Element, name: string): Drawn[] {
  return [...root.querySelectorAll<Drawn>(`[data-${name}]`)];
}
export function one(root: Element, name: string): Drawn {
  const [el] = all(root, name);
  if (!el) throw new Error(`The drawing has no ${name}`);

  return el;
}

function set(el: Element, attributes: Record<string, string | number>): void {
  for (const [name, value] of Object.entries(attributes)) el.setAttribute(name, String(value));
}
export const px = (x: number, y: number): string =>
  `translate(${x.toFixed(2)}px,${y.toFixed(2)}px)`;
const svgMove = (x: number, y: number): string => `translate(${x.toFixed(2)} ${y.toFixed(2)})`;

function drawTick(el: Element, done: number): void {
  set(el, { 'stroke-dashoffset': (1 - done).toFixed(3), opacity: done > 0 ? 1 : 0 });
}

interface Agent {
  station: Quarter;
  el: Drawn;
  eyes: Drawn;
  kit: Drawn;
  at: Point;
  speed: Point;
  look: Point;
  /** How far the tools are out, 0 to 1. */
  tools: number;
}

/** What one frame of the factory is about, for everyone in it. */
interface Frame {
  dt: number;
  /** The station that has the card, how far through its time it is, and through its work. */
  now: Quarter;
  x: number;
  work: number;
  /** How far the card is on its way to the next station. */
  moved: number;
  card: Point;
  review: Review;
}

interface Aim {
  to: Point;
  look: Point;
}

/** Moves the sign-in's drawing, frame by frame. It writes to the elements, so React renders once. */
export class SignInMotion {
  private readonly root: HTMLElement;
  private readonly still: boolean = matchMedia('(prefers-reduced-motion: reduce)').matches;
  private readonly listening = new AbortController();
  private raf: number = 0;
  private last: number = 0;

  private pointer?: Point;
  private camera: Point = [0, 0];
  /** Seconds on the page, and seconds of the factory, which slows on bad news. */
  private time: number = 0;
  private factoryTime: number = 0;
  private pace: number = 1;
  /** Seconds since the rocket left the page, or -1. */
  private after: number = -1;
  private stars: number = 0;

  private awake: boolean = false;
  private awakeUntil: number = 0;
  private wokeAt: number = -9;
  private doze: number = 1;
  private nod: number = 0;
  private snore: number = 1;
  private gaze: Point = [0, 0];

  private hatBack: number = 0;
  private glassUp: number = 0;
  private typedBeat: number = -1;
  private readonly hot: number[] = [];
  private smoking: boolean = false;

  private readonly crew: Agent[];
  private readonly parts: Record<string, Drawn> = {};
  private readonly lists: Record<string, Drawn[]> = {};

  constructor(root: HTMLElement) {
    this.root = root;
    this.crew = all(root, 'crew').map((el, i) => {
      const station: Quarter = quarter(i);

      return {
        station,
        el,
        eyes: one(el, 'eyes'),
        kit: one(el, 'kit'),
        at: STATIONS[station],
        speed: [0, 0],
        look: [0, 0],
        tools: 0,
      };
    });
  }

  start(): void {
    const { signal } = this.listening;
    this.root.addEventListener(
      'pointermove',
      (e) => {
        this.pointer = [e.clientX, e.clientY];
      },
      { signal },
    );
    this.root.addEventListener(
      'pointerleave',
      () => {
        this.pointer = undefined;
      },
      { signal },
    );
    if (!this.still) {
      this.raf = requestAnimationFrame(this.frame);
      return;
    }
    // NOTE: one still picture: the planner in the middle of the work.
    this.factoryTime = BEAT * 0.45;
    const settle = (): void => {
      for (let i = 0; i < 40; i++) this.factory(0.05, 0);
    };
    settle();
    window.addEventListener('resize', settle, { signal });
  }

  stop(): void {
    cancelAnimationFrame(this.raf);
    this.listening.abort();
  }

  /** Moves everything on by `dt` seconds. */
  step(dt: number): void {
    this.time += dt;
    const pace: number = this.pose === 'idle' ? 1 : 0.12;
    this.pace += (pace - this.pace) * Math.min(1, dt * 3);
    this.factory(dt, dt * this.pace);
    this.guide(dt);
  }

  private readonly frame = (now: number): void => {
    this.raf = requestAnimationFrame(this.frame);
    const dt: number = Math.min(0.05, (now - (this.last || now)) / 1000);
    this.last = now;
    this.step(dt);
  };

  private get pose(): Pose {
    return this.root.dataset.pose === 'sad' ? 'sad' : 'idle';
  }

  /** A part of the drawing, looked up once. */
  private part(name: string): Drawn {
    return (this.parts[name] ??= one(this.root, name));
  }
  private list(name: string): Drawn[] {
    return (this.lists[name] ??= all(this.root, name));
  }

  // --- The big agent on the ring -------------------------------------------------------------

  /** The pointer from the big agent's middle: its direction and its distance. */
  private toPointer(): { x: number; y: number; far: number } | undefined {
    if (!this.pointer) return undefined;
    const box: DOMRect = this.part('guide').getBoundingClientRect();
    const dx: number = this.pointer[0] - box.left - box.width / 2;
    const dy: number = this.pointer[1] - box.top - box.height / 2;
    const far: number = Math.hypot(dx, dy) || 1;

    return { x: dx / far, y: dy / far, far };
  }

  /** Sleeps until someone comes close or is at the button, and dozes off when left alone. */
  private stir(near: boolean): void {
    if (near) {
      this.awakeUntil = Math.max(this.awakeUntil, this.time + 2.6);
      if (!this.awake) this.wokeAt = this.time;
      this.awake = true;
    } else if (this.time > this.awakeUntil) this.awake = false;
  }

  private guide(dt: number): void {
    const pose: Pose = this.pose;
    const pointer = this.toPointer();
    const button: Element | null = this.root.querySelector('[data-wake]');
    if (pose === 'idle')
      this.stir(!!button?.matches(':hover, :focus') || (!!pointer && pointer.far < 85));

    // NOTE: drifts off over a few seconds, wakes in a fraction of one.
    const nap: boolean = pose === 'idle' && !this.awake;
    this.doze = clamp(this.doze + (nap ? dt / 4.2 : -dt / 0.3));
    this.nod += dt * this.doze;
    const tilt: number = Math.sin(this.nod * 1.3) * 5 * this.doze;
    const hop: number = Math.sin(span(this.time - this.wokeAt, 0, 0.42) * Math.PI) * 9;
    this.part('guide').style.transform =
      `${px(RING.x, RING.y - RING.r - hop)} rotate(${tilt.toFixed(2)}deg)`;

    this.snores(dt, nap && this.doze === 1);
    this.lids(pose === 'idle');

    let look: Point = [0, 2];
    if (pose === 'sad') look = [0, 5];
    else if (this.awake && pointer) look = [pointer.x * 7, pointer.y * 7];
    const l: number = Math.min(1, dt * (nap ? 1.8 : 9));
    this.gaze = [mix(this.gaze[0], look[0], l), mix(this.gaze[1], look[1], l)];
    this.part('gaze').style.transform = px(...this.gaze);
  }

  /** Three Zs, one after the other, growing and swaying as they float off. */
  private snores(dt: number, asleep: boolean): void {
    this.snore = clamp(this.snore + (asleep ? dt / 1.6 : -dt / 0.35));
    this.part('snore').style.opacity = this.snore.toFixed(2);
    this.list('z').forEach((z, i) => {
      const u: number = (this.time / 4.2 + i / 3) % 1;
      const sway: number = Math.sin(u * 9);
      z.style.opacity = (Math.min(1, u / 0.16) * Math.min(1, (1 - u) / 0.4) * 0.9).toFixed(2);
      z.style.transform = `${px(u * 20 + sway * 4, 8 - u * 56)} rotate(${(sway * 10).toFixed(1)}deg) scale(${(0.4 + u * 0.75).toFixed(3)})`;
    });
  }

  /** The lids move here, not in CSS: closed, the eyes settle into a small curve. */
  private lids(dozing: boolean): void {
    const lid: number = lids(this.doze);
    const shut: boolean = lid > 0.94;
    const height: number = shut
      ? mix(2.2, 4.5, ease(span(lid, 0.94, 1)))
      : mix(6.5, 2.2, span(lid, 0, 0.94));
    const width: number = mix(6.5, 9, ease(span(lid, 0.5, 0.94)));
    const css: string = [
      'transition:none',
      `height:${height.toFixed(2)}px`,
      `width:${width.toFixed(2)}px`,
      `background:${shut ? 'none' : 'var(--eye)'}`,
      `border:${shut ? `2.2px solid var(--eye);border-top:0` : '0'}`,
      `border-radius:${shut ? '0 0 9px 9px' : '5px'}`,
    ].join(';');
    for (const eye of this.list('eye')) eye.style.cssText = dozing ? css : '';
  }

  // --- The factory ---------------------------------------------------------------------------

  /** Five stars are there from the start; each rocket adds one a moment after it leaves. */
  private shine(born: boolean): void {
    const star: Drawn | undefined = this.list('star')[this.stars];
    if (!star) return;
    star.classList.add('on');
    if (born) star.classList.add('born');
    this.stars++;
  }

  /** Fits the scene to the window, and lets it drift against the pointer. */
  private frameScene(dt: number): boolean {
    const { offsetWidth: width, offsetHeight: height } = this.root;
    const shown: boolean = width >= FACTORY_MIN_WIDTH;
    const scene: Drawn = this.part('scene');
    scene.style.display = shown ? '' : 'none';
    if (!shown) return false;

    const [x, y]: Point = this.pointer ?? [width / 2, height / 2];
    const c: number = Math.min(1, dt * 2.4);
    this.camera = [
      mix(this.camera[0], clamp(x / width) - 0.5, c),
      mix(this.camera[1], clamp(y / height) - 0.5, c),
    ];
    const drift = (dx: number, dy: number): string =>
      px(-this.camera[0] * dx, -this.camera[1] * dy);
    const fit: number = Math.max(width / SCENE.width, height / SCENE.height);
    const breath: number = 1 + Math.sin(this.time * 0.16) * 0.012;
    scene.style.transform = `${drift(34, 22)} scale(${(fit * breath).toFixed(4)})`;
    this.part('sky').style.transform = drift(7, 5);
    this.part('dots').style.transform = drift(12, 8);

    return true;
  }

  /** One card, four agents. Whoever has the card works; the rest wait at their spots and watch. */
  private factory(dt: number, advance: number): void {
    if (!this.stars) for (let i = 0; i < 5; i++) this.shine(false);
    if (!this.frameScene(dt)) return;

    const f: Frame = this.advance(dt, advance);
    this.card(f);
    this.rocket(f);
    for (const agent of this.crew) this.agent(agent, f);
    this.button(f);
  }

  private advance(dt: number, advance: number): Frame {
    const before: number = this.factoryTime / BEAT;
    const station: Quarter = quarter(before);
    // NOTE: the review and the launch have more to show, so they take longer.
    const slow: number = station === 3 ? 0.72 : station === 2 && before % 1 < WORK ? 0.47 : 1;
    this.factoryTime += advance * slow;

    const beats: number = this.factoryTime / BEAT;
    const round: number = Math.floor(beats - 0.1);
    if (round > Math.floor(before - 0.1) && round > 0 && round % 4 === 0) this.shine(true);

    const now: Quarter = quarter(beats);
    const x: number = beats % 1;
    if (now === 3 && x < 0.9) this.after = -1;
    else if (this.after >= 0 || (now === 3 && x > 0.96))
      this.after = Math.max(0, this.after) + advance;

    const work: number = clamp(x / WORK);
    const moved: number = cosine(span(x, WORK, 1));
    const turn: Review = review(now === 2 ? work : 0, this.time);
    let card: Point = STATIONS[now];
    if (now === 3) card = rocketAt(x).at;
    else if (moved > 0) card = ride(ROADS[now], moved);
    else if (now === 2) card = [card[0] - turn.jolt * 2, card[1] + turn.jolt * 6];

    return { dt, now, x, work, moved, card, review: turn };
  }

  private card({ now, x, work, moved, card, review: turn }: Frame): void {
    const el: Drawn = this.part('card');
    const bend: number = Math.sin(moved * Math.PI);
    const tilt: number = bend * ([-7, 5, 6][now] ?? 0) - (now === 2 ? turn.jolt * 2.2 : 0);
    const scale: number =
      now === 0 && !moved ? 0.7 + 0.3 * easeOut(span(x, 0, 0.08)) : 1 - 0.16 * bend;
    const opacity: number = now === 3 ? 0 : now === 0 ? span(x, 0, 0.06) : 1;
    el.style.opacity = opacity.toFixed(2);
    el.style.transform = `${px(...card)} rotate(${tilt.toFixed(2)}deg) scale(${scale.toFixed(3)})`;

    // NOTE: a bug slips in while line three is typed, and rides along until the reviewer finds it.
    const slipped: number =
      now === 1 ? span(work * 4, 2.55, 2.75) : now === 2 && turn.hit < 1 ? 1 : 0;
    this.bug(one(el, 'bug'), turn, slipped, now === 2);

    for (const i of QUARTERS) {
      const v: number = work * 4 - i;
      const ink: number = now > 0 ? 1 : span(v, 0.1, 0.8);
      const typed: number = now > 1 ? 1 : now < 1 ? 0 : flow(span(v, 0.02, 0.98));
      const bar = (name: string, part: number): void => {
        const line: Drawn | undefined = this.list(name)[i];
        if (line) line.style.width = `${(part * 100).toFixed(1)}%`;
      };
      bar('ink', ink);
      bar('fill', typed);
      const ticks: Drawn[] = [this.list('tick')[i], this.list('seen')[i]].filter((el) => !!el);
      for (const tick of ticks) drawTick(tick, this.ticked(now, turn, i));
    }
  }

  private ticked(now: Quarter, turn: Review, line: Quarter): number {
    if (now === 3) return 1;

    return now === 2 ? turn.ticks[line] : 0;
  }

  private bug(el: Drawn, turn: Review, seen: number, live: boolean): void {
    const hit: number = live ? turn.hit : 0;
    set(el, { opacity: seen > 0 ? (1 - ease(span(hit, 0.7, 1))).toFixed(2) : 0 });
    if (seen <= 0) return;
    const flat: number = Math.min(1, hit * 25);
    const size: number = spring(seen);
    const wiggle: number =
      hit > 0 ? 0 : Math.sin(this.time * (turn.scared && live ? 46 : 15)) * 1.1;
    const scale: string = `scale(${(size * (1 + flat * 0.4)).toFixed(2)} ${(size * (1 - flat * 0.75)).toFixed(2)})`;
    set(el, { transform: `${svgMove(turn.bug[0], turn.bug[1] + flat * 2)} ${scale}` });
    const legs: string[] = [-2.8, -0.4, 2].map(
      (x, i) => `M${x} 1.5l${(i % 2 ? -wiggle : wiggle).toFixed(2)} 3.2`,
    );
    set(one(el, 'legs'), { d: legs.join('') });
  }

  /** The card itself folds into a rocket: sides first, then the nose rises out of the top edge. */
  private rocket({ now, x }: Frame): void {
    const el: Drawn = this.part('rocket');
    const puffs: Drawn[] = this.list('puff');
    if (now !== 3) {
      if (!this.smoking) return;
      el.style.opacity = '0';
      for (const puff of puffs) set(puff, { opacity: 0 });
      this.smoking = false;
      return;
    }
    this.smoking = true;
    const { at, angle, flown } = rocketAt(x);
    const heat: number = span(x, 0.505, 0.62);
    const shake: number = flown > 0 ? 0 : heat * 1.5;
    const u: number = ease(span(x, 0.1, 0.25));
    const v: number = ease(span(x, 0.18, 0.31));
    const lift: number = Math.sin(span(x, 0.04, 0.36) * Math.PI);
    const t: number = this.factoryTime;
    const place: string = px(
      at[0] + Math.sin(t * 71) * shake,
      at[1] - lift * 12 + Math.cos(t * 93) * shake,
    );
    el.style.opacity = x < 0.985 ? '1' : '0';
    el.style.transform = `${place} rotate(${(angle / RAD).toFixed(2)}deg) scale(${(1 + lift * 0.07).toFixed(3)})`;
    el.style.filter =
      u < 1 ? `drop-shadow(0 12px 10px rgb(0 0 0 / ${(0.13 * (1 - u)).toFixed(3)}))` : 'none';
    set(this.part('hull'), { d: hull(u, v), 'stroke-opacity': mix(0.45, 1, u).toFixed(2) });

    // NOTE: the code rides along, and the four checks become one.
    for (const i of QUARTERS) {
      const row = ROWS[i];
      const line = CODE[i];
      const w: number = ease(span(x, 0.085, 0.215));
      const down: number = ease(span(x, 0.1 + i * 0.015, 0.24 + i * 0.015));
      const left: string = mix(-15, line.x, w).toFixed(2);
      const top: string = mix(row.y + 7, line.y, down).toFixed(2);
      const code: Drawn | undefined = this.list('code')[i];
      if (code)
        set(code, {
          'stroke-width': mix(6, 4, w).toFixed(2),
          d: `M${left} ${top}h${mix(row.w - 6, line.w, w).toFixed(2)}`,
        });

      const met: number = ease(span(x, 0.13 + i * 0.015, 0.3 + i * 0.012));
      const across: number = mix(row.w - 10, mix(41, 28.5, met), ease(span(x, 0.08, 0.2)));
      const check: Drawn | undefined = this.list('check')[i];
      if (check)
        set(check, {
          transform: svgMove(across, mix(row.y + 7, 32, met)),
          opacity: i ? (1 - ease(span(met, 0.55, 1))).toFixed(2) : 1,
        });
    }
    this.list('fin').forEach((fin, i) => {
      fin.style.transform = `scale(${spring(span(x, 0.27 + i * 0.02, 0.35 + i * 0.02)).toFixed(3)})`;
    });
    const fire: number = flown > 0 ? 0.95 + Math.min(0.55, flown * 4) : heat * heat * 0.6;
    const flicker: number = fire * (1 + Math.sin(t * 58) * 0.1);
    this.part('flame').style.transform =
      `scale(${(fire > 0 ? 0.8 + fire * 0.2 : 0).toFixed(3)},${flicker.toFixed(3)})`;
    puffs.forEach((puff, i) => this.puff(puff, i, x));
  }

  private puff(el: Drawn, i: number, x: number): void {
    const born: number = 0.53 + i * 0.018;
    const age: number = (x - born) / 0.2;
    if (age <= 0 || age >= 1) {
      set(el, { opacity: 0 });
      return;
    }
    const { at, angle } = rocketAt(born);
    const dx: number = Math.sin(angle);
    const dy: number = -Math.cos(angle);
    const grown: number = easeOut(age);
    const side: number = (((i * 37) % 11) / 5 - 1) * (i < 7 ? 58 : 24) * grown;
    const back: number = 58 + grown * 34;
    set(el, {
      cx: (at[0] - dx * back - dy * side).toFixed(1),
      cy: (at[1] - dy * back + dx * side).toFixed(1),
      r: (3 + grown * (9 + (i % 3) * 3)).toFixed(1),
      opacity: ((1 - age) * 0.75).toFixed(2),
    });
  }

  private button({ now, x }: Frame): void {
    const on: boolean = now === 3;
    const [homeX, homeY]: Point = STATIONS[3];
    const shown: number = on ? spring(span(x, 0.25, 0.32)) : this.after >= 0 ? 1 : 0;
    const k: number = shown * (1 - ease(span(this.after, 1.2, 1.75)));
    const shipperY: number = this.crew[3]?.at[1] ?? homeY;
    const pressed: number = k > 0.9 ? Math.max(0, Math.min(6, shipperY + 19 - (homeY + 48))) : 0;
    const box: Drawn = this.part('box');
    box.style.opacity = clamp(k * 3).toFixed(2);
    box.style.transform = `${px(homeX - 92, homeY + 48)} scale(${k.toFixed(3)})`;
    set(this.part('knob'), { transform: svgMove(0, pressed) });
    const lit: boolean = on ? x > 0.505 : this.after >= 0;
    set(this.part('lamp'), { fill: lit ? '#6dbf73' : LAMP_OFF });
  }

  // --- The crew ------------------------------------------------------------------------------

  /** The shipper after a launch: helmet straight, a nod, helmet and button away, then home. */
  private get wrappingUp(): boolean {
    return this.after >= 0 && this.after < 1.9;
  }

  private agent(a: Agent, f: Frame): void {
    const { station } = a;
    const { dt, now, x, moved } = f;
    const idle: boolean = this.pose === 'idle';
    const mine: boolean = station === now;
    const wrapping: boolean = station === 3 && this.wrappingUp;
    // NOTE: out of the card's way: while working on it, and as it comes in.
    const next: boolean = station === (now + 1) % 4 && (now < 3 ? moved > 0.3 : x > 0.78);
    const aside: boolean = mine ? now === 3 || moved < 0.3 : next;

    const home: Point = STATIONS[station];
    const bob: number = Math.sin(this.time * 1.7 + station * 1.6) * 3;
    const waiting: Aim = { to: [home[0], home[1] + bob], look: f.card };
    const { to, look }: Aim = aside || wrapping ? this.aim(a, f, mine) : waiting;
    const pace: number = this.paceOf(station, f, mine, aside);
    const [ax, vx]: Point = glide(a.at[0], a.speed[0], to[0], pace, dt);
    const [ay, vy]: Point = glide(a.at[1], a.speed[1], to[1], pace, dt);
    a.at = [ax, ay];
    a.speed = [vx, vy];
    if (station === 3) {
      const back: number = mine && x > 0.63 && this.after < 0 ? 1 : 0;
      this.hatBack = mix(this.hatBack, back, Math.min(1, dt * (this.after < 0 ? 5 : 6)));
    }
    this.watch(a, f, idle ? look : SIGN_IN, mine && idle);

    // NOTE: tools come out as the card arrives, and go away as soon as the job is done.
    const job: boolean = now === 3 ? this.after < 1.2 : f.work < 1;
    const coming: boolean = aside && (now < 3 ? moved > 0.5 : x > 0.86);
    const out: boolean = idle && (mine ? job : wrapping ? this.after < 1.2 : coming);
    a.tools = clamp(a.tools + (out ? dt / 0.42 : -dt / (station === 3 ? 0.55 : 0.34)));
    this.tools(a, f, mine, out);
    a.el.style.transform = px(...a.at);
  }

  private aim({ station, at }: Agent, f: Frame, mine: boolean): Aim {
    const [x, y]: Point = STATIONS[station];
    const { card, work } = f;
    const busy: boolean = mine && work < 1;
    const v: number = Math.min(3.999, work * 4);
    const row = ROWS[quarter(v)];
    const lineX: number = x - 50;
    const lineY: number = y - 45 + row.y;

    switch (station) {
      case 0: {
        if (!busy) return { to: [x + 92, y - 46], look: card };
        const tip: number = lineX + row.w * span(v % 1, 0.1, 0.8);

        return { to: [tip + 37, lineY - 37], look: [tip, lineY] };
      }
      case 1: {
        const bounce: number = busy ? Math.abs(Math.sin(this.factoryTime * 15)) * 1.6 : 0;
        const typed: number = lineX + row.w * flow(span(v % 1, 0.02, 0.98));

        return { to: [x - 108, y - 3 + bounce], look: busy ? [typed, lineY] : card };
      }
      case 2: {
        if (!mine) return { to: [x + 92, y], look: card };
        // NOTE: the glass, not the head, is on the spot; at the end it comes up to the eye.
        const { at: spot, eye } = f.review;
        const to: Point = [x + mix(spot[0] - 14, 98, eye), y + mix(spot[1] - 54, 0, eye)];

        return { to, look: [to[0] - 52, to[1] + 6] };
      }
      case 3: {
        const look: Point = this.wrappingUp ? [at[0] + 14, at[1] + 26] : card;
        const after: number = this.wrappingUp
          ? Math.sin(span(this.after, 0.6, 1.05) * Math.PI) * 5
          : 0;
        if (!mine) return { to: [x - 92, y + 22 + after], look };
        // NOTE: two nods, a hop, and a landing on the button: that is what lights the rocket.
        const nod: number = Math.abs(Math.sin(span(f.x, 0.35, 0.42) * Math.PI * 2)) * 5;
        const hop: number = span(f.x, 0.43, 0.5);
        const held: number = hop * hop * (1 - ease(span(f.x, 0.56, 0.62))) * 13;
        const kick: number = Math.sin(span(f.x, 0.62, 0.8) * Math.PI) * 12;
        const push: number = Math.sin(span(f.x, 0.06, 0.27) * Math.PI) * 20;
        const jump: number = Math.sin(hop * Math.PI) * 30;

        return { to: [x - 92 - kick + push, y + 22 + nod - jump + held + after], look };
      }
    }
  }

  /** Seconds an agent takes to get where it is going. */
  private paceOf(station: Quarter, f: Frame, mine: boolean, aside: boolean): number {
    if (station === 3 && mine && f.x > 0.42 && f.x < 0.57) return 0.05;
    const quick: boolean = station === 3 && (mine ? f.x > 0.28 : this.wrappingUp);
    if ((mine && f.work < 1) || quick) return station === 2 ? f.review.pace : 0.13;
    if (aside) return 0.34;

    return station === 3 ? 1.1 : 0.75;
  }

  private watch(a: Agent, f: Frame, look: Point, atWork: boolean): void {
    const { station, tools } = a;
    const dx: number = look[0] - a.at[0];
    const dy: number = look[1] - a.at[1];
    const far: number = Math.hypot(dx, dy) || 1;
    const reach: number = station === 0 ? 6 - 1.5 * tools : 6;
    let x: number = (dx / far) * reach;
    let y: number = Math.max(-9, (dy / far) * reach);
    if (station === 3) {
      // NOTE: under the helmet's brim, unless it is tipped back to follow the rocket up.
      const up: number = this.hatBack;
      x += 2 * up;
      y = Math.max(-9 + 10 * tools - 4.5 * up * tools, (dy / far) * reach + 3 * tools * (1 - up));
    }
    const l: number = Math.min(1, f.dt * 10);
    a.look = [mix(a.look[0], x, l), mix(a.look[1], y, l)];
    if (station === 2 && atWork && f.review.eye > 0.4)
      a.look = [mix(a.look[0], -5, l), mix(a.look[1], 0, l)];
    a.eyes.style.transform = px(a.look[0] * 0.7, a.look[1] * 0.7);
  }

  private tools(a: Agent, f: Frame, mine: boolean, out: boolean): void {
    const { station, tools, kit } = a;
    const eased: number = ease(tools);
    if (station === 3) {
      kit.style.opacity = (out ? clamp(tools * 3) : eased).toFixed(2);
      kit.style.transform = out
        ? px(0, -26 * (1 - easeOut(tools)))
        : `${px(0, -9 * (1 - eased))} scale(${(0.8 + 0.2 * eased).toFixed(3)})`;
    } else {
      const size: number = out
        ? 1 + 2.4 * Math.pow(tools - 1, 3) + 1.4 * Math.pow(tools - 1, 2)
        : eased;
      kit.style.opacity = clamp(tools * 3).toFixed(2);
      kit.style.transform = `scale(${Math.max(0, size).toFixed(3)})`;
    }

    if (station === 0) this.pen(f, mine);
    else if (station === 1) this.keyboard(f, mine);
    else if (station === 2) this.glass(a, f, mine);
    else this.helmet(f, mine);
  }

  private pen({ work }: Frame, mine: boolean): void {
    const u: number = (work * 4) % 1;
    const writing: boolean = mine && work < 1 && u > 0.1 && u < 0.8;
    const wobble: number = writing ? Math.sin(this.factoryTime * 26) * 7 : 0;
    set(this.part('pen'), { transform: `rotate(${(-45 + wobble).toFixed(1)})` });
  }

  /** A key on each side goes down in turn, glows, and lets go. */
  private keyboard({ dt, work }: Frame, mine: boolean): void {
    const u: number = (work * 4) % 1;
    const beat: number = Math.floor(this.factoryTime * 13);
    if (mine && work < 1 && u > 0.04 && u < 0.95 && beat !== this.typedBeat) {
      this.typedBeat = beat;
      this.hot[keyAt(beat)] = 1;
    }
    this.list('key').forEach((key, i) => {
      const v: number = Math.max(0, (this.hot[i] ?? 0) - dt / 0.24);
      this.hot[i] = v;
      const down: number = v * v * (3 - 2 * v);
      set(key, { transform: svgMove(0, down * 1.1) });
      const lit: Drawn | undefined = this.list('lit')[i];
      if (lit) set(lit, { opacity: (down * 0.85).toFixed(2) });
    });
  }

  /** The glass shows the same card, enlarged round whatever is right under its middle. */
  private glass(a: Agent, f: Frame, mine: boolean): void {
    const turn: Review = f.review;
    if (a.tools === 0) this.glassUp = 0;
    else if (mine) this.glassUp = turn.eye;
    const up: number = this.glassUp;
    const swing: number = mine ? turn.swing * RAD : 0;
    const x: number = mix(-52, 13, up) + 37 - Math.cos(swing) * 37 - 13 * Math.sin(swing);
    const y: number = mix(6, 0, up) - Math.sin(swing) * 37;
    const underX: number = a.at[0] + x - f.card[0] + 66;
    const underY: number = a.at[1] + y - f.card[1] + 48;
    set(this.part('glass'), { transform: svgMove(x, y) });
    set(this.part('grip'), {
      transform: `rotate(${(mix(-7, 62, up) + swing / RAD).toFixed(1)})`,
    });
    const zoom: Drawn = this.part('zoom');
    set(zoom, { transform: `scale(${turn.zoom.toFixed(3)}) ${svgMove(-underX, -underY)}` });
    set(this.part('glint'), { transform: svgMove(Math.sin(underX * 0.07) * 13 + 4, 0) });
    set(this.part('face'), { opacity: ease(span(up, 0.5, 0.85)).toFixed(2) });
    const open: number = Math.max(2.5, 13 * (1 - turn.wink));
    set(this.part('big-eye'), {
      height: open.toFixed(2),
      y: (-open / 2).toFixed(2),
      ry: Math.min(6.5, open / 2).toFixed(2),
    });
    this.bug(one(zoom, 'bug'), turn, mine && turn.hit < 1 ? 1 : 0, mine);
    this.burst(mine ? turn.hit : 0);
  }

  private burst(hit: number): void {
    const el: Drawn = this.part('burst');
    const h: number = Math.min(1, hit * 2.3);
    if (h <= 0 || h >= 1) {
      set(el, { opacity: 0 });
      return;
    }
    const rays: string[] = Array.from({ length: 9 }, (_, i) => {
      const angle: number = 2.75 + i * 0.54;
      const from: number = 23 + easeOut(h) * 9;
      const to: number = from + 2 + 7 * (i % 2 ? 1 : 1.5) * (1 - h);
      const at = (r: number): string =>
        `${(Math.cos(angle) * r).toFixed(1)} ${(Math.sin(angle) * r).toFixed(1)}`;

      return `M${at(from)}L${at(to)}`;
    });
    set(el, { opacity: (1 - ease(span(h, 0.45, 1))).toFixed(2), d: rays.join('') });
  }

  private helmet({ x }: Frame, mine: boolean): void {
    const up: number = this.hatBack;
    const jump: number = mine ? Math.sin(span(x, 0.62, 0.74) * Math.PI) * 5 : 0;
    set(this.part('helmet'), {
      transform: `${svgMove(-2.5 * up, -jump - 4 * up)} rotate(${(-20 * up).toFixed(1)} 0 -8)`,
    });
  }
}
