export const DAY_MS: number = 86_400_000;

/** How long ago a time was. Takes epoch ms or an ISO date-time. */
export function ago(when?: number | string) {
  const ms = typeof when === 'string' ? Date.parse(when) : when;
  if (!ms) return '';
  const s = (Date.now() - ms) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 604800) return `${Math.floor(s / 86400)}d ago`;
  return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

const USD = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

/** US dollars to the cent. A cost that would read as nothing says it is under one. */
export function money(usd?: number): string {
  if (usd === undefined) return '–';
  return usd > 0 && usd < 0.01 ? '<$0.01' : USD.format(usd);
}

const COMPACT = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });

/** A number of tokens, short: `412K tokens`. */
export const tokens = (count: number): string => `${COMPACT.format(count)} tokens`;

/** A time in full, as this browser writes it. */
export const dateTime = (iso: string): string => new Date(iso).toLocaleString();

/** A time of day, to the minute. */
export const clock = (iso: string): string =>
  new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

/** A time of day to the second on a 24-hour clock, so the times of a log line up. */
export const stamp = (iso: string): string =>
  new Date(iso).toLocaleTimeString('en-GB', { hourCycle: 'h23' });

/** A day as this browser writes it: `22 Mar 2027`. */
export const day = (when: number | string): string =>
  new Date(when).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

/** How long something took: `42s`, `14m`, `1h 10m`, `3d 3h`. */
export function duration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return m % 60 ? `${h}h ${m % 60}m` : `${h}h`;
  return h % 24 ? `${Math.floor(h / 24)}d ${h % 24}h` : `${h / 24}d`;
}

/** The text with its first letter as a capital. */
export const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export const cx = (...parts: (string | false | null | undefined)[]) =>
  parts.filter(Boolean).join(' ');

const AVATAR_COLORS = ['#5b8def', '#3fb58f', '#d08748', '#a07be0', '#c9a227', '#d9619a', '#2aa198'];
/** The circle and the letters on it. */
const INITIALS_COLORS = [
  { background: '#faefc6', color: '#7a5d10' },
  { background: '#e3ecfb', color: '#2c4f8a' },
  { background: '#e1f0e3', color: '#2b6132' },
  { background: '#eee6f8', color: '#5f3f8f' },
];
function pickBy<T>(name: string, from: T[]): T {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return from[h % from.length]!;
}
/** A stable colour per name. */
export const nameColor = (name: string) => pickBy(name, AVATAR_COLORS);
export const initialsColors = (name: string) => pickBy(name, INITIALS_COLORS);

/** A day of this year or the last, without its year: `Dec 17`. */
export const shortDay = (when: string): string =>
  new Date(when).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
