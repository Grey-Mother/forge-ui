// Moves the people. It is told who has to be where (cast.ts), and makes them go there as people would:
// a worker who is done carries the ticket to the next one, and a check walks over with its findings.
import { Matrix4, Object3D, Vector3 } from 'three';
import type { TicketSummary } from '../api/types';
import { LOAD, type Act, type Cast, type Doing, type Member, type Room } from './cast';
import { pathBetween, placesOf, standNear, type Place, type Point } from './floor';
import { hashOf, lookOf } from './looks';
import type { Late } from './trouble';
import {
  Person,
  SULK_S,
  sipOf,
  type Crowd,
  type Gesture,
  type Holding,
  type Thing,
} from './people';

const SPEED = 1.35;
/** A person's hips are this far above the seat. */
const HIPS_ABOVE_SEAT = 0.08;
const FOLDER = '#4f86c6';
const HAND_OVER_S = 1.8;
const REPORT_S = 6;
const CHEER_S = 4;
/** How near you are for someone to look up, and for one who was slapped to be afraid. */
const NEAR_M = 2.4;
const WARY_M = 1.9;
const GLANCE_S = 1.7;
const GREET_AGAIN_S = 40;
const FLINCH_S = 2.2;
/** Who sees a slap, and for how long they stare. */
const GAWK_M = 4.5;
const GAWK_S = 2.4;
/** How near behind someone you are to be felt, for how long, and when it can happen again. */
const BEHIND_M = 2.3;
const BEHIND_TURN = 1.75;
const FEELS_S = 1.8;
const CAUGHT_AGAIN_S = 16;
/** The hands stop, the head goes round slowly, it stares, and then it types as if nothing happened. */
const FREEZE_S = 0.8;
const TURN_S = 2.2;
const STARE_S = 1.7;
const SHOW_S = 3.6;
const FRET_S = 22;
const LATE = '#d2574a';
const MOST_PILED = 40;

const GESTURES: Record<Act, Gesture> = {
  start: 'type',
  think: 'think',
  read: 'read',
  search: 'search',
  edit: 'type',
  command: 'watch',
  report: 'think',
  error: 'puzzled',
};

/** The confetti on the floor, for whoever sweeps it up. */
export interface Litter {
  isDue: boolean;
  /** What lies nearest and is not on the broom yet. */
  nearest(from: Point): Point | undefined;
  gather(broom: Vector3): void;
  /** All that is on the broom goes into the bin. */
  toss(): void;
}

/** One crate after the other: first to the open doors of the truck, and then in. */
const LOADING = { next: 0.2, toDoors: 0.6, in: 0.5 };
const DOORS = new Vector3(13.75, 0.75, 4.9);
const INSIDE = new Vector3(13.75, 0.75, 6.6);

/** The one at the dock while nothing is deployed. */
const SWEEPER = 'free:deploy';

/** Something to do on the way: go there, do it for a while, and then go on. */
interface Errand {
  at: Place;
  holding?: Holding;
  gesture: Gesture;
  stay: number;
  /** The worker it is done for, who turns to them. */
  host?: string;
  /** The ticket it carries. */
  ticketId?: string;
  done?: () => void;
}

const angle = (by: number): number => Math.atan2(Math.sin(by), Math.cos(by));
const towards = (from: Point, to: Point): number => Math.atan2(to.x - from.x, to.z - from.z);

/** Where someone stands who puts something at a place, or takes it from there. */
function beside(place: Place): Place {
  const { x, z }: Point = standNear(place);

  return { x, z, y: 0, yaw: towards({ x, z }, place) };
}

const placeOf = ({ spot: { kind, index } }: Member): Place => placesOf(kind)[index]!;

