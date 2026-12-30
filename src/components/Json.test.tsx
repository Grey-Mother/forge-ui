import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Json } from './Json';

describe('a value as JSON', () => {
  it('colours keys, texts and other values, and changes no character', () => {
    const value: object = { risk: 'a "b": 12, true', n: -1.5e-7, list: [true, null], empty: {} };
    const { container } = render(<Json value={value} title="Raw result" />);
    expect(container.querySelector('pre')?.textContent).toBe(JSON.stringify(value, null, 2));
    expect(screen.getByText('"risk":')).toHaveClass('text-plan');
    expect(screen.getByText('"a \\"b\\": 12, true"')).toHaveClass('text-ok');
    expect(screen.getByText('-1.5e-7')).toHaveClass('text-warn');
    expect(screen.getByText('null')).toHaveClass('text-warn');
  });

  it('opens over the page, and says so', () => {
    const onEnlarge = vi.fn();
    render(<Json value={{ level: 'R2' }} title="Raw result" onEnlarge={onEnlarge} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open the result on the whole page' }));
    expect(onEnlarge).toHaveBeenCalledOnce();
    const big: HTMLElement = screen.getByRole('dialog', { name: 'Raw result' });
    expect(within(big).getByText('"R2"')).toBeInTheDocument();
    expect(within(big).getByRole('button', { name: 'Copy JSON' })).toBeInTheDocument();
  });
});
