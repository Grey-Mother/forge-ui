import { expect, it } from 'vitest';
import { openable, toCreateArtifact, urlSource } from './artifacts';

it('recognises where a link points', () => {
  expect(urlSource('https://claude.ai/artifact/abc')).toEqual({
    kind: 'claude',
    label: 'Claude artifact',
  });
  expect(urlSource('https://www.figma.com/design/X/y')).toEqual({ kind: 'figma', label: 'Figma' });
  expect(urlSource('https://github.com/example/api/pull/4')).toMatchObject({ kind: 'github' });
  expect(urlSource('s3://bucket/key.csv')).toEqual({ kind: 's3', label: 's3 · bucket' });
  expect(urlSource('https://docs.example.com/plan')).toEqual({
    kind: 'web',
    label: 'docs.example.com',
  });
  expect(openable('s3://bucket/key.csv')).toBe(false);
  expect(openable('https://example.com')).toBe(true);
});

it('checks a new artifact against the contract before it is sent', () => {
  const form = { type: 'design', name: ' API reference ', url: ' https://example.com/api ' };
  expect(toCreateArtifact(form)).toEqual({
    type: 'design',
    name: 'API reference',
    url: 'https://example.com/api',
  });
  expect(toCreateArtifact({ ...form, type: 'video' })).toBe('Pick a type.');
  expect(toCreateArtifact({ ...form, name: ' ' })).toBe('Give it a name.');
  expect(toCreateArtifact({ ...form, name: 'x'.repeat(301) })).toMatch(/300/);
  expect(toCreateArtifact({ ...form, url: 'ftp://example.com/x' })).toMatch(/https:\/\//);
  expect(toCreateArtifact({ ...form, url: `https://example.com/${'x'.repeat(500)}` })).toMatch(
    /512/,
  );
  expect(
    toCreateArtifact({
      ...form,
      url: 'https://b.s3.amazonaws.com/k?X-Amz-Signature=abc&X-Amz-Expires=900',
    }),
  ).toMatch(/presigned/);
});