export class Actor {
  readonly person: Person;
  readonly errands: Errand[] = [];
  home: Place;
  /** What it carries on its way home. */
  homeHolding: Holding;
  isThere = false;
  isLeaving = false;
  private path: Point[] = [];
  private since = 0;
  private heading: number;
  nextStroll: number;
  greeted = -100;
  /** How often it was slapped: it remembers. */
  slaps = 0;
  /** It saw you come, and since when. */
  isWary = false;
  waryAt = -100;
  /** Since when you stand behind it; and when it noticed, and over which shoulder it looks. */
  watchedSince?: number;
  caughtAt = -100;
  shoulder = 1;
  /** Looks at a slap nearby, until then. */
  gawks?: { at: Vector3; until: number };
  /** Until when it works as if someone stood behind it. */
  hurried = 0;

  constructor(
    public member: Member,
    start: Place,
    now: number,
  ) {
    const seed: number = hashOf(member.key);
    this.person = new Person(lookOf(member.room, member.key), (seed % 997) / 31);
    this.home = placeOf(member);
    this.person.root.position.set(start.x, 0, start.z);
    this.heading = start.yaw;
    this.nextStroll = now + 8 + (seed % 20);
  }

  get position(): Vector3 {
    return this.person.root.position;
  }

  get errand(): Errand | undefined {
    return this.errands[0];
  }

  /** Goes to what is next, from where it is. */
  go(): void {
    this.isThere = false;
    this.path = pathBetween(this.position, this.errand?.at ?? this.home);
  }

  jump(): void {
    const { x, z, yaw } = this.errand?.at ?? this.home;
    this.position.set(x, 0, z);
    this.heading = yaw;
    this.path = [];
  }

  add(errand: Errand): void {
    this.errands.push(errand);
    // Someone on the way home turns round; someone on an errand finishes it first.
    if (this.errands.length === 1) this.go();
  }

  /** How far it went. */
  move(dt: number, now: number): number {
    const target: Place = this.errand?.at ?? this.home;
    let left: number = dt * SPEED;
    while (left > 0 && this.path.length) {
      const next: Point = this.path[0]!;
      const { x, z } = this.position;
      const far: number = Math.hypot(next.x - x, next.z - z);
      if (far > 0.02) this.turn(towards({ x, z }, next), dt);
      const step: number = Math.min(left, far);
      if (far > 0) {
        this.position.x += ((next.x - x) / far) * step;
        this.position.z += ((next.z - z) / far) * step;
      }
      left -= step;
      if (step === far) this.path.shift();
    }
    if (!this.path.length) {
      if (!this.isThere) [this.isThere, this.since] = [true, now];
      this.turn(target.yaw, dt);
    }
    this.person.root.rotation.y = this.heading;
    const { errand } = this;
    if (errand && this.isThere && now - this.since > errand.stay) {
      this.errands.shift();
      errand.done?.();
      this.go();
    }

    return dt * SPEED - left;
  }

  private turn(to: number, dt: number): void {
    this.heading += angle(to - this.heading) * (1 - Math.exp(-dt * 9));
  }
}

interface Item {
  ticket: TicketSummary;
  kind: 'folder' | 'crate';
  place: Place;
  at: Vector3;
}

/** What someone does so long after they felt you behind them, and how far round they are. */
export function caught(since: number): ['peek', share: number] | ['hurry' | undefined, share: 0] {
  const [turned, stared] = [FREEZE_S + TURN_S, FREEZE_S + TURN_S + STARE_S];
  if (since < 0 || since > stared + SHOW_S) return [undefined, 0];
  if (since > stared) return ['hurry', 0];
  const x: number = Math.max(0, Math.min(1, (since - FREEZE_S) / (turned - FREEZE_S)));

  return ['peek', x * x * (3 - 2 * x)];
}

