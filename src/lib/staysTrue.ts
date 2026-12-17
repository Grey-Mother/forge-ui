import { useState } from 'react';

/**
 * Whether `value` is true, or was at any time on this page. A role lowered while a form is open
 * must not take the form, and its text, away: forge's refusal then says why.
 */
export function useStaysTrue(value: boolean): boolean {
  const [was, setWas] = useState(value);
  if (value && !was) setWas(true);

  return value || was;
}
