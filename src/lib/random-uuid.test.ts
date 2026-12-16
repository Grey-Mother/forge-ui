import { expect, it, vi } from 'vitest';

it('gives a browser without crypto.randomUUID (plain HTTP) one that works', async () => {
  vi.stubGlobal('crypto', {
    getRandomValues: crypto.getRandomValues.bind(crypto),
    randomUUID: undefined,
  });
  await import('./random-uuid');
  const ids = [crypto.randomUUID(), crypto.randomUUID()];
  vi.unstubAllGlobals();

  for (const id of ids)
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
  expect(ids[0]).not.toBe(ids[1]);
});
