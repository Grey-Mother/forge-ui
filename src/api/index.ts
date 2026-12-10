// All data access goes through this module. Today it is an in-memory store persisted to
// localStorage; moving to the Forge API (config.apiBaseUrl) means rewriting these functions only.
import { nextTicketNumber } from '../lib/board';
import { withPipeline } from '../lib/pipeline';
import { loadSeed, type SeedName } from './seed';
import type { CollectionName, Collections, Database, StoredTicket } from './types';

export type Doc<K extends CollectionName> = Database[K][number];

const STORAGE_KEY = 'forge-ui:db:v1';

let seedName: SeedName | undefined;
let loading: Promise<Database> | undefined;

async function seed(): Promise<Database> {
  const { name, db } = await loadSeed();
  seedName = name;
  return db;
}

function load(): Promise<Database> {
  loading ??= (async () => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) return JSON.parse(saved) as Database;
    } catch {
      // Unreadable or blocked storage: start from the seed.
    }
    return seed();
  })();
  return loading;
}

function persist(db: Database) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
  } catch {
    // ponytail: a full or blocked localStorage keeps the change in memory only; the API replaces this.
  }
}

const rows = <K extends CollectionName>(db: Database, name: K) => db[name] as Doc<K>[];

export async function list<K extends CollectionName>(name: K): Promise<Collections[K][]> {
  const db = await load();
  const out = name === 'tickets' ? db.tickets.map(withPipeline) : db[name];
  return structuredClone(out) as Collections[K][];
}

/** Create the document, or replace the one with the same id. */
export async function save<K extends CollectionName>(name: K, doc: Doc<K>): Promise<void> {
  const db = await load();
  const all = rows(db, name);
  const i = all.findIndex((d) => d.id === doc.id);
  if (i >= 0) all[i] = doc;
  else {
    // ponytail: the next number comes from the stored tickets; the API will use a sequence.
    if (name === 'tickets') (doc as StoredTicket).num ??= nextTicketNumber(db.tickets);
    all.push(doc);
  }
  persist(db);
}

export async function update<K extends CollectionName>(
  name: K,
  id: string,
  patch: Partial<Doc<K>>,
): Promise<void> {
  const db = await load();
  const doc = rows(db, name).find((d) => d.id === id);
  if (!doc) throw new Error(`${name}/${id} not found`);
  Object.assign(doc, patch);
  persist(db);
}

export async function remove<K extends CollectionName>(name: K, id: string): Promise<void> {
  const db = await load();
  db[name] = rows(db, name).filter((d) => d.id !== id) as Database[K];
  // A ticket's plan comments go with it.
  if (name === 'tickets') db.planComments = db.planComments.filter((c) => c.ticket !== id);
  persist(db);
}

/** Throw away local changes and start again from the seed. */
export async function resetData(): Promise<void> {
  loading = seed();
  persist(await loading);
}

export async function exportData(): Promise<Database> {
  return structuredClone(await load());
}

/** Which seed a reset restores: a local board snapshot, or the demo data. */
export async function seedInfo(): Promise<SeedName> {
  if (!seedName) seedName = (await loadSeed()).name;
  return seedName;
}