export class Director {
  readonly actors = new Map<string, Actor>();
  /** The tickets nobody holds: on the shelf, on the belt, on the pallets. */
  readonly items = new Map<string, Item>();
  private readonly leaving = new Set<Actor>();
  private readonly doing = new Map<string, Doing>();
  /** Tickets that someone is still carrying to where they will lie. */
  private readonly carried = new Set<string>();
  private readonly pose = new Object3D();
  /** The tickets on their way, as of the last cast. */
  private underWay = new Set<string>();
  private shipping: TicketSummary[] = [];
  /** All that shipped, the oldest first, and how many of them the truck took. */
  private shipped: TicketSummary[] = [];
  private taken = 0;
  /** The crates that go into the truck now, and since when. */
  private loading?: { count: number; since: number };
  private cheers = -CHEER_S;
  private hasCast = false;
  private now = 0;
  /** How fast time goes here: a replay runs it faster. */
  pace = 1;
  private late: Late[] = [];

  constructor(
    private readonly crowd: Crowd,
    /** With reduced motion people do not walk: they are where they have to be. */
    private readonly isStill: boolean,
    private readonly colorOf: { human: string },
  ) {}

  /** `isCut` jumps to another time: everyone is at once where they have to be then. */
  setCast(cast: Cast, isCut = false): void {
    if (isCut) this.hasCast = false;
    this.shipping.push(...cast.shipped.filter(({ id }) => this.underWay.has(id)));
    const held = cast.members.flatMap(({ ticket }) => ticket ?? []);
    this.underWay = new Set([...held, ...cast.belt, ...cast.unseated].map(({ id }) => id));
    const next = new Set(cast.members.map(({ key }) => key));
    const gone: Actor[] = [...this.actors.values()].filter(({ member }) => !next.has(member.key));
    const came: Member[] = cast.members.filter(({ key }) => !this.actors.has(key));
    const wasLying = new Map<string, Place>(
      [...this.items.values()].map(({ ticket, place }) => [ticket.id, place]),
    );

    for (const member of cast.members) {
      const actor: Actor | undefined = this.actors.get(member.key);
      if (actor) this.settle(actor, member, 'folder');
    }

    const lying = new Map<string, Item>();
    this.lay(lying, cast.shelf, 'folder', 'shelf');
    this.lay(lying, cast.belt, 'crate', 'belt');
    this.shipped = cast.shipped.toReversed();
    // What shipped before you came filled its pallets then.
    if (!this.hasCast || this.shipped.length < this.taken) {
      this.taken = this.shipped.length - (this.shipped.length % LOAD);
      this.loading = undefined;
    }
    this.lay(lying, this.shipped.slice(this.taken), 'crate', 'pallet');

    for (const actor of gone) {
      this.actors.delete(actor.member.key);
      const { ticket } = actor.member;
      if (!ticket || !this.hasCast) continue;
      const nextWorker: Member | undefined = came.find((m) => m.ticket?.id === ticket.id);
      const item: Item | undefined = lying.get(ticket.id);
      if (nextWorker) this.handOver(actor, nextWorker);
      else if (item) this.putDown(actor, item);
    }

    for (const member of came) {
      // The one who had this work, or no ticket until now, is the same person.
      const at: number = gone.findIndex(
        ({ member: m }) => m.room === member.room && m.role === member.role,
      );
      const [same] = at >= 0 ? gone.splice(at, 1) : [];
      const start: Place = this.hasCast ? placesOf('door')[0]! : placeOf(member);
      const actor: Actor = same ?? new Actor(member, start, this.now);
      this.actors.set(member.key, actor);
      this.crowd.people.add(actor.person);
      const from: Place | undefined = member.ticket && wasLying.get(member.ticket.id);
      if (from && this.hasCast)
        actor.errands.push({ at: beside(from), gesture: 'hand', stay: 0.9 });
      this.settle(actor, member, from && 'folder', true);
    }

    for (const actor of gone) this.leave(actor);
    this.items.clear();
    lying.forEach((item, id) => this.items.set(id, item));
    for (const key of this.doing.keys()) if (!this.actors.has(key)) this.doing.delete(key);
    if (!this.hasCast || this.isStill) this.jump();
    if (isCut) this.shipping = [];
    this.hasCast = true;
  }

