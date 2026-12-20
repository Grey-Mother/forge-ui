import { expect, it } from 'vitest';
import { openable, toCreateArtifact } from './artifacts';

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
