import type { TokenAccess } from '../api/types';
import { ACCESS_DOES, ACCESS_NAME } from '../lib/tokens';
import { RadioCards } from './RadioCards';

/** What a token or an app may do, with what each choice adds. */
export function AccessPicker({
  choices,
  value,
  onPick,
}: {
  choices: TokenAccess[];
  value: TokenAccess;
  onPick: (access: TokenAccess) => void;
}) {
  return (
    <RadioCards
      legend="What can it do?"
      field={{ name: 'access' }}
      cards={choices.map((choice) => ({
        value: choice,
        name: ACCESS_NAME[choice],
        does: ACCESS_DOES[choice],
      }))}
      value={value}
      onPick={onPick}
    />
  );
}