  /** What shipped, once its crate is on the pallet. Tells each one once. */
  landed(): TicketSummary[] {
    const landed: TicketSummary[] = this.shipping.filter(({ id }) => !this.carried.has(id));
    if (landed.length) this.shipping = this.shipping.filter((ticket) => !landed.includes(ticket));

    return landed;
  }

  /**
   * Puts a full pallet into the truck, when that `isThere`. True once it is loaded. What ships in the
   * meantime waits on the pallets for the next one.
   */
  load(isThere: boolean): boolean {
    if (this.loading) {
      const { count, since } = this.loading;
      const lasts: number = count * LOADING.next + LOADING.toDoors + LOADING.in;
      if (!this.isStill && this.now - since < lasts) return false;
      this.loading = undefined;
      this.taken += count;
      const lying = new Map<string, Item>();
      this.lay(lying, this.shipped.slice(this.taken), 'crate', 'pallet');
      for (const { id } of this.shipped) this.items.delete(id);
      lying.forEach((item, id) => this.items.set(id, item));

      return true;
    }
    const waiting: TicketSummary[] = this.shipped.slice(this.taken);
    const count: number = waiting.length - (waiting.length % LOAD);
    const isLanded: boolean = waiting.slice(0, count).every(({ id }) => !this.carried.has(id));
    if (isThere && count && isLanded) this.loading = { count, since: this.now };

    return false;
  }

  /** Where a crate is on its way into the truck. Those on top go first. */
  private wayIn(id: string): Vector3 | undefined {
    if (!this.loading) return undefined;
    const { count, since } = this.loading;
    const index: number = this.shipped
      .slice(this.taken, this.taken + count)
      .findIndex((t) => t.id === id);
    if (index < 0) return undefined;
    const t: number = this.now - since - (count - 1 - index) * LOADING.next;
    if (t < 0) return undefined;

    return t < LOADING.toDoors ? DOORS : INSIDE;
  }

  /** Everyone who has no papers in hand and is not stuck. */
  cheer(): void {
    if (!this.isStill) this.cheers = this.now;
  }

  /** Where a ticket is: with who carries it, who works on it, or where it lies. */
  find(ticketId: string): Vector3 | undefined {
    const everyone: Actor[] = [...this.leaving, ...this.actors.values()];
    const holder: Actor | undefined =
      everyone.find(({ errand }) => errand?.ticketId === ticketId) ??
      everyone.find(({ member, isLeaving }) => !isLeaving && member.ticket?.id === ticketId);

    return holder?.position ?? this.items.get(ticketId)?.at;
  }

  setLate(late: Late[]): void {
    this.late = late;
  }

  setDoing(key: string, doing: Doing): void {
    this.doing.set(key, doing);
  }

  /** Whoever is slapped goes at it for a while. Only here: forge and the agent know nothing of it. */
  slap(key: string, lands: number): Actor | undefined {
    const actor: Actor | undefined = this.actors.get(key);
    if (!actor) return undefined;
    actor.hurried = this.now + lands + SULK_S;
    actor.slaps += 1;
    // Only once you left and come back.
    actor.isWary = true;
    for (const other of this.actors.values())
      if (other !== actor && other.position.distanceTo(actor.position) < GAWK_M)
        other.gawks = { at: actor.position, until: this.now + lands + GAWK_S };
    // Without motion only the face tells.
    actor.person.struck = this.now + (this.isStill ? -1 : lands);

    return actor;
  }

