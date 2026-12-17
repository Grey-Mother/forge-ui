import { ROLES, type Role } from '../api/types';
import { ROLE_DOES, ROLE_NAME } from '../lib/people';
import { Field, type Problems } from './Field';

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
        <fieldset aria-describedby={props['aria-describedby']}>
          <legend className="text-muted mb-1.5 text-caption">{legend}</legend>
          <div className="shadow-card overflow-hidden rounded-[10px]">
            {ROLES.map((role) => (
              <label
                key={role}
                className="group border-line hover:bg-panel2/60 has-checked:bg-panel2 flex cursor-pointer gap-3 border-b px-3.5 py-2.5 transition-colors last:border-b-0 has-focus-visible:outline-2 has-focus-visible:-outline-offset-2"
              >
                <input
                  {...props}
                  type="radio"
                  value={role}
                  checked={value === role}
                  onChange={() => onPick(role)}
                  data-autofocus={focused && value === role ? '' : undefined}
                  className="accent-ink mt-[3px] shrink-0 outline-none"
                />
                <span className="min-w-0 flex-1">
                  <b className="block text-body font-semibold">{ROLE_NAME[role]}</b>
                  <span className="text-muted group-has-checked:text-ink block text-caption">
                    {ROLE_DOES[role]}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
    </Field>
  );
}
