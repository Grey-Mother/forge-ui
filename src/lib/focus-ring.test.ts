import { fireEvent } from '@testing-library/react';
import { expect, it } from 'vitest';
import './focus-ring';

it('shows the focus ring from a Tab until the pointer is used', () => {
  const root: HTMLElement = document.documentElement;
  fireEvent.keyDown(document.body, { key: 'n' });
  expect(root).not.toHaveAttribute('data-tabbed');
  fireEvent.keyDown(document.body, { key: 'Tab' });
  fireEvent.keyDown(document.body, { key: 'Enter' });
  expect(root).toHaveAttribute('data-tabbed');
  fireEvent.pointerDown(document.body);
  expect(root).not.toHaveAttribute('data-tabbed');
});