  /** A check or an advisor answered a worker: it walks over and tells them. */
  report(worker: string, room: Room, agent: string): void {
    const from: Actor | undefined = this.actors.get(`staff:${room}:${agent}`);
    const to: Actor | undefined = this.actors.get(worker);
    if (!from || !to?.isThere || to.errand || this.isStill || from.errands.length > 1) return;
    const { index } = to.member.spot;
    const visit: Place | undefined = placesOf(`visit:${room}`)[index];
    if (!visit) return;
    // Those who come together stand next to each other.
    const others: number = [...this.actors.values()].filter(
      (a) => a.errand?.host === worker,
    ).length;
    const away: number = Math.sign(visit.z - to.home.z) * 0.42 * others;
    const { x, z }: Point = standNear({ x: visit.x, z: visit.z + away });
    const at: Place = { x, z, y: 0, yaw: towards({ x, z }, to.home) };
    from.add({ at, holding: 'tablet', gesture: 'hand', stay: REPORT_S, host: worker });
  }

  update(dt: number, viewer?: Point): void {
    const step: number = dt * this.pace;
    this.now += step;
    const hosts = new Set<string>();
    for (const { errand, isThere } of this.actors.values())
      if (errand?.host && isThere) hosts.add(errand.host);
    for (const actor of [...this.actors.values(), ...this.leaving]) {
      this.stroll(actor);
      this.fret(actor);
      const walked: number = this.isStill
        ? 0
        : actor.move(this.now < actor.hurried ? step * 1.7 : step, this.now);
      this.act(actor, hosts, viewer);
      actor.person.update(this.isStill ? 1 : this.now, this.isStill ? 1 : step, walked, this.now);
      if (actor.isLeaving && !actor.errands.length) {
        this.leaving.delete(actor);
        this.crowd.people.delete(actor.person);
      }
    }
    this.drawThings(dt);
  }

  /** Once the truck is off, whoever is free at the dock fetches the broom and sweeps up. */
  clean(litter: Litter): void {
    const actor: Actor | undefined = this.actors.get(SWEEPER);
    if (!actor || this.isStill) return;
    if (actor.person.holding === 'broom') litter.gather(actor.person.bristles());
    if (!litter.isDue || actor.errand) return;
    const at: Place = beside(placesOf('bin')[0]!);
    actor.add({ at, gesture: 'hand', stay: 0.4, done: () => this.sweepOn(actor, litter) });
  }

  /** To the next bit of confetti, and when there is none left, to the bin with it all. */
  private sweepOn(actor: Actor, litter: Litter): void {
    if (actor.isLeaving || actor.errand) return;
    const next: Point | undefined = litter.nearest(actor.position);
    const sweep = { holding: 'broom', gesture: 'sweep' } as const;
    if (next) {
      const at: Place = { ...standNear(next), y: 0, yaw: towards(actor.position, next) };
      actor.errands.push({ ...sweep, at, stay: 0, done: () => this.sweepOn(actor, litter) });
      return;
    }
    const at: Place = beside(placesOf('bin')[0]!);
    actor.errands.push({ ...sweep, at, stay: 0.3, done: () => litter.toss() });
    actor.errands.push({ ...sweep, at, stay: 1.1 });
  }

  private jump(): void {
    for (const actor of [...this.actors.values(), ...this.leaving]) {
      actor.errands.splice(0).forEach(({ done }) => done?.());
      actor.jump();
      actor.isThere = true;
      actor.move(1, this.now);
    }
  }

  /** Gives an actor its part, and sends it to its place if that is a new one. */
  private settle(actor: Actor, member: Member, holding: Holding, isNew = false): void {
    const { kind, index } = actor.member.spot;
    const isMoved: boolean = kind !== member.spot.kind || index !== member.spot.index;
    actor.member = member;
    if (!isMoved && !isNew) return;
    actor.home = placeOf(member);
    actor.homeHolding = member.ticket ? holding : undefined;
    if (actor.errands.length < 2) actor.go();
  }

  /** The one who is done brings the ticket to the desk of the next. */
  private handOver(actor: Actor, next: Member): void {
    const { kind, index } = next.spot;
    const at: Place = placesOf(kind.replace('seat:', 'visit:'))[index] ?? beside(placeOf(next));
    const ticketId: string | undefined = next.ticket?.id;
    this.carry(actor, { at, holding: 'folder', gesture: 'hand', stay: HAND_OVER_S, ticketId });
  }

