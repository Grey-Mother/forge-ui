import type { Database } from './types';

export type SeedName = 'snapshot' | 'demo';

// A local snapshot of a real board (gitignored) is used by the dev server when it exists.
// The mode check is first so a production build never bundles it, and tests always get the demo.
const snapshots =
  import.meta.env.MODE === 'development'
    ? import.meta.glob<{ default: Partial<Database> }>('../seed/board.local.json')
    : {};

const EMPTY: Database = {
  tickets: [],
  designs: [],
  planComments: [],
  agents: [],
  loopAgents: [],
  parts: [],
  people: [],
};

const TIME_FIELDS = ['createdAt', 'updatedAt', 'at', 'planAt', 'deployedAt'] as const;

/** Slide every timestamp so the newest change in the demo happened a few minutes ago. */
function freshen(db: Database): Database {
  const rows = Object.values(db).flat() as Partial<Record<(typeof TIME_FIELDS)[number], number>>[];
  const newest = Math.max(0, ...rows.flatMap((r) => TIME_FIELDS.map((f) => r[f] ?? 0)));
  const shift = Date.now() - 5 * 60_000 - newest;
  for (const row of rows) for (const f of TIME_FIELDS) if (row[f]) row[f] = row[f] + shift;
  return db;
}

export async function loadSeed(): Promise<{ name: SeedName; db: Database }> {
  const loadSnapshot = Object.values(snapshots)[0];
  if (loadSnapshot)
    return { name: 'snapshot', db: { ...EMPTY, ...(await loadSnapshot()).default } };
  const demo = (await import('../seed/demo.json')).default as unknown as Partial<Database>;
  return { name: 'demo', db: freshen({ ...EMPTY, ...structuredClone(demo) }) };
}
