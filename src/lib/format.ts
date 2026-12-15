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

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export const cx = (...parts: (string | false | null | undefined)[]) =>
  parts.filter(Boolean).join(' ');

const AVATAR_COLORS = ['#5b8def', '#3fb58f', '#d08748', '#a07be0', '#c9a227', '#d9619a', '#2aa198'];
/** A stable colour per name. */
export function nameColor(name: string) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length]!;
}

/** One view-transition name per ticket, shared by its board card and its pipeline row. */
export const ticketTransition = (id: string): string =>
  `ticket-${id.replace(/[^a-zA-Z0-9-]/g, '')}`;
