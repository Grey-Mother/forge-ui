import { expect, it } from 'vitest';
import { toCreateTicket } from '../components/NewTicketDialog';
import { BLANK_DRAFT, missingField, nextStep, withTags, type TicketDraft } from './ticketDraft';

it('makes the same tags as the other new-ticket form, of any text forge takes', () => {
  const text = 'Release Notes, a/b, ui, ui';
  const typed = withTags(BLANK_DRAFT, `${text}, wh`);
  expect(typed).toMatchObject({ tags: ['Release Notes', 'a/b', 'ui'], tag: 'wh', tagProblem: '' });
  const form = { title: 'T', description: 'D', dod: 'one', tags: text };
  expect(toCreateTicket(form)).toMatchObject({ tags: typed.tags });
  expect(withTags(typed, 'ui', true)).toMatchObject({
    tags: typed.tags,
    tag: '',
    tagProblem: '“ui” is already added',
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

it('names the field each step asks for, in the same order', () => {
  const titled: TicketDraft = { ...BLANK_DRAFT, title: 'T' };
  const complete: TicketDraft = { ...titled, description: 'D', dod: '- one' };
  expect(missingField(BLANK_DRAFT)).toBe('title');
  expect(missingField(titled)).toBe('description');
  expect(missingField({ ...titled, description: 'D' })).toBe('dod');
  expect(missingField({ ...titled, description: 'D', dod: '- ' })).toBe('dod');
  expect(missingField(complete, '')).toBe('organization');
  expect(missingField(complete)).toBeUndefined();
  expect(missingField(complete, 'acme')).toBeUndefined();
});
