import { useId } from 'react';
import type { FieldProps } from './Field';

export interface RadioCard<T extends string> {
  value: T;
  name: string;
  /** What picking it means, in a line or two. */
  does: string;
}

/** One choice of a few, each with what it means. */
export function RadioCards<T extends string>({
  legend,
  field,
  cards,
  value,
  onPick,
  focused = false,
}: {
  legend: string;
  field: FieldProps;
  cards: RadioCard<T>[];
  value?: T;
  onPick: (value: T) => void;
  /** Whether the dialog opens with the focus on the current choice. */
  focused?: boolean;
}) {
  const id = useId();
  return (
    <fieldset aria-describedby={field['aria-describedby']}>
      <legend className="text-muted mb-1.5 text-caption">{legend}</legend>
      <div className="shadow-card overflow-hidden rounded-[10px]">
        {cards.map((card) => (
          <label
            key={card.value}
            className="group border-line hover:bg-panel2/60 has-checked:bg-panel2 flex cursor-pointer gap-3 border-b px-3.5 py-2.5 transition-colors last:border-b-0 has-focus-visible:outline-2 has-focus-visible:-outline-offset-2"
          >
            <input
              {...field}
              type="radio"
              value={card.value}
              aria-label={card.name}
              aria-describedby={[field['aria-describedby'], `${id}-${card.value}`]
                .filter(Boolean)
                .join(' ')}
              checked={value === card.value}
              onChange={() => onPick(card.value)}
              data-autofocus={focused && value === card.value ? '' : undefined}
              className="accent-ink mt-[3px] shrink-0 outline-none"
            />
            <span className="min-w-0 flex-1">
              <b className="block text-body font-semibold">{card.name}</b>
              <span
                id={`${id}-${card.value}`}
                className="text-muted group-has-checked:text-ink block text-caption"
              >
                {card.does}
              </span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
