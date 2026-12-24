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

it('asks for the title, the description, then the criteria', () => {
  const titled = { ...BLANK_DRAFT, title: 'T' };
  expect(nextStep(BLANK_DRAFT)).toMatch(/build/);
  expect(nextStep(titled)).toMatch(/Describe/);
  expect(nextStep({ ...titled, description: 'D', dod: '- ' })).toMatch(/done/);
  expect(nextStep({ ...titled, description: 'D', dod: '- one' })).toBeUndefined();
});
