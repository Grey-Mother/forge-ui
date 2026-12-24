import { expect, it } from 'vitest';
import { BLANK_DRAFT, nextStep, withTags } from './ticketDraft';

it('makes tags of what a comma ends, and keeps a wrong one to fix', () => {
  const typed = withTags(BLANK_DRAFT, '#Release Notes, ui, wh');
  expect(typed).toMatchObject({ tags: ['release-notes', 'ui'], tag: 'wh', tagProblem: '' });
  expect(withTags(typed, 'UI', true)).toMatchObject({
    tags: ['release-notes', 'ui'],
    tag: '',
    tagProblem: '“ui” is already added',
  });
  expect(withTags(typed, 'a/b,')).toMatchObject({
    tag: 'a/b',
    tagProblem: 'Use letters, numbers and dashes',
  });
});

it('takes a tag as long as forge does', () => {
  const longest = 'a'.repeat(100);
  expect(withTags(BLANK_DRAFT, `${longest},`)).toMatchObject({ tags: [longest], tagProblem: '' });
  expect(withTags(BLANK_DRAFT, `${longest}a,`)).toMatchObject({
    tags: [],
    tagProblem: 'Keep a tag to 100 characters',
  });
});

it('asks for the title, the description, the criteria, then the organization if there is a choice', () => {
  const titled = { ...BLANK_DRAFT, title: 'T' };
  expect(nextStep(BLANK_DRAFT)).toMatch(/build/);
  expect(nextStep(titled)).toMatch(/Describe/);
  expect(nextStep({ ...titled, description: 'D', dod: '- ' })).toMatch(/done/);
  expect(nextStep({ ...titled, description: 'D', dod: '- one' })).toBeUndefined();
  expect(nextStep({ ...titled, description: 'D', dod: '- one' }, '')).toMatch(/organization/);
  expect(nextStep({ ...titled, description: 'D', dod: '- one' }, 'acme')).toBeUndefined();
});
