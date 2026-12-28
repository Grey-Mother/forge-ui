import { expect, it } from 'vitest';
import { halfAt, streamOf } from './stream';

const WIDTH = 1000;
const at = (counts: number[], stuck: number[], x: number) =>
  halfAt(streamOf(counts, stuck, true), WIDTH, x);

it('is wider at a column with more tickets', () => {
  expect(at([1, 1, 9, 1, 1], [0, 0, 0, 0], 500)).toBeGreaterThan(
    at([1, 1, 1, 1, 1], [0, 0, 0, 0], 500),
  );
});

it('is squeezed at a gate where tickets wait, and never closes', () => {
  const open = at([1, 4, 4, 1, 1], [0, 0, 0, 0], 400);
  const squeezed = at([1, 4, 4, 1, 1], [0, 3, 0, 0], 400);
  expect(squeezed).toBeLessThan(open / 2);
  expect(at([1, 90, 4, 1, 1], [0, 90, 0, 0], 400)).toBeGreaterThan(0);
});
