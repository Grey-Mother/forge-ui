import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { expect, it } from 'vitest';
import { CARD_WIDTH, cardAt, describeElement } from './comment';

function SaveButton() {
  return (
    <button type="button" className="btn btn-pri">
      Save <b>now</b>
    </button>
  );
}

function Toolbar() {
  return (
    <div>
      <SaveButton />
    </div>
  );
}

it('says where an element is: its tag, its text and the components round it', () => {
  render(<Toolbar />);
  const button = screen.getByRole('button');
  expect(describeElement(button)).toEqual({
    page: '/',
    element: '<button type="button" class="btn btn-pri">',
    text: 'Save now',
    components: ['SaveButton', 'Toolbar'],
  });
});

it('leaves out a token typed in the field from a dev comment', async () => {
  function TokenField() {
    const [token, setToken] = useState('');
    return (
      <label data-secret>
        Token
        <input type="password" value={token} onChange={(e) => setToken(e.target.value)} />
      </label>
    );
  }

  const token: string = 'sk-ant-oat01-made-up';
  render(<TokenField />);
  const field: HTMLElement = screen.getByLabelText('Token');
  await userEvent.type(field, token);
  const comment: string = JSON.stringify(describeElement(field));
  expect(field).toHaveValue(token);
  expect(comment).not.toContain(token);
});

it('keeps a card inside the window, wherever its pin is', () => {
  for (const x of [14, innerWidth / 2, innerWidth - 14]) {
    for (const y of [14, innerHeight / 2, innerHeight - 14]) {
      const { left, top, bottom, maxHeight } = cardAt({ x, y });
      expect(left).toBeGreaterThanOrEqual(12);
      expect(left + CARD_WIDTH).toBeLessThanOrEqual(innerWidth - 12);
      expect((top ?? bottom ?? 0) + maxHeight).toBeLessThanOrEqual(innerHeight - 12);
      expect(maxHeight).toBeGreaterThan(200);
    }
  }
});