  private putDown(actor: Actor, { ticket, kind, place }: Item): void {
    this.carried.add(ticket.id);
    const done = (): boolean => this.carried.delete(ticket.id);
    const at: Place = beside(place);
    this.carry(actor, { at, holding: kind, gesture: 'hand', stay: 1, ticketId: ticket.id, done });
  }

  private carry(actor: Actor, errand: Errand): void {
    actor.errands.push(errand);
    actor.go();
  }

  private leave(actor: Actor): void {
    actor.isLeaving = true;
    actor.homeHolding = undefined;
    this.leaving.add(actor);
    actor.errands.push({ at: placesOf('door')[0]!, gesture: 'stand', stay: 0 });
    if (actor.errands.length === 1) actor.go();
  }

  private lay(
    lying: Map<string, Item>,
    tickets: TicketSummary[],
    kind: Item['kind'],
    where: string,
  ): void {
    placesOf(where).forEach((place, index) => {
      const ticket: TicketSummary | undefined = tickets[index];
      if (!ticket) return;
      const before: Vector3 | undefined = this.items.get(ticket.id)?.at;
      const at: Vector3 = before ?? new Vector3(place.x, place.y, place.z);
      lying.set(ticket.id, { ticket, kind, place, at });
    });
  }

  /** Whoever has no ticket gets up now and then for a coffee, or sits down. */
  private stroll(actor: Actor): void {
    const { member, isThere } = actor;
    const isFree: boolean = member.mood === 'free' && member.role === 'worker';
    if (!isFree || member.room === 'deploy' || !isThere || actor.isLeaving) return;
    if (this.now < actor.nextStroll || this.isStill || actor.errand) return;
    actor.nextStroll = this.now + 25 + Math.random() * 35;
    const taken = new Set([...this.actors.values()].map(({ home }) => home));
    const open: Place[] = [...placesOf('idle'), ...placesOf('sofa')].filter((p) => !taken.has(p));
    actor.home = open[Math.floor(Math.random() * open.length)] ?? actor.home;
    actor.go();
  }

  /** Whoever takes far too long gets up now and then, and walks up and down. */
  private fret(actor: Actor): void {
    const { member, isThere, home } = actor;
    const isLate: boolean = this.late.some(({ ticket }) => ticket.id === member.ticket?.id);
    if (!isLate || member.mood !== 'work' || !isThere || actor.errand || this.isStill) return;
    if (this.now < actor.nextStroll || this.now < actor.hurried) return;
    actor.nextStroll = this.now + FRET_S;
    // Behind the chair, along the desk.
    const back: Point = { x: home.x - Math.sin(home.yaw) * 0.6, z: home.z };
    for (const way of [1, -1, 1, -1]) {
      const { x, z }: Point = standNear({ x: back.x, z: back.z + way * 0.95 });
      actor.errands.push({
        at: { x, z, y: 0, yaw: way > 0 ? Math.PI : 0 },
        gesture: 'think',
        stay: 0.5,
      });
    }
    actor.go();
  }

  /** Looks up at who comes by; and whoever was slapped before keeps an eye on you. */
  private notice(actor: Actor, viewer?: Point): boolean {
    const { person, member, gawks, position } = actor;
    const far: number = viewer
      ? Math.hypot(viewer.x - position.x, viewer.z - position.z)
      : Infinity;
    const isNear: boolean = far < NEAR_M;
    if (isNear && this.now - actor.greeted > GREET_AGAIN_S) actor.greeted = this.now;
    if (far > NEAR_M * 1.4) actor.isWary = false;
    if (actor.slaps && far < WARY_M && !actor.isWary && this.now > actor.hurried - SULK_S + 3)
      [actor.isWary, actor.waryAt] = [true, this.now];
    const isIdle: boolean = member.mood === 'free' || member.mood === 'wait';
    const isGlancing: boolean = this.now - actor.greeted < GLANCE_S;
    const isLooking: boolean = isNear && (isIdle || isGlancing || actor.slaps > 0);
    person.lookAt = isLooking && viewer ? { x: viewer.x, y: 1.45, z: viewer.z } : undefined;
    if (gawks && this.now < gawks.until) person.lookAt = gawks.at;

    return isNear;
  }

