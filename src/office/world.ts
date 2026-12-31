// The scene: loads the models, lights them, draws every frame, and tells the page what is pointed at.
// The page tells it who is there (`setCast`) and what they do; it never asks forge itself.
import type { BufferGeometry, MeshStandardMaterial, Texture } from 'three';
import {
  CanvasTexture,
  Color,
  DirectionalLight,
  DoubleSide,
  Mesh,
  MeshBasicMaterial,
  NeutralToneMapping,
  NoColorSpace,
  PCFShadowMap,
  PMREMGenerator,
  PlaneGeometry,
  PointLight,
  RingGeometry,
  Raycaster,
  Scene,
  ShaderChunk,
  SphereGeometry,
  BoxGeometry,
  TextureLoader,
  Timer,
  Vector2,
  Vector3,
  WebGLRenderer,
  Group,
  Object3D,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import dayUrl from './assets/day.webp?url';
import nightUrl from './assets/night.webp?url';
import officeUrl from './assets/office.glb?url';
import peopleUrl from './assets/people.glb?url';
import type { GateDecision, TicketSummary } from '../api/types';
import { getPref } from '../lib/prefs';
import { hasOpenDialog, isTyping } from '../lib/shortcut';
import { ROOMS, type Cast, type Doing } from './cast';
import { Cups } from './cups';
import { Desk, type Paper } from './desk';
import { Director, type Actor } from './director';
import { Eye } from './eye';
import { DEPTH, WIDTH, placesOf } from './floor';
import { Crowd, type Gesture, type Person } from './people';
import { boxOf, sheetAt, type Box, type Sheet } from './library';
import type { Honour } from './honours';
import type { Corner, Look } from './looking';
import { Party } from './party';
import { Smoke } from './smoke';
import type { Late } from './trouble';
import { SWING_S, Slap } from './slap';
import { Sound } from './sound';
import { Screen, TONES, type Board, type Numbers, type Row } from './screens';

export type Pick =
  | { kind: 'member'; key: string }
  /** The computer that member works on. */
  | { kind: 'computer'; key: string }
  | { kind: 'ticket'; id: string }
  | { kind: 'artifact'; id: string }
  /** The whiteboard itself. */
  | { kind: 'library' }
  /** Yours. */
  | { kind: 'chair' };

interface Events {
  onPick: (pick?: Pick) => void;
  onHover: (pick?: Pick) => void;
  /** The mouse moves the view, or is free again. */
  onLock: (isLocked: boolean) => void;
  onShipped: (tickets: TicketSummary[]) => void;
  /** You walked off from your chair. */
  onStand: () => void;
}

/** The most light a texel of the baked maps can hold: models/office.py writes its square root. */
const LIGHT_RANGE = 4;
const SUN_FROM = new Vector3(9, 14, 11);
const HEAD_Y = 1.5;
const CLICK_PX = 6;
const SLOW_FRAME_MS = 26;

/** By day only the bounced light is baked, and the sun is real; by night every lamp is baked. */
const LIGHT_CODE: string = ShaderChunk.lights_fragment_maps.replace(
  'vec3 lightMapIrradiance = lightMapTexel.rgb * lightMapIntensity;',
  `vec3 lightMapNight = texture2D( nightMap, vLightMapUv ).rgb;
   vec3 lightMapIrradiance = mix( lightMapTexel.rgb * lightMapTexel.rgb, lightMapNight * lightMapNight, night ) * lightMapIntensity;`,
);

/** Where to look for each department, and from how far. */
const VIEWS: Record<Corner, { kind: string; far: number; z?: number; y?: number }> = {
  wall: { kind: 'board:wall', far: 15, y: 2.9 },
  intake: { kind: 'board:intake', far: 14, z: 4 },
  plan: { kind: 'board:plan', far: 15, z: 4.4 },
  build: { kind: 'board:build', far: 18, z: 4.6 },
  review: { kind: 'board:review', far: 16, z: 4.4 },
  checks: { kind: 'beacon', far: 12 },
  done: { kind: 'pallet', far: 12, z: 1 },
  library: { kind: 'board:library', far: 6.6, z: 0.4, y: 1.2 },
  trophies: { kind: 'board:trophies', far: 6, z: 0.3, y: 1 },
  you: { kind: 'chief', far: 13, z: -2.4 },
};

// NOTE: three.js softens a shadow with 5 samples, turned another way at each pixel: grain that crawls
// as you walk. 16 samples that stay put give the same soft edge without it.
ShaderChunk.shadowmap_pars_fragment = ShaderChunk.shadowmap_pars_fragment.replace(
  /float phi = interleavedGradientNoise[\s\S]*?\) \* 0\.2;/,
  `shadow = 0.0;
  for ( int i = 0; i < 16; i ++ )
    shadow += texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( i, 16, 0.0 ) * radius, shadowCoord.z ) ) / 16.0;`,
);

/** How high the truck's door is. */
const GATE_M = 2.3;
/** Who sits at a computer, and how often it is the mouse and not the keys. */
const CLICKS: Partial<Record<Gesture, number>> = { type: 0.15, search: 0.65, hurry: 0 };
/** From the sheets on one side of the whiteboard to those on the other. */
const BOARD_M = 0.06;
/** The longest pause between two bursts of typing. */
const PAUSE_S = 2.4;

/** How far your hand reaches, on foot. */
const REACH_M = 3.2;
const RELOCK_MS = 1400;
/** The share of the width that is its edge, and how fast the view turns there, as mouse pixels. */
const EDGE = 0.12;
const EDGE_PX_S = 700;

