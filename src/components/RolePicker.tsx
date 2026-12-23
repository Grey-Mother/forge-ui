import { ROLES, type Role } from '../api/types';
import { ROLE_DOES, ROLE_NAME } from '../lib/people';
import { Field, type Problems } from './Field';
import { RadioCards } from './RadioCards';

/** The four roles with what each one adds, so nobody has to guess what they give away. */
export function RolePicker({
  legend,
  value,
  onPick,
  problems,
  focused = false,
}: {
  legend: string;
  value?: Role;
  onPick: (role: Role) => void;
  problems: Problems;
  /** Whether the dialog opens with the focus on the current role. */
  focused?: boolean;
}) {
  return (
    <Field name="role" problems={problems}>
      {(props) => (
        <RadioCards
          legend={legend}
          field={props}
          cards={ROLES.map((role) => ({
            value: role,
            name: ROLE_NAME[role],
            does: ROLE_DOES[role],
          }))}
          value={value}
          onPick={onPick}
          focused={focused}
        />
      )}
    </Field>
  );
}