  /** Someone reads along behind its back: it feels that, and looks round. Gives the pose, if any. */
  private feel(actor: Actor, viewer?: Point): Gesture | undefined {
    const { person, member, position, home } = actor;
    if (member.mood !== 'work' || this.isStill) return undefined;
    const round: number = viewer
      ? Math.atan2(viewer.x - position.x, viewer.z - position.z) - home.yaw
      : 0;
    const turn: number = angle(round);
    const isBehind: boolean =
      !!viewer &&
      Math.hypot(viewer.x - position.x, viewer.z - position.z) < BEHIND_M &&
      Math.abs(turn) > BEHIND_TURN;
    if (!isBehind) actor.watchedSince = undefined;
    else actor.watchedSince ??= this.now;
    const since: number = this.now - actor.caughtAt;
    const isCalm: boolean = since > CAUGHT_AGAIN_S && this.now > actor.hurried;
    if (isCalm && this.now - (actor.watchedSince ?? this.now) > FEELS_S) {
      actor.caughtAt = this.now;
      actor.shoulder = turn < 0 ? -1 : 1;
    }
    const [act, share] = caught(this.now - actor.caughtAt);
    if (act !== 'peek') return act;
    // Over the shoulder it began with, also when you step to the other side.
    const far: number = turn * actor.shoulder;
    person.over = actor.shoulder * (far < -1 ? far + Math.PI * 2 : Math.max(0, far)) * share;
    person.lookAt = undefined;

    return act;
  }

  private act(actor: Actor, hosts: Set<string>, viewer?: Point): void {
    const { person, member, errand, isThere } = actor;
    const isNear: boolean = this.notice(actor, viewer);
    const isIdle: boolean = member.mood === 'free' || member.mood === 'wait';
    person.folder = member.mood === 'wait' ? this.colorOf.human : FOLDER;
    if (!isThere) {
      person.holding = errand ? errand.holding : actor.homeHolding;
      if (!errand && member.mood === 'wait') person.holding = 'folder';
      return;
    }
    if (errand) {
      person.holding = errand.holding;
      person.gesture = errand.gesture;
      return;
    }
    const { y } = actor.home;
    if (y) person.seat = y + HIPS_ABOVE_SEAT;
    const [gesture, holding] = this.atHome(actor, hosts.has(member.key), y > 0);
    const isHurried: boolean = this.now < actor.hurried && member.mood === 'work' && y > 0;
    person.gesture = isHurried ? 'hurry' : gesture;
    person.holding = holding;
    const isCheering: boolean = this.now - this.cheers < CHEER_S && member.mood !== 'stuck';
    if (isCheering && holding !== 'folder' && holding !== 'crate') {
      person.gesture = y ? 'cheerSeated' : 'cheer';
      person.holding = undefined;
      return;
    }
    if (this.now - actor.waryAt < FLINCH_S) {
      person.gesture = y ? 'flinchSeated' : 'flinch';
      person.holding = undefined;
      return;
    }
    const felt: Gesture | undefined = y ? this.feel(actor, viewer) : undefined;
    if (felt) {
      person.gesture = felt;
      return;
    }
    if (!isNear) return;
    const isGreeting: boolean = this.now - actor.greeted < 2.2 && isIdle && !y;
    if (isGreeting && holding !== 'folder') person.gesture = 'wave';
  }

