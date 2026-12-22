import { expect, it } from 'vitest';
import {
  dayOf,
  guessType,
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
  expect(['', 'example.com', 'a,b\n1,2', '# Plan\n\nDo it.'].map(guessType)).toEqual([
    undefined,
    'link',
    'data',
    'plan',
  ]);
  expect(suggestName('https://www.example.com/docs/?a=1')).toBe('example.com/docs');
  expect(suggestName('Intro\n## The goal')).toBe('The goal');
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
