import { expect, it } from 'vitest';
import {
  dayOf,
  guessType,
  isLink,
  linkIn,
  openable,
  suggestName,
  tableIn,
  toCreateArtifact,
} from './artifacts';

it('opens only http(s) links', () => {
  expect(openable('s3://bucket/key.csv')).toBe(false);
  expect(openable('https://example.com')).toBe(true);
});

it('checks a new artifact against the contract before it is sent', () => {
  const form = { type: 'plan', name: ' API plan ', content: ' # Plan\n\nAdd a limit. ' };
  expect(toCreateArtifact(form)).toEqual({
    type: 'plan',
    name: 'API plan',
    content: '# Plan\n\nAdd a limit.',
  });
  expect(toCreateArtifact({ ...form, type: 'video' })).toEqual({
    problems: { type: 'Pick a type.' },
  });
  // Forge takes images, but nobody writes one by hand.
  expect(toCreateArtifact({ ...form, type: 'image' })).toEqual({
    problems: { type: 'Pick a type.' },
  });
  expect(toCreateArtifact({ ...form, name: ' ' })).toEqual({
    problems: { name: 'Give it a name.' },
  });
  expect(toCreateArtifact({ type: 'design', name: '', content: '' })).toEqual({
    problems: { name: 'Give it a name.', content: 'Write or paste its content.' },
  });
  expect(toCreateArtifact({ ...form, name: 'x'.repeat(301) })).toMatchObject({
    problems: { name: expect.stringMatching(/300/) },
  });
  expect(toCreateArtifact({ ...form, content: 'x'.repeat(1_048_577) })).toMatchObject({
    problems: { content: expect.stringMatching(/1 MB/) },
  });
  // A link's content is its link.
  const link = { type: 'link', name: 'Docs' };
  expect(toCreateArtifact({ ...link, content: '' })).toMatchObject({
    problems: { content: 'Paste its link.' },
  });
  expect(toCreateArtifact({ ...link, content: 'ftp://example.com/x' })).toMatchObject({
    problems: { content: expect.stringMatching(/https:\/\//) },
  });
  expect(
    toCreateArtifact({
      ...link,
      content: 'https://b.s3.amazonaws.com/k?X-Amz-Signature=abc&X-Amz-Expires=900',
    }),
  ).toMatchObject({ problems: { content: expect.stringMatching(/presigned/) } });
  expect(toCreateArtifact({ ...link, content: 'https://example.com/docs' })).toEqual({
    type: 'link',
    name: 'Docs',
    content: 'https://example.com/docs',
  });
});

it('tells a link, a table and a plan apart, and names them', () => {
  expect(linkIn(' example.com/docs ')).toBe('https://example.com/docs');
  expect(linkIn('s3://bucket/key.csv')).toBe('s3://bucket/key.csv');
  expect(linkIn('see https://example.com')).toBeUndefined();
  expect(tableIn('Stage,Cost\n"Plan, first","$1 ""ok"""')).toEqual([
    ['Stage', 'Cost'],
    ['Plan, first', '$1 "ok"'],
  ]);
  expect(tableIn('a,b\nc')).toBeUndefined();
  expect(suggestName('https://www.example.com/docs/?a=1')).toBe('example.com/docs');
  expect(suggestName('Intro\n## The goal')).toBe('The goal');
});

it.each([
  { text: '', type: undefined },
  { text: 'https://example.com', type: 'link' },
  { text: 'www.example.com/docs', type: 'link' },
  { text: 'example.com/docs', type: 'link' },
  { text: 'README.md', type: 'plan' },
  { text: 'Node.js', type: 'plan' },
  { text: 'a,b\n1,2', type: 'data' },
  { text: 'Stage,Cost\n"Plan, first",1', type: 'data' },
  { text: 'Stage\tNote\nPlan\tFirst, then build', type: 'data' },
  { text: 'Fix the login page, then deploy.\nAdd a test, then merge.', type: 'plan' },
  { text: 'Hi Omer,\nThanks,', type: 'plan' },
  { text: '# Plan\n\nDo it.', type: 'plan' },
])('guesses $type from "$text"', ({ text, type }) => {
  expect(guessType(text)).toBe(type);
  expect(isLink(text)).toBe(type === 'link');
});

it('groups times by day, week and month', () => {
  const now = new Date(2026, 11, 22, 1); // a Tuesday, just past midnight
  const day = (m: number, d: number, y = 2026) => dayOf(new Date(y, m, d, 23).toISOString(), now);
  expect(day(11, 21)).toBe('Yesterday');
  expect(day(11, 20)).toBe('This week');
  expect(day(11, 19)).toBe('Last week');
  expect(day(11, 12)).toBe('Earlier in Dec');
  expect(day(10, 30)).toBe('November');
  expect(day(11, 21, 2025)).toBe('Dec 2025');
});
