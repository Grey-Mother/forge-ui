import { expect, it } from 'vitest';
import { scaleQuery, scaleValue } from './scale';

it('scales the pixels of a CSS value, and leaves hairlines and pictures', () => {
  expect(scaleValue('0 1px 2px -8px red')).toBe(
    '0 1px calc(2px * var(--ui, 1.1)) calc(-8px * var(--ui, 1.1)) red',
  );
  expect(scaleValue('calc(infinity * 1px)')).toBe('calc(infinity * 1px)');
  expect(scaleValue('url("a-24px.svg") 24px')).toBe('url("a-24px.svg") 24px');
});

it('scales the widths a layout changes at', () => {
  expect(scaleQuery('(max-width: 699px)')).toBe('(max-width: 768.9px)');
  expect(scaleQuery('(width >= 64rem)')).toBe('(width >= 70.4rem)');
});
