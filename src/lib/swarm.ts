import { isStill } from './media';

/** The width the agent is drawn at here; on the card it is as much bigger as the whole UI. */
const AGENT_PX: number = 14;

/** Draws one moment, in ms since the poke. */
type Draw = (t: number) => void;

/**
 * Poke a working agent and it calls an armed crew: they charge out of the card on the right and come
 * back in on the left. False when nothing may move.
 */
export function swarm(b: HTMLElement): boolean {
  const card = b.closest<HTMLElement>('[data-card]'),
    sky = card?.querySelector<HTMLElement>('[data-swarm]'),
    live = b.firstElementChild,
    word = b.nextElementSibling;
  if (
    !card ||
    !sky ||
    !(live instanceof HTMLElement) ||
    !(word instanceof HTMLElement) ||
    typeof b.animate !== 'function' ||
    isStill()
  )
    return false;
  if (sky.firstChild) return true;
  const R = card.getBoundingClientRect(),
    c = b.getBoundingClientRect(),
    k = c.width / AGENT_PX || 1,
    x = (c.left - R.left) / k + 7,
    y = (c.top - R.top) / k + 7,
    w = R.width / k,
    T = 5600;
  sky.style.zoom = String(b.offsetWidth / AGENT_PX || 1);
  /* in ms: they line up and stand still until GO, take OUT to leave on the right, come back in at IN for BACK, and go home at HOME */
  const GO = 1000,
    OUT = 1700,
    IN = 2850,
    BACK = 1500,
    HOME = 4650;
  const at = (t: number, a: number, d: number): number => Math.max(0, Math.min(1, (t - a) / d)),
    soft = (u: number): number => u * u * (3 - 2 * u),
    pop = (u: number): number => 1 + 2.7 * Math.pow(u - 1, 3) + 1.7 * Math.pow(u - 1, 2);
  /* where each one lines up in front of him, its size, and how late it starts to run; the first is the agent himself.
       One tight file, front runner first, with barely a gap between bodies; all of it stays under the line at the bottom of the ticket */
  const breath = () => new DOMMatrix(getComputedStyle(live).transform).a || 1;
  const crew: [number, number, number, number][] = [
    [0, 0, 14, 50],
    [25, 0, 12, 40],
    [43, 0, 12, 30],
    [61, 0, 12, 20],
    [79, 0, 12, 10],
    [97, 0, 12, 0],
  ];
  /* how far someone has run from his place in the line at time t */
  const dash = (t: number, lag: number): number =>
    t < GO + lag + OUT
      ? (w - x + 60) * Math.pow(at(t, GO + lag, OUT), 1.35)
      : -(x + 160) * Math.pow(1 - at(t, IN + lag, BACK), 1.6);
  /* smoke hangs where they passed and thins out: flat puffs kicked up at their feet, thickest behind the last one.
       It sits behind the crew, in its own layer that ends under the line */
  const haze = document.createElement('span'),
    roof = y - 18;
  Object.assign(haze.style, {
    position: 'absolute',
    left: '0',
    right: '0',
    top: roof + 'px',
    bottom: '0',
    overflow: 'hidden',
    zIndex: '0',
  });
  sky.appendChild(haze);
  const smoke: Draw[] = [],
    men: Draw[] = [];
  for (let n = 0, t = 600; t < IN + BACK - 150; n++, t += 30) {
    const i = [0, 1, 4][n % 3] ?? 0,
      [ox, , , lag] = crew[i] ?? [0, 0, 0, 0],
      dust = !i;
    if (t < GO + lag + 60) continue;
    const wob = Math.sin(n * 12.9),
      px = x + ox + dash(t, lag) + (dust ? -6 : -3),
      size = (dust ? 19 : 15) + wob * 2.5;
    if (px < -12 || px > w + 12) continue;
    const puff = document.createElement('span');
    Object.assign(puff.style, {
      position: 'absolute',
      left: px - size / 2 + 'px',
      top: y - roof + 7 + wob * 0.5 - size * 0.28 + 'px',
      width: size + 'px',
      height: size * 0.56 + 'px',
      borderRadius: '50%',
      background: 'radial-gradient(closest-side,var(--color-muted),transparent)',
      opacity: '0',
    });
    haze.appendChild(puff);
    const up = dust ? 3 : 2,
      drift = 9 + wob * 4;
    puff.style.display = 'none';
    const born = t,
      life = 1150 + wob * 100,
      thick = dust ? 0.5 : 0.6;
    smoke.push((now) => {
      const r = (now - born) / life,
        on = r > 0 && r < 1;
      puff.style.display = on ? 'block' : 'none';
      if (!on) return;
      const u = 1 - (1 - r) * (1 - r),
        a = Math.min(1, u / 0.18),
        z = Math.max(0, (u - 0.18) / 0.82);
      puff.style.opacity = (thick * a * (1 - z)).toFixed(3);
      puff.style.transform =
        'translate(' +
        (-drift * (0.25 * a + 0.75 * z)).toFixed(2) +
        'px,' +
        (-up * (0.3 * a + 0.7 * z)).toFixed(2) +
        'px) scale(' +
        (0.35 + 0.5 * a + 0.95 * z).toFixed(3) +
        ')';
    });
  }
  /* what they carry, drawn around a body of radius 5 in the middle of a 24 box, facing right: tall, fat silhouettes in one ink,
       with a cut or two in the ticket's own colour */
  const ink = 'var(--color-ink)',
    glow = 'var(--tk-card)';
  const line = (d: string, c: string, sw: number): string =>
    '<path d="' +
    d +
    '" fill="none" stroke="' +
    c +
    '" stroke-width="' +
    sw +
    '" stroke-linecap="round" stroke-linejoin="round"></path>';
  const solid = (d: string): string =>
      '<path d="' +
      d +
      '" fill="' +
      ink +
      '" stroke="' +
      ink +
      '" stroke-width=".7" stroke-linejoin="round"></path>',
    cut = (d: string, sw: number = 1): string => line(d, glow, sw),
    pole = (d: string): string => line(d, ink, 1.6);
  const flame = (c: string): string =>
    '<path d="M20.300 2.700C21.500 4.600 22.900 5.500 22.900 7.300A2.800 2.800 0 0 1 17.300 7.300C17.300 5.700 19.500 4.900 20.300 2.700Z" fill="' +
    c +
    '"></path>';
  const banner =
    '<g transform="translate(0 1.500)">' +
    pole('M20 20.500 20 -.6M15 .9 25 .9') +
    '<g data-flag="" style="transform-box:fill-box;transform-origin:50% 0">' +
    solid(
      'M15.600 1H24.400L24 5 25 8.200 24.600 13.200 22.400 11.200 20 13.600 17.800 11.300 15.300 13.400 15.800 8Z',
    ) +
    flame('var(--color-claude)') +
    '</g></g>';
  const torch =
    pole('M18.600 18.500 18.600 7') +
    solid('M16.300 5.200H20.900L19.900 8H17.300Z') +
    '<g data-fire="" style="transform-box:fill-box;transform-origin:50% 100%"><path d="M18.600 -1.200C20 1 21.400 2 21.400 3.500A2.800 2.300 0 0 1 15.800 3.500C15.800 2.200 17.600 1.200 18.600 -1.200Z" fill="var(--color-human)" stroke="' +
    ink +
    '" stroke-width=".9" stroke-linejoin="round"></path></g>';
  const spear =
    pole('M18.600 20 18.600 6') +
    solid(
      'M18.600 -1.400C21.600 1.600 21.600 4 18.600 7.200 15.600 4 15.600 1.600 18.600 -1.400Z',
    ) +
    cut('M18.600 1.600V4.600');
  const hammer =
    pole('M18.600 19.500 18.600 5') +
    solid('M14.400 0 23.200 .8 22.800 6.600 14 5.800Z') +
    cut('M16.400 1.700 16.100 4.500M21.200 2.100 20.900 4.900');
  const axe =
    pole('M18.600 20 18.600 -.6') +
    solid(
      'M18.900 1.200C21.200 1.400 22.800 .4 24 -1 25.200 2.600 24.800 6.400 23 9 21.800 7.400 20.600 6.800 18.900 6.900Z',
    ) +
    solid('M18.400 2.400 14.800 4 18.400 5.700Z') +
    cut('M22 2.900C22.500 4 22.400 5.200 21.900 6.200');
  const shield =
    solid(
      'M20.300 9.500C20.300 5.600 21.400 2.400 23.800 -.2 25.200 3.200 24.600 6.800 22.800 10Z',
    ) +
    '<path d="M19.400 6.200 24.200 8.200C24.400 13.200 23 17.200 19.400 19.600 15.800 17.200 14.400 13.200 14.600 8.200Z" fill="' +
    ink +
    '" stroke="' +
    glow +
    '" stroke-width=".9" stroke-linejoin="round"></path>' +
    cut('M17 10.600 19.400 12.800 21.800 10.600M17.400 14 19.400 15.900 21.400 14', 1.2);
  const gear = [banner, axe, torch, hammer, spear, shield];
  crew.forEach(([ox, oy, size, lag], i) => {
    const dot = document.createElement('span');
    dot.className = 'tk-blob';
    Object.assign(dot.style, {
      position: 'absolute',
      left: x - size / 2 + 'px',
      top: y - size / 2 + 'px',
      width: size + 'px',
      height: size + 'px',
      animation: 'orbit-morph 2.8s ease-in-out infinite',
      zIndex: String(crew.length - i),
    });
    sky.appendChild(dot);
    /* his double takes over mid-breath, in the very shape he has right now */
    if (!i) {
      const was = live.getAnimations();
      dot.getAnimations().forEach((a, n) => {
        a.currentTime = was[n]?.currentTime ?? a.currentTime;
      });
    }
    const box = size * 2.4;
    dot.innerHTML =
      '<svg viewBox="0 0 24 24" width="' +
      box +
      '" height="' +
      box +
      '" style="position:absolute;left:' +
      (size - box) / 2 +
      'px;top:' +
      (size - box) / 2 +
      'px;overflow:visible"><g data-arm="" style="transform-origin:12px 12px">' +
      gear[i] +
      '</g></svg>';
    const fire = dot.querySelector<SVGElement>('[data-fire]'),
      cloth = dot.querySelector<SVGElement>('[data-flag]');
    /* the agent draws his own once the crew is called; everyone sways theirs a little while running */
    const held = dot.querySelector<SVGElement>('[data-arm]'),
      wave = (t: number): void => {
        const g = i ? 1 : Math.max(0, pop(at(t, 250, 400))) * (1 - soft(at(t, HOME, 320))),
          sway = soft(at(t, GO - 100, 300)) * (1 - soft(at(t, IN + BACK - 200, 300)));
        if (held)
          held.style.transform =
            'rotate(' +
            (Math.sin(t / 95 + i * 0.8) * 5 * sway).toFixed(2) +
            'deg) scale(' +
            g.toFixed(3) +
            ')';
        if (cloth)
          cloth.style.transform =
            'skewX(' + (Math.sin(t / 150) * (3 + 6 * sway) + 5 * sway).toFixed(2) + 'deg)';
        if (fire) {
          const f = Math.sin(t / 110 + i);
          fire.style.transform =
            'scale(' +
            (0.96 - f * 0.08).toFixed(3) +
            ',' +
            (1 + f * 0.1).toFixed(3) +
            ') skewX(' +
            (Math.sin(t / 150 + i) * 7).toFixed(2) +
            'deg)';
        }
      };
    men.push((t) => {
      const come = i ? Math.max(0, pop(at(t, 230 + i * 70, 320))) : 1,
        run = at(t, GO + lag, OUT),
        back = at(t, IN + lag, BACK),
        home = i ? soft(at(t, HOME, 400)) : 0;
      /* each one pops up in his own place in the line, one after the other, once the words are gone */
      const fx = ox * (1 - home),
        fy = oy * (1 - home),
        step =
          Math.pow(Math.sin((run < 1 ? run * 7 : back * 6) * Math.PI + i * 0.9), 2) *
          2.5 *
          Math.min(1, (run < 1 ? run : 1 - back) * 6);
      const dx = fx + dash(t, lag),
        hop = i ? 0 : Math.sin(at(t, 0, 260) * Math.PI) * 7;
      const s = i
        ? Math.max(0, come * (1 - home))
        : 1 +
          (breath() - 1) * (1 - soft(at(t, 0, 260)) + soft(at(t, HOME + 500, 450))) +
          Math.sin(at(t, HOME + 250, 450) * Math.PI) * 0.12;
      /* he takes his breathing back at the end, so the real agent returns at exactly this size */
      wave(t);
      dot.style.transform =
        'translate(' +
        dx.toFixed(2) +
        'px,' +
        (fy - step - hop).toFixed(2) +
        'px) scale(' +
        s.toFixed(3) +
        ')';
    });
  });
  /* one clock draws everything in the same frame: separate animations (one per puff, body and weapon) start and end a frame apart, which flickers */
  let from = 0;
  const draw: Draw = (t) => {
    men.forEach((f) => f(t));
    smoke.forEach((f) => f(t));
    word.style.opacity = (1 - at(t, 0, 200) + at(t, T - 560, 560)).toFixed(3);
  };
  const tick = (now: number): void => {
    if (!from) from = now;
    const t = now - from;
    if (t >= T || !sky.isConnected) {
      sky.textContent = '';
      live.style.opacity = '';
      word.style.opacity = '';
      return;
    }
    draw(t);
    requestAnimationFrame(tick);
  };
  live.style.opacity = '0';
  draw(0);
  requestAnimationFrame(tick);
  return true;
}
