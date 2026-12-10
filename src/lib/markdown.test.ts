import { expect, it } from 'vitest';
import { planQuotes } from './markdown';

it('quotes every commentable line of a plan', () => {
  const plan = [
    '## Goal',
    'One line',
    'that wraps.',
    '',
    '1. First **step**',
    '   continued here',
    '- [ ] A check',
    '',
    '```ts',
    'const a = 1;',
    '```',
  ].join('\n');
  expect(planQuotes(plan)).toEqual([
    'Goal',
    'One line that wraps.',
    'First **step** continued here',
    '[ ] A check',
    'const a = 1;',
  ]);
});

it('cuts a quote to 160 characters', () => {
  expect(planQuotes('x'.repeat(200))[0]).toHaveLength(160);
});
