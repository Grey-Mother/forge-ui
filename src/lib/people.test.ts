import { expect, it } from 'vitest';
import { isEmail, namesByEmail, readEmails } from './people';

it('reads addresses however they were pasted, each once', () => {
  expect(
    readEmails('Noa Levi <Noa@example.com>, "Cohen, Maya" <maya@example.com>;\n theo@example.com'),
  ).toEqual(['noa@example.com', 'maya@example.com', 'theo@example.com']);
  expect(readEmails('a@example.com A@example.com\nb@example.com')).toEqual([
    'a@example.com',
    'b@example.com',
  ]);
  expect(readEmails(' ,; \n')).toEqual([]);
});

it.each([
  { text: '"maya@example.com"\nnoa@example.com', emails: ['maya@example.com', 'noa@example.com'] },
  {
    text: '"maya@example.com", "noa@example.com"',
    emails: ['maya@example.com', 'noa@example.com'],
  },
  {
    text: '"maya.example.com", "noa@example.com"',
    emails: ['maya.example.com', 'noa@example.com'],
  },
  { text: '"maya@example.com" <noa@example.com>', emails: ['maya@example.com', 'noa@example.com'] },
  {
    text: 'noa@example.com Maya <maya@example.com>',
    emails: ['noa@example.com', 'maya@example.com'],
  },
  { text: "'maya@example.com' <maya@example.com>", emails: ['maya@example.com'] },
  { text: 'Maya (maya@example.com) <maya@example.com>', emails: ['maya@example.com'] },
  { text: 'Maya @ Acme <maya@example.com>', emails: ['maya@example.com'] },
  { text: 'noa@example Maya <maya@example.com>', emails: ['noa@example', 'maya@example.com'] },
])('reads just the addresses of $text', ({ text, emails }) =>
  expect(readEmails(text)).toEqual(emails),
);

it.each([
  { text: 'maya@example.com', ok: true },
  { text: "maya.o'hara+forge@mail.example-1.com", ok: true },
  { text: 'maya', ok: false },
  { text: 'maya@example', ok: false },
  { text: 'a@b@example.com', ok: false },
  { text: 'maya@example.com.', ok: false },
  { text: 'mailto:maya@example.com', ok: false },
  { text: '(maya@example.com', ok: false },
  { text: 'maya@example.com)', ok: false },
  { text: 'maya@exa_mple.com', ok: false },
])('tells whether $text is an email forge takes: $ok', ({ text, ok }) =>
  expect(isEmail(text)).toBe(ok),
);

it('names people by nickname, then Google name, then email, and tells namesakes apart', () => {
  const names = namesByEmail([
    { email: 'maya@example.com', name: 'Maya Cohen', nickname: 'May' },
    { email: 'noa@example.com', name: 'Noa Levi' },
    { email: 'sam@example.com' },
    { email: 'theo@example.com', nickname: 'noa levi' },
  ]);
  expect(Object.fromEntries(names)).toEqual({
    'maya@example.com': 'May',
    'noa@example.com': 'Noa Levi (noa@example.com)',
    'sam@example.com': 'sam@example.com',
    'theo@example.com': 'noa levi (theo@example.com)',
  });
});

it.each([
  { how: 'two spaces', nickname: 'Noa  Levi' },
  { how: 'a no-break space', nickname: 'Noa\u00A0Levi' },
  { how: 'a hidden character', nickname: 'Noa\u200B Levi' },
  { how: 'wide letters', nickname: 'Ｎoa Levi' },
])('tells apart a name that only looks the same, with $how', ({ nickname }) => {
  const names = namesByEmail([
    { email: 'noa@example.com', name: 'Noa Levi' },
    { email: 'theo@example.com', name: 'Theo Marsh', nickname },
  ]);
  expect(names.get('noa@example.com')).toBe('Noa Levi (noa@example.com)');
  expect(names.get('theo@example.com')).toBe(`${nickname} (theo@example.com)`);
});

it('shows the email of someone who takes the real name of a person with a nickname', () => {
  const names = namesByEmail([
    { email: 'noa@example.com', name: 'Noa Levi', nickname: 'N' },
    { email: 'theo@example.com', name: 'Theo Marsh', nickname: 'Noa Levi' },
  ]);
  expect(names.get('noa@example.com')).toBe('N');
  expect(names.get('theo@example.com')).toBe('Noa Levi (theo@example.com)');
});
