import { expect, it } from 'vitest';
import { isEmail, readEmails } from './people';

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
  ['maya@example.com', true],
  ['maya', false],
  ['maya@example', false],
  ['a@b@example.com', false],
])('tells whether %s is an email', (text, ok) => expect(isEmail(text)).toBe(ok));
