import { useState, type FormEvent, type ReactNode } from 'react';
import { Icon } from './ui';

/** What is wrong with a form, by field name; `form` holds what belongs to no one field. */
export type Problems = Partial<Record<string, string>>;

/** A form that cannot be sent yet, and why. */
export type Invalid = { problems: Problems };

/** `problems` as a refusal, or undefined when there are none. */
export const invalidIf = (problems: Problems): Invalid | undefined =>
  Object.keys(problems).length ? { problems } : undefined;

export const isInvalid = (value: object): value is Invalid => 'problems' in value;

/** A form's problems, each cleared as soon as its field is typed in again. */
export function useProblems() {
  const [problems, setProblems] = useState<Problems>({});
  const onInput = (e: FormEvent<HTMLFormElement>) => {
    const { name } = e.target as HTMLInputElement;
    setProblems((now) => {
      if (!now[name] && !now.form) return now;
      const rest: Problems = { ...now };
      delete rest[name];
      delete rest.form;
      return rest;
    });
  };

  return { problems, setProblems, onInput };
}

/** The props that tie a control to its error. */
export type FieldProps = {
  name: string;
  'aria-invalid'?: true;
  'aria-describedby'?: string;
};

/**
 * A labelled control with its error below it, flush with its left edge. The control comes from
 * `children`, which gets the name and the aria props that link it to the error.
 */
export function Field({
  name,
  label,
  problems,
  className,
  children,
}: {
  name: string;
  label?: ReactNode;
  problems: Problems;
  className?: string;
  children: (props: FieldProps) => ReactNode;
}) {
  const message = problems[name];
  // ponytail: ids are per field name, so two open forms with the same field names would clash.
  const id = `${name}-error`;
  const control = children({
    name,
    ...(message && { 'aria-invalid': true, 'aria-describedby': id }),
  });

  return (
    <div className={className}>
      {label ? (
        <label>
          <span className="label mb-1 block">{label}</span>
          {control}
        </label>
      ) : (
        control
      )}
      {message && (
        <p id={id} className="text-bad text-caption mt-1 flex gap-2">
          <Icon name="alert" className="mt-px shrink-0" />
          {message}
        </p>
      )}
    </div>
  );
}