export class World {
  /** What the page draws over the scene, by what it belongs to: an actor's key or `ticket:<id>`. */
  readonly labels = new Map<string, HTMLElement>();
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly eye: Eye;
  private readonly timer = new Timer();
  private readonly sun = new DirectionalLight('#ffedd2', 3.2);
  private readonly night = { value: 0 };
  private isDark = false;
  private crowd?: Crowd;
  private director?: Director;
  private readonly screens = new Map<string, Screen[]>();
  /** The last lines of each worker's log, to draw them again when the cast changes. */
  private readonly logs = new Map<string, Parameters<Screen['log']>>();
  private readonly rings: Mesh<RingGeometry, MeshBasicMaterial>[] = [];
  private readonly beacon = new Mesh(new SphereGeometry(0.085, 20, 14), new MeshBasicMaterial());
  private readonly glow = new PointLight(TONES.wait, 0, 3.5);
  /** What shows behind the windows. */
  private panes?: MeshStandardMaterial;
  private isChecking = false;
  private isBroken = false;
  private late: Late[] = [];
  private tempo = 1;
  private smoke?: Smoke;
  /** What each of them is heard doing, and until when. */
  private readonly atDesk = new WeakMap<Person, { stop?: () => void; until: number }>();
  private cups?: Cups;
  private readonly desk = new Desk();
  private sheets: Sheet[] = [];
  /** Over the sheet that is pointed at. */
  private readonly shade = new Mesh(
    new PlaneGeometry(1, 1),
    new MeshBasicMaterial({
      color: '#2f8599',
      transparent: true,
      opacity: 0.16,
      toneMapped: false,
    }),
  );
  private readonly backShade = this.shade.clone();
  /** A panel is open, which needs the mouse. */
  private isCovered = false;
  private hovered?: Pick;
  private selected?: Pick;
  private pointer?: { x: number; y: number; far: number };
  /** On foot with nothing open: the mouse turns the view, also while the browser won't lock it. */
  private isLooking = false;
  /** Where the mouse last was, while it is on the office. */
  private mouse?: PointerEvent;
  private readonly raycaster = new Raycaster();
  private readonly cleanup = new AbortController();
  private readonly watcher: ResizeObserver;
  private frames = { count: 0, ms: 0 };
  private wants?: { cast: Cast };
  private hand?: Slap;
  private readonly sound = new Sound();
  private party?: Party;
  private readonly truck = new Group();
  private readonly door = new Object3D();

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly events: Events,
    private readonly isStill: boolean,
    private readonly colorOf: { human: string; ink: string },
  ) {
    // Throws where the browser has no WebGL: the page says so.
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.toneMapping = NeutralToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.eye = new Eye(canvas, isStill);
    this.watcher = new ResizeObserver(() => this.resize());
    this.watcher.observe(canvas.parentElement!);
    this.addSun();
    this.listen();
  }

  async load(): Promise<void> {
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const light = async (url: string): Promise<Texture> => {
      const texture: Texture = await new TextureLoader().loadAsync(url);
      texture.flipY = false;
      texture.colorSpace = NoColorSpace;
      texture.anisotropy = 4;

      return texture;
    };
    const [office, people, day, night] = await Promise.all([
      loader.loadAsync(officeUrl),
      loader.loadAsync(peopleUrl),
      light(dayUrl),
      light(nightUrl),
      document.fonts.load("600 20px 'Geist Variable'"),
      document.fonts.load("500 20px 'Geist Mono Variable'"),
    ]);
    if (this.cleanup.signal.aborted) return;
    this.addOffice(office.scene, day, night);
    this.addShell();
    this.addScreens();
    this.scene.add(this.desk.root);
    this.addMarks();
    const roomLight: Texture = this.roomLight();
    this.crowd = new Crowd(people.scene, this.scene, roomLight);
    this.smoke = new Smoke(this.scene, roomLight);
    this.cups = new Cups(roomLight);
    this.scene.add(this.cups.root);
    this.party = new Party(this.scene, this.truck, this.door, this.sound);
    this.director = new Director(this.crowd, this.isStill, this.colorOf);
    this.director.pace = this.tempo;
    this.director.setLate(this.late);
    if (this.wants) this.setCast(this.wants.cast);
    this.night.value = this.isDark ? 1 : 0;
    this.resize();
    await this.renderer.compileAsync(this.scene, this.eye.camera);
    if (this.cleanup.signal.aborted) return;
    this.renderer.setAnimationLoop(() => this.frame());
  }

  dispose(): void {
    this.cleanup.abort();
    this.watcher.disconnect();
    this.renderer.setAnimationLoop(null);
    this.eye.dispose();
    this.sound.dispose();
    this.scene.traverse((node) => {
      if (!(node instanceof Mesh)) return;
      (node.geometry as BufferGeometry).dispose();
      const material = node.material as MeshStandardMaterial;
      material.map?.dispose();
      material.lightMap?.dispose();
      material.dispose();
    });
    this.renderer.dispose();
  }

  setDark(isDark: boolean): void {
    this.isDark = isDark;
  }

  setCast(cast: Cast, isCut = false): void {
    this.wants = { cast };
    this.isChecking = cast.belt.length > 0;
    this.director?.setCast(cast, isCut);
    if (!this.director) return;
    for (const key of this.logs.keys()) if (!this.director.actors.has(key)) this.logs.delete(key);
    this.drawDesks();
  }

  /** What goes wrong: the machine smokes, folders pile up, and who takes too long walks up and down. */
  setTrouble(isBroken: boolean, late: Late[]): void {
    this.isBroken = isBroken;
    this.late = late;
    this.director?.setLate(late);
  }

  setHonours(honours: readonly Honour[]): void {
    this.cups?.set(honours);
    honours.forEach(({ title, note }, i) => this.screens.get('plaque')?.[i]?.plate(title, note));
  }

  /** How fast people live: 1 is as it happens. */
  setPace(pace: number): void {
    this.tempo = pace;
    if (this.director) this.director.pace = pace;
  }

  /** On a tour or on TV the camera glides. */
  setCalm(isCalm: boolean): void {
    this.eye.isCalm = isCalm;
  }

  /** Looks at something for a tour or the TV. */
  show(look: Look): void {
    if (look === 'all') this.lookOver();
    else if (typeof look === 'string') this.lookAtRoom(look);
    else if ('ticket' in look) this.watch(look.ticket);
    else this.watchPerson(look.member);
  }

  /** From close by, for as long as they are there. */
  private watchPerson(key: string): void {
    const at = (): Vector3 | undefined => this.director?.actors.get(key)?.position;
    const point: Vector3 | undefined = at();
    if (!point || this.eye.isWalking) return;
    this.eye.lookAt(point, 6.5);
    this.eye.follow = at;
  }

  setDoing(key: string, name: string, doing: Doing, lines: Row[]): void {
    this.director?.setDoing(key, doing);
    this.logs.set(key, [name, lines]);
    this.drawDesks();
  }

  report(...args: Parameters<Director['report']>): void {
    this.director?.report(...args);
  }

  setBoard(room: string, board: Board): void {
    this.screens.get(`board:${room}`)?.[0]?.board(board);
  }

  setSaying(screen: 'you' | 'checks', ...words: Parameters<Screen['say']>): void {
    this.screens.get(`screen:${screen}`)?.[0]?.say(...words);
  }

  /** Marks what is open, and looks at it. */
  select(pick?: Pick): void {
    this.selected = pick;
    if (this.eye.isWalking) return;
    if (!pick) {
      this.eye.follow = undefined;
      return;
    }
    const point: Vector3 | undefined = this.pointOf(pick);
    if (!point) return;
    this.eye.lookAt(point, 10);
    this.eye.follow = () => this.pointOf(pick);
  }

  /** Follows a ticket as it is carried on, until the view is moved. */
  watch(id: string): void {
    const point: Vector3 | undefined = this.director?.find(id);
    if (!point || this.eye.isWalking) return;
    this.eye.lookAt(point, 13);
    this.eye.follow = () => this.director?.find(id);
  }

  /** A panel covers this much on the right, and this share of the height at the bottom. */
  cover(right: number, bottom: number): void {
    this.isCovered = right > 0 || bottom > 0;
    this.eye.cover(right, bottom * this.canvas.clientHeight);
  }

  lookOver(): void {
    this.eye.lookOver();
  }

  lookAtRoom(room: Corner): void {
    const { kind, far, z = 0, y } = VIEWS[room];
    const [place] = placesOf(kind);
    if (!place) return;
    this.eye.follow = undefined;
    this.eye.lookAt({ x: place.x, y, z: place.z + z }, far, true, room === 'intake');
  }

  walk(): void {
    this.eye.walk(this.selected && this.pointOf(this.selected));
    // NOTE: an open panel needs the mouse; closing it gives the mouse to the view.
    if (!this.isCovered) this.lock();
  }

  /** In your chair the mouse stays free, to pick up papers; a drag looks round. */
  sit(): void {
    const [chair] = placesOf('chief');
    if (!chair) return;
    this.eye.sit(chair);
    this.unlock();
  }

  stand(): void {
    if (!this.eye.isSeated) return;
    this.eye.stand();
    if (!this.isCovered) this.lock();
  }

  setPapers(papers: readonly Paper[]): void {
    this.desk.set(papers);
  }

  stamp(ticketId: string, decision: GateDecision): void {
    if (this.desk.stamp(ticketId, decision)) this.sound.stamp();
  }

  /** The ticket whose paper you hold: the one that is open, or else the one you point at. */
  private get held(): string | undefined {
    if (!this.eye.isSeated) return undefined;
    const pick: Pick | undefined = this.selected ?? this.hovered;

    return pick?.kind === 'ticket' ? pick.id : undefined;
  }

  rise(): void {
    this.unlock();
    this.eye.rise();
  }

  unlock(): void {
    this.isLooking = false;
    if (document.pointerLockElement) document.exitPointerLock();
  }

  /** The panel is closed: on foot, the mouse turns the view again. */
  relock(): void {
    if (this.eye.isWalking) this.lock();
  }

  /**
   * On foot your hand swings each time, at who is close: `key`, or else whoever is in front of you.
   * With `isFar`, or from above, `key` is slapped wherever they are.
   */
  slap(key?: string, isFar = false): void {
    const { eye } = this;
    const near: string | undefined =
      isFar && !this.isNear(key) ? undefined : this.inReach(key)?.key;
    const isByHand: boolean = eye.isWalking && (!!near || !isFar);
    const whom: string | undefined = isByHand ? near : key;
    const actor: Actor | undefined = whom ? this.director?.slap(whom, SWING_S) : undefined;
    if (!actor && !isByHand) return;
    this.hand ??= new Slap(this.scene, this.sound);
    this.hand.play(actor?.person, isByHand, this.isStill);
    if (!actor) return;
    // Your hand goes from right to left, the glove from behind.
    const turn: number = actor.person.root.rotation.y - eye.yaw;
    actor.person.blow = isByHand
      ? { left: -Math.cos(turn), ahead: -Math.sin(turn) }
      : { left: 0, ahead: 1 };
    if (isByHand) eye.lungeAt(actor.position, SWING_S);
  }

  /** For a look from the browser's console: where everyone is, and how fast it draws. */
  get state(): object {
    return {
      actors: [...(this.director?.actors.values() ?? [])].map(
        ({ member, position, isThere, person }) => ({
          key: member.key,
          agent: member.agent.name,
          mood: member.mood,
          ticket: member.ticket?.key,
          at: [position.x, position.z].map((v) => Math.round(v * 100) / 100),
          isThere,
          gesture: person.gesture,
        }),
      ),
      ratio: this.renderer.getPixelRatio(),
      frameMs: this.frames.count ? this.frames.ms / this.frames.count : 0,
      calls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
    };
  }

  private addSun(): void {
    const { sun } = this;
    sun.position.copy(SUN_FROM).multiplyScalar(1.6);
    sun.castShadow = true;
    sun.shadow.mapSize.set(4096, 4096);
    Object.assign(sun.shadow.camera, {
      left: -18,
      right: 18,
      top: 13,
      bottom: -13,
      near: 5,
      far: 60,
    });
    sun.shadow.bias = -0.0003;
    sun.shadow.normalBias = 0.025;
    sun.shadow.radius = 5;
    this.scene.add(sun, sun.target);
  }

  private addOffice(office: Group, day: Texture, night: Texture): void {
    const meshes: Mesh[] = [];
    office.traverse((node: Object3D) => {
      if (node instanceof Mesh) meshes.push(node);
    });
    for (const mesh of meshes) {
      const material = mesh.material as MeshStandardMaterial;
      if (material.name === 'glass') {
        Object.assign(material, {
          transparent: true,
          opacity: 0.16,
          depthWrite: false,
          side: DoubleSide,
        });
        continue;
      }
      if (material.name === 'sky') this.panes = material;
      material.lightMap = day;
      material.lightMapIntensity = LIGHT_RANGE * Math.PI;
      material.onBeforeCompile = (shader) => {
        shader.uniforms.nightMap = { value: night };
        shader.uniforms.night = this.night;
        shader.fragmentShader =
          `uniform sampler2D nightMap;\nuniform float night;\n${shader.fragmentShader}`.replace(
            '#include <lights_fragment_maps>',
            LIGHT_CODE,
          );
      };
      // NOTE: a rug is too thin for the shadow map, which would draw a saw's edge along it.
      mesh.castShadow = !/^(rug|oak|slab|concrete)/.test(material.name);
      mesh.receiveShadow = true;
    }
    // The truck drives off now and then.
    for (const name of ['van', 'doorL', 'doorR']) {
      const part: Object3D | undefined = office.getObjectByName(name);
      if (part) this.truck.add(part);
    }
    this.scene.add(office, this.truck);
  }

  /** The two walls you look over from outside: they show only from within. And a shadow beneath. */
  private addShell(): void {
    const wall = new MeshBasicMaterial({ color: '#e9dfd2' });
    const face = (from: number, to: number, low: number, high: number, look = wall): Mesh => {
      // Hung from its top, so that a door rolls up.
      const sheet: BufferGeometry = new PlaneGeometry(to - from, high - low);
      const mesh = new Mesh(sheet.translate(0, (low - high) / 2, 0), look);
      mesh.position.set((from + to) / 2, high, DEPTH / 2 + 0.12);
      mesh.rotation.y = Math.PI;
      mesh.name = 'shell';

      return mesh;
    };
    const [gate, edge]: [number, number] = [WIDTH / 2 - 2.5, WIDTH / 2 + 0.3];
    const front: Mesh[] = [face(-edge, gate, 0, 3.1), face(gate, edge, GATE_M, 3.1)];
    this.door.position.set(0, GATE_M, 0);
    const leaf: Mesh = face(gate, edge, 0, GATE_M, new MeshBasicMaterial({ color: '#c9bfb2' }));
    leaf.position.y = 0;
    this.door.add(leaf);
    const side = new Mesh(new PlaneGeometry(DEPTH + 0.6, 3.1), wall);
    side.position.set(WIDTH / 2 + 0.12, 1.55, 0);
    side.rotation.y = -Math.PI / 2;
    side.name = 'shell';

    const canvas: HTMLCanvasElement = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const context = canvas.getContext('2d')!;
    const fade: CanvasGradient = context.createRadialGradient(64, 64, 20, 64, 64, 64);
    fade.addColorStop(0, 'rgb(40 30 20 / 0.34)');
    fade.addColorStop(1, 'rgb(40 30 20 / 0)');
    context.fillStyle = fade;
    context.fillRect(0, 0, 128, 128);
    const shadow = new Mesh(
      new PlaneGeometry(WIDTH * 1.35, DEPTH * 1.45),
      new MeshBasicMaterial({
        map: new CanvasTexture(canvas),
        transparent: true,
        depthWrite: false,
      }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.set(-0.8, -0.66, 0.6);
    this.scene.add(...front, this.door, side, shadow);
  }

  private addScreens(): void {
    const kinds: string[] = [...ROOMS];
    const add = (kind: string, density: number): void => {
      const screens: Screen[] = placesOf(kind).map((place) => new Screen(place, density));
      for (const { mesh } of screens) {
        mesh.userData.room = kind.startsWith('board:') ? kind.slice(6) : undefined;
        this.scene.add(mesh);
      }
      this.screens.set(kind, screens);
    };
    kinds.forEach((room) => add(`screen:${room}`, 620));
    ['you', 'checks'].forEach((name) => add(`screen:${name}`, 420));
    ['intake', ...ROOMS].forEach((room) => add(`board:${room}`, 300));
    ['checks', 'done'].forEach((room) => add(`board:${room}`, 460));
    add('board:wall', 230);
    add('board:library', 900);
    add('board:trophies', 420);
    add('plaque', 760);
    this.screens.get('board:trophies')?.[0]?.plate('Trophies');
    for (const { mesh } of this.screens.get('plaque') ?? []) mesh.userData.room = 'trophies';
    this.shade.visible = false;
    this.backShade.visible = false;
    const front: Mesh | undefined = this.screens.get('board:library')?.[0]?.mesh;
    if (!front) return;
    front.add(this.shade);
    // The same sheets again on the back, for who comes from the other side.
    const back = new Mesh(front.geometry, front.material);
    back.userData.room = 'library';
    back.position.z = -BOARD_M;
    back.rotation.y = Math.PI;
    back.add(this.backShade);
    front.add(back);
  }

  setLibrary(sheets: Sheet[], note: string): void {
    this.sheets = sheets;
    this.screens.get('board:library')?.[0]?.library(sheets, note);
  }

  /** Shades a sheet: the one the mouse is on, here or in the list. */
  point(id?: string): void {
    const box: Box | undefined = this.boxOfSheet(id);
    this.shade.visible = !!box;
    this.backShade.visible = !!box;
    if (!box) return;
    const { w = 1, h = 1 } = placesOf('board:library')[0]!;
    this.shade.position.set(box.x + box.w / 2 - w / 2, h / 2 - box.y - box.h / 2, 0.004);
    this.shade.scale.set(box.w, box.h, 1);
    this.backShade.position.copy(this.shade.position);
    this.backShade.scale.copy(this.shade.scale);
  }

  private boxOfSheet(id?: string): Box | undefined {
    const index: number = id ? this.sheets.findIndex((sheet) => sheet.id === id) : -1;
    const { w = 1, h = 1 } = placesOf('board:library')[0]!;

    return index < 0 ? undefined : boxOf(index, w, h);
  }

  private addMarks(): void {
    for (const color of [this.colorOf.human, this.colorOf.ink]) {
      const ring = new Mesh(
        new RingGeometry(0.33, 0.39, 48),
        new MeshBasicMaterial({ color, transparent: true, opacity: 0.9, toneMapped: false }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.visible = false;
      this.rings.push(ring);
      this.scene.add(ring);
    }
    const [at] = placesOf('beacon');
    if (at) this.beacon.position.set(at.x, at.y + 0.08, at.z);
    this.glow.position.copy(this.beacon.position);
    this.scene.add(this.beacon, this.glow);
  }

  /** The light that falls on people: a bright ceiling, warm walls and floor. */
  private roomLight(): Texture {
    const room = new Scene();
    const box = (color: string, power: number, size: number[], at: number[]): void => {
      const material = new MeshBasicMaterial({
        color: new Color(color).multiplyScalar(power),
        side: DoubleSide,
      });
      const mesh = new Mesh(new BoxGeometry(...size), material);
      mesh.position.fromArray(at);
      room.add(mesh);
    };
    box('#f5ede2', 0.62, [20, 10, 20], [0, 0, 0]);
    box('#c79f74', 0.42, [19, 0.1, 19], [0, -4.8, 0]);
    box('#eef4ff', 2.6, [12, 0.1, 12], [0, 4.8, 0]);
    const maker = new PMREMGenerator(this.renderer);
    const { texture } = maker.fromScene(room, 0.06);
    maker.dispose();

    return texture;
  }

  private resize(): void {
    const { clientWidth: width, clientHeight: height } = this.canvas.parentElement!;
    if (!width || !height) return;
    this.renderer.setSize(width, height, false);
    this.eye.resize(width, height);
  }

  private frame(): void {
    this.timer.update();
    // NOTE: after a while in the background one step must not be minutes long.
    const dt: number = Math.min(this.timer.getDelta(), 0.1);
    const t: number = this.timer.getElapsed();
    this.pace(this.timer.getDelta() * 1000);
    this.light(dt, t);
    this.director?.update(dt, this.eye.feet);
    this.smoke?.update(dt, this.isBroken, this.isStill);
    this.crowd?.draw();
    this.lookOn(dt);
    this.eye.update(dt);
    this.eye.camera.updateMatrixWorld();
    this.desk.update(dt, this.eye.camera, this.held, this.isStill);
    this.hand?.update(dt, this.eye.camera);
    const landed: TicketSummary[] = this.director?.landed() ?? [];
    if (landed.length) this.events.onShipped(landed);
    if (this.party && this.director?.load(this.party.isReady)) {
      this.party.start(this.isStill);
      this.director.cheer();
    }
    this.party?.update(dt);
    if (this.party) this.director?.clean(this.party);
    this.hear();
    this.look();
    this.mark(t);
    this.placeLabels();
    this.renderer.render(this.scene, this.eye.camera);
  }

  /** On a slow computer it draws fewer pixels rather than fewer frames. */
  private pace(ms: number): void {
    // NOTE: a browser draws a page in the background slowly on purpose.
    if (ms > 250 || !document.hasFocus()) return;
    this.frames.count += 1;
    this.frames.ms += ms;
    if (this.frames.count < 90) return;
    const isSlow: boolean = this.frames.ms / this.frames.count > SLOW_FRAME_MS;
    const ratio: number = this.renderer.getPixelRatio();
    if (isSlow && ratio > 0.8) {
      this.renderer.setPixelRatio(Math.max(0.8, ratio * 0.8));
      this.resize();
    }
    this.frames = { count: 0, ms: 0 };
  }

  private light(dt: number, t: number): void {
    const goal: number = this.isDark ? 1 : 0;
    const share: number = this.isStill ? 1 : 1 - Math.exp(-dt * 2.6);
    this.night.value += (goal - this.night.value) * share;
    const n: number = this.night.value;
    this.sun.intensity = 3.2 + (0.22 - 3.2) * n;
    // Paper does not shine at night, as a screen does.
    this.screens.get('board:library')?.[0]?.mesh.material.color.setScalar(1 - n * 0.42);
    this.desk.brightness = 1 - n * 0.42;
    this.sun.color.set('#ffedd2').lerp(new Color('#9db4ff'), n);
    if (this.crowd) this.crowd.brightness = 1 + (0.42 - 1) * n;
    if (this.cups) this.cups.brightness = 1 + (0.42 - 1) * n;
    for (const kind of ['plaque', 'board:trophies'])
      for (const { mesh } of this.screens.get(kind) ?? [])
        mesh.material.color.setScalar(1 - n * 0.55);
    for (const node of this.scene.children)
      if (node.name === 'shell')
        ((node as Mesh).material as MeshBasicMaterial).color
          .set('#e9dfd2')
          .lerp(new Color('#3b3128'), n);
    const [leaf] = this.door.children as [Mesh<BufferGeometry, MeshBasicMaterial>?];
    leaf?.material.color.set('#c9bfb2').lerp(new Color('#2c2620'), n);
    this.scene.background = this.eye.isWalking
      ? new Color('#dcebf5').lerp(new Color('#10131c'), n)
      : null;
    if (this.panes) this.panes.emissiveIntensity = 1.2 + (0.05 - 1.2) * n;
    const pulse: number = this.isStill ? 1 : 0.6 + Math.sin(t * 4) * 0.4;
    const isLit: boolean = this.isChecking || this.isBroken;
    const tone: string = this.isBroken ? TONES.stuck : TONES.wait;
    this.beacon.material.color
      .set(isLit ? tone : TONES.idle)
      .multiplyScalar(isLit ? 0.7 + pulse * 0.9 : 0.8);
    this.glow.color.set(tone);
    this.glow.intensity = isLit ? pulse * (this.isBroken ? 5 : 1.6) : 0;
  }

  /** Keys and footsteps: whatever can be seen is heard. */
  private hear(): void {
    const { sound, eye } = this;
    sound.listen(eye.camera, eye.isWalking);
    // In a replay a thousand steps a minute would only be noise.
    if (this.isStill || this.tempo !== 1) return;
    if (eye.isWalking && eye.hasStepped) sound.step();
    for (const person of this.crowd?.people ?? []) {
      const { root, hasStepped, hasSwept, hasSipped } = person;
      if (hasStepped) sound.step(root.position);
      if (hasSwept) sound.sweep(root.position);
      if (hasSipped) sound.sip(root.position);
      this.hearDesk(person);
    }
  }

  /** Bursts of keys, and a click of the mouse now and then. They stop at once when the hands do. */
  private hearDesk(person: Person): void {
    const { root, gesture, isWalking } = person;
    const clicks: number | undefined = isWalking ? undefined : CLICKS[gesture];
    const last = this.atDesk.get(person);
    if (clicks === undefined) {
      last?.stop?.();
      this.atDesk.delete(person);
      return;
    }
    const now: number = performance.now() / 1000;
    if (last && now < last.until) return;
    const isHurried: boolean = gesture === 'hurry';
    const heard =
      Math.random() < clicks
        ? this.sound.click(root.position)
        : this.sound.typing(root.position, isHurried);
    const pause: number = isHurried ? 0 : 0.2 + Math.random() * PAUSE_S;
    this.atDesk.set(person, { stop: heard?.stop, until: now + (heard?.lasts ?? 0) + pause });
  }

  setNumbers(numbers: Numbers | string): void {
    this.screens.get('board:wall')?.[0]?.wall(numbers);
  }

  setSound(isOn: boolean): void {
    this.sound.setOn(isOn);
  }

  /** What the mouse is on now: you walk and they walk, while the mouse stays where it is. */
  private look(): void {
    if (this.pointer) return;
    if (this.isLocked) this.hover(this.pickAt() ?? this.inReach());
    else if (this.mouse) this.hover(this.pickAt(this.mouse));
  }

  /** How far away someone is on foot, and how far from the middle of your view (1 is right there). */
  private wayTo({ position }: Actor): { far: number; ahead: number } {
    const { feet = position, yaw } = this.eye;
    const [x, z] = [position.x - feet.x, position.z - feet.z];
    const far: number = Math.hypot(x, z);

    return { far, ahead: far ? (-Math.sin(yaw) * x - Math.cos(yaw) * z) / far : 1 };
  }

  private isNear(key?: string): boolean {
    const actor: Actor | undefined = key ? this.director?.actors.get(key) : undefined;
    if (!actor || !this.eye.isWalking) return false;
    const { far, ahead } = this.wayTo(actor);

    return far < REACH_M && ahead > 0.5;
  }

  /** On foot, `aimed` when they are close, or else whoever stands most in front of you. */
  private inReach(aimed?: string): { kind: 'member'; key: string } | undefined {
    if (!this.eye.isWalking) return undefined;
    if (aimed && this.isNear(aimed)) return { kind: 'member', key: aimed };
    let best: { key: string; off: number } | undefined;
    for (const [key, actor] of this.director?.actors ?? []) {
      const { far, ahead } = this.wayTo(actor);
      // Who you look at counts for more than who is nearer.
      const off: number = far / 2 + (1 - ahead) * 25;
      if (far < REACH_M && ahead > 0.8 && off < (best?.off ?? Infinity)) best = { key, off };
    }

    return best && { kind: 'member', key: best.key };
  }

  private mark(t: number): void {
    const [open, hover] = this.rings;
    const put = (ring?: Mesh, pick?: Pick): void => {
      if (!ring) return;
      const point: Vector3 | undefined = pick && this.pointOf(pick);
      ring.visible = !!point;
      if (point) ring.position.set(point.x, point.y + 0.035, point.z);
      ring.scale.setScalar(this.isStill ? 1 : 1 + Math.sin(t * 3) * 0.04);
    };
    put(open, this.selected);
    put(hover, this.hovered);
  }

  private pointOf(pick: Pick): Vector3 | undefined {
    if (pick.kind === 'chair') {
      const [{ x, z } = { x: 0, z: 0 }] = placesOf('chief');

      return new Vector3(x, 0, z + 0.2);
    }
    if (pick.kind === 'member' || pick.kind === 'computer')
      return this.director?.actors.get(pick.key)?.position;

    return pick.kind === 'ticket' ? this.director?.find(pick.id) : undefined;
  }

  private placeLabels(): void {
    const { clientWidth: width, clientHeight: height } = this.canvas;
    const { camera } = this.eye;
    const spots: { el: HTMLElement; x: number; y: number; far: number }[] = [];
    for (const [key, el] of this.labels) {
      const isTicket: boolean = key.startsWith('ticket:');
      const point: Vector3 | undefined = isTicket
        ? this.director?.items.get(key.slice(7))?.at
        : this.director?.actors.get(key)?.position;
      const actor: Actor | undefined = isTicket ? undefined : this.director?.actors.get(key);
      const isSeated: boolean = !!actor?.isThere && !actor.errand && actor.home.y > 0;
      const y: number = isTicket ? (point?.y ?? 0) + 0.5 : isSeated ? HEAD_Y - 0.17 : HEAD_Y + 0.1;
      const at: Vector3 | undefined = point && new Vector3(point.x, y, point.z);
      const far: number = at ? at.distanceTo(camera.position) : 0;
      const { x: px, y: py, z: pz } = at ? at.project(camera) : { x: 9, y: 9, z: 9 };
      const isOut: boolean = pz > 1 || Math.abs(px) > 1.05 || Math.abs(py) > 1.1;
      // On foot, only who is near: the rest would be a cloud of words.
      el.hidden = isOut || (this.eye.isWalking && far > 9);
      if (!el.hidden)
        spots.push({ el, x: ((px + 1) / 2) * width, y: ((1 - py) / 2) * height, far });
    }
    // The nearest keeps its place; one behind it moves up.
    spots.sort((a, b) => a.far - b.far);
    const put: { x: number; y: number; w: number; h: number }[] = [];
    for (const { el, x, y: wanted, far } of spots) {
      const { offsetWidth: w, offsetHeight: h } = el;
      let y: number = wanted;
      for (const other of put)
        if (
          Math.abs(other.x - x) < (other.w + w) / 2 + 2 &&
          Math.abs(other.y - y) < (other.h + h) / 2 + 2
        )
          y = other.y - (other.h + h) / 2 - 2;
      if (!el.dataset.quiet) put.push({ x, y, w, h });
      el.dataset.near = String(far < (this.eye.isWalking ? 5 : 19));
      el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px) translate(-50%, -100%)`;
      el.style.zIndex = String(1000 - Math.round(far * 10));
    }
  }

  /**
   * The log of whoever sits at each desk, and nothing where nobody does. A log can come before its
   * worker is seated, as after a replay, so both redraw. A screen skips what it already shows.
   */
  private drawDesks(): void {
    const actors = this.director?.actors;
    if (!actors) return;
    const seated = new Map(
      [...actors].map(([key, { member }]) => [`${member.spot.kind}:${member.spot.index}`, key]),
    );
    for (const room of ROOMS)
      this.screens.get(`screen:${room}`)?.forEach((screen, index) => {
        const log = this.logs.get(seated.get(`seat:${room}:${index}`) ?? '');
        if (log) screen.log(...log);
        else screen.blank();
      });
  }

  private listen(): void {
    const { canvas, eye } = this;
    const on = { signal: this.cleanup.signal };
    canvas.addEventListener(
      'pointerdown',
      (e) => {
        this.pointer = { x: e.clientX, y: e.clientY, far: 0 };
        // NOTE: a locked mouse can't be captured: that throws.
        if (eye.isWalking && !this.isLocked) canvas.setPointerCapture(e.pointerId);
      },
      on,
    );
    canvas.addEventListener(
      'pointermove',
      (e) => {
        if (this.pointer) this.pointer.far += Math.abs(e.movementX) + Math.abs(e.movementY);
        if (eye.isWalking && (this.pointer || this.isLocked || this.isLooking)) {
          // A finger drags the room along; a mouse turns the head.
          const way: number = e.pointerType === 'touch' ? -1.6 : 1;
          eye.turn(e.movementX * way, e.movementY * way);
        }
        this.mouse = e.pointerType === 'touch' ? undefined : e;
      },
      on,
    );
    canvas.addEventListener(
      'pointerup',
      (e) => {
        const isClick: boolean = !!this.pointer && this.pointer.far < CLICK_PX;
        this.pointer = undefined;
        if (!isClick || e.button) return;
        const pick: Pick | undefined = this.isLocked
          ? (this.pickAt() ?? this.inReach())
          : this.pickAt(e);
        const room: Corner | undefined = pick || eye.isWalking ? undefined : this.boardAt();
        if (!pick && eye.isWalking) {
          if (this.isCovered) this.events.onPick();
          // NOTE: a finger has no keys to walk with.
          else if (e.pointerType === 'touch' && !eye.isSeated) this.stepTo(e);
          if (e.pointerType === 'mouse' && !this.isLocked) this.lock();
        } else if (room) this.lookAtRoom(room);
        else this.events.onPick(pick);
      },
      on,
    );
    canvas.addEventListener('pointercancel', () => (this.pointer = undefined), on);
    canvas.addEventListener(
      'pointerleave',
      () => {
        this.mouse = undefined;
        this.hover();
      },
      on,
    );
    document.addEventListener(
      'pointerlockchange',
      () => {
        // NOTE: a lock can come after a panel opened. Without one open, Esc or another window took it.
        if (this.isLocked && !this.isLooking) document.exitPointerLock();
        if (!this.isLocked) this.isLooking = false;
        this.events.onLock(this.isLocked);
      },
      on,
    );
    window.addEventListener(
      'keydown',
      (e) => {
        if (
          isTyping() ||
          e.metaKey ||
          e.ctrlKey ||
          e.altKey ||
          hasOpenDialog() ||
          // An arrow scrolls what is open, and under the open plan nobody walks.
          (this.isCovered && e.code.startsWith('Arrow')) ||
          canvas.closest('[inert]')
        )
          return;
        const wasSeated: boolean = eye.isSeated;
        if (!eye.press(e.code, true)) return;
        e.preventDefault();
        if (wasSeated && !eye.isSeated) this.events.onStand();
        // Whoever walks on wants to look round again.
        if (!e.repeat && !this.isCovered) this.lock();
      },
      on,
    );
    window.addEventListener('keyup', (e) => eye.press(e.code, false), on);
    window.addEventListener('blur', () => eye.release(), on);
    for (const touch of ['pointerdown', 'keydown'])
      window.addEventListener(touch, () => this.sound.wake(), on);
    document.addEventListener(
      'visibilitychange',
      () => (document.hidden ? this.sound.rest() : this.sound.setOn(getPref('sound') !== 'off')),
      on,
    );
  }

  /** Gives the mouse to the view. */
  private lock(isAgain = false): void {
    if (this.isLocked || this.eye.isSeated || !matchMedia('(pointer: fine)').matches) return;
    this.isLooking = true;
    // NOTE: a browser refuses for a second after Esc, and some always do.
    Promise.resolve(this.canvas.requestPointerLock()).catch(() => {
      if (!isAgain) setTimeout(() => this.isLooking && this.lock(true), RELOCK_MS);
    });
  }

  /** A mouse that isn't locked stops at the edge of the page: there the view turns on. */
  private lookOn(dt: number): void {
    if (!this.isLooking || this.isLocked || !this.mouse || this.pointer) return;
    const { left, width } = this.canvas.getBoundingClientRect();
    const x: number = (this.mouse.clientX - left) / width;
    const beyond: number = Math.min(0, x - EDGE) + Math.max(0, x - 1 + EDGE);
    if (beyond) this.eye.turn((beyond / EDGE) * EDGE_PX_S * dt, 0);
  }

  /** A finger on the floor walks there. */
  private stepTo(e: PointerEvent): void {
    this.aim(e);
    const { origin, direction } = this.raycaster.ray;
    if (direction.y > -0.02) return;
    const far: number = origin.y / -direction.y;
    this.eye.walkTo({ x: origin.x + direction.x * far, z: origin.z + direction.z * far });
  }

  private get isLocked(): boolean {
    return document.pointerLockElement === this.canvas;
  }

  /** At the mouse, or without one at the middle of the view. */
  private aim(e?: PointerEvent): void {
    const { left, top, width, height } = this.canvas.getBoundingClientRect();
    const x: number = e ? ((e.clientX - left) / width) * 2 - 1 : 0;
    const y: number = e ? 1 - ((e.clientY - top) / height) * 2 : 0;
    this.raycaster.setFromCamera(new Vector2(x, y), this.eye.camera);
  }

  private pickAt(e?: PointerEvent): Pick | undefined {
    this.aim(e);
    const { ray } = this.raycaster;
    const near: Vector3 = new Vector3();
    let best: { pick: Pick; far: number } | undefined;
    const offer = (pick: Pick, low: Vector3, high: Vector3, width: number): void => {
      const isHit: boolean = ray.distanceSqToSegment(low, high, near) < width * width;
      const far: number = near.distanceTo(ray.origin);
      if (isHit && far < (best?.far ?? Infinity)) best = { pick, far };
    };
    for (const [key, { position: p, member }] of this.director?.actors ?? []) {
      offer({ kind: 'member', key }, new Vector3(p.x, 0.25, p.z), new Vector3(p.x, 1.3, p.z), 0.26);
      const { kind, index } = member.spot;
      const screen: Mesh | undefined =
        member.ticket && kind.startsWith('seat:')
          ? this.screens.get(kind.replace('seat', 'screen'))?.[index]?.mesh
          : undefined;
      // From behind too: it is the computer that is clicked, not only its picture.
      if (screen)
        offer(
          { kind: 'computer', key },
          screen.localToWorld(new Vector3(-0.14, 0, 0)),
          screen.localToWorld(new Vector3(0.14, 0, 0)),
          0.23,
        );
    }
    for (const [id, { at, kind }] of this.director?.items ?? []) {
      const size: number = kind === 'crate' ? 0.22 : 0.15;
      const middle: number = kind === 'crate' ? at.y + 0.17 : at.y;
      offer(
        { kind: 'ticket', id },
        at.clone().setY(middle - 0.01),
        at.clone().setY(middle + 0.01),
        size,
      );
    }

    const [chair] = placesOf('chief');
    if (chair && !this.eye.isSeated) {
      const [x, z] = [chair.x, chair.z + 0.25];
      offer({ kind: 'chair' }, new Vector3(x, 0.35, z), new Vector3(x, 1.05, z), 0.3);
    }
    const paper = this.desk.hit(this.raycaster);
    if (paper && paper.far < (best?.far ?? Infinity))
      best = { pick: { kind: 'ticket', id: paper.ticketId }, far: paper.far };

    const board: Mesh | undefined = this.screens.get('board:library')?.[0]?.mesh;
    const sides: Mesh[] = board ? [board, ...(board.children as Mesh[])] : [];
    const [hit] = this.raycaster.intersectObjects(
      sides.filter((side) => side !== this.shade),
      false,
    );
    if (!hit?.uv || hit.distance > (best?.far ?? Infinity)) return best?.pick;
    const { w = 1, h = 1 } = placesOf('board:library')[0]!;
    const index: number | undefined = sheetAt(hit.uv.x * w, (1 - hit.uv.y) * h, w, h);
    const sheet: Sheet | undefined = index === undefined ? undefined : this.sheets[index];

    return sheet ? { kind: 'artifact', id: sheet.id } : { kind: 'library' };
  }

  /** The department whose board was just aimed at. */
  private boardAt(): Corner | undefined {
    const boards: Mesh[] = [...this.screens.values()].flat().map(({ mesh }) => mesh);
    const [hit] = this.raycaster.intersectObjects(boards, false);

    return hit?.object.userData.room as Corner | undefined;
  }

  private hover(pick?: Pick): void {
    if (JSON.stringify(pick) === JSON.stringify(this.hovered)) return;
    this.hovered = pick;
    this.canvas.style.cursor = pick ? 'pointer' : '';
    this.events.onHover(pick);
  }
}