  private atHome(
    { member: { mood, role, key, room }, person }: Actor,
    isHost: boolean,
    isSeated: boolean,
  ): [Gesture, Holding?] {
    if (mood === 'wait') return ['queue', 'folder'];
    if (mood === 'stuck') return [isSeated ? 'hail' : 'stand'];
    if (mood === 'work') {
      if (!isSeated) return ['hand', 'crate'];
      if (isHost) return ['report'];
      if (sipOf(this.now, person.seed) !== undefined) return ['sip', 'mug'];

      return [GESTURES[this.doing.get(key)?.act ?? 'start']];
    }
    if (role !== 'worker') return ['tablet', 'tablet'];
    if (isSeated) return ['lounge'];

    return room === 'deploy' ? ['stand'] : ['coffee', 'mug'];
  }

  private drawThings(dt: number): void {
    const { things } = this.crowd;
    things.clear();
    for (const [id, { kind, place, at, ticket }] of this.items) {
      if (this.carried.has(id)) continue;
      const way: Vector3 | undefined = this.wayIn(id);
      const to: Vector3 = way ?? new Vector3(place.x, place.y, place.z);
      at.lerp(to, this.isStill ? 1 : 1 - Math.exp(-dt * (way ? 8 : 3)));
      const isOnShelf: boolean = kind === 'folder';
      this.pose.position.copy(at);
      // Pulled out a little, so that it shows from above.
      if (isOnShelf) this.pose.position.x += Math.sin(place.yaw) * 0.2;
      // By hand, so nothing lies quite straight.
      const askew: number = ((hashOf(ticket.id) % 100) / 100 - 0.5) * (isOnShelf ? 0.12 : 0.22);
      this.pose.rotation.set(isOnShelf ? -0.12 : 0, place.yaw + askew, 0, 'YXZ');
      this.pose.scale.setScalar(isOnShelf ? 0.82 : 1);
      this.put(`item:${id}`, kind, kind === 'crate' ? '#c99a66' : FOLDER);
    }
    this.pileUp();
    const [bin] = placesOf('bin');
    // The broom leans by the bin while nobody sweeps.
    if (bin && this.actors.get(SWEEPER)?.person.holding !== 'broom') {
      this.pose.position.set(bin.x + 0.36, 0.8, bin.z - 0.05);
      this.pose.rotation.set(0.32, 0, 0);
      this.pose.scale.setScalar(1);
      this.put('broom', 'broom', FOLDER);
    }
    for (const { member, isThere, errand } of this.actors.values()) {
      const tray: Place | undefined = placesOf(member.spot.kind.replace('seat', 'tray'))[
        member.spot.index
      ];
      if (!member.ticket || !isThere || errand || !tray || member.spot.kind === 'queue') continue;
      this.pose.position.set(tray.x, tray.y + 0.02, tray.z);
      this.pose.rotation.set(-Math.PI / 2, 0, tray.yaw + Math.PI / 2, 'YXZ');
      this.pose.scale.setScalar(0.8);
      this.put(`tray:${member.key}`, 'folder', FOLDER);
    }
  }

  /** A stack of folders in each department, one for every ticket that takes too long there. */
  private pileUp(): void {
    for (const [i, { ticket, room }] of this.late.slice(0, MOST_PILED).entries()) {
      const [at] = placesOf(`pile:${room}`);
      if (!at) continue;
      const below: number = this.late.slice(0, i).filter((l) => l.room === room).length;
      const askew: number = ((hashOf(ticket.id) % 100) / 100 - 0.5) * 0.7;
      this.pose.position.set(at.x, 0.03 + below * 0.045, at.z);
      this.pose.rotation.set(-Math.PI / 2, 0, askew, 'YXZ');
      this.pose.scale.setScalar(1);
      this.put(`late:${ticket.id}`, 'folder', LATE);
    }
  }

  private put(key: string, kind: Thing['kind'], color: string): void {
    this.pose.updateMatrix();
    this.crowd.things.set(key, { kind, color, matrix: new Matrix4().copy(this.pose.matrix) });
  }
}
