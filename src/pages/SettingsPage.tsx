import { useId, type ReactNode } from 'react';
import { useMe, useOrganizations } from '../api/queries';
import type { Me, Organization } from '../api/types';
import { AiPlans } from '../components/AiPlans';
import { ClientScene } from '../components/ClientScene';
import { McpSetup } from '../components/McpSetup';
import { Avatar, Icon } from '../components/ui';
import { cx } from '../lib/format';
import { useMedia } from '../lib/media';
import { nameOf } from '../lib/people';
import { useNickname } from '../lib/nickname';
import { setPref, usePref } from '../lib/prefs';
import { MOD_KEY } from '../lib/shortcut';
import { accessFor } from '../lib/tokens';

/** One subject of the page: its name on the left, what it holds on the right; stacked on a phone. */
function Row({
  title,
  note,
  className,
  children,
}: {
  title: string;
  note?: string;
  className?: string;
  children: ReactNode;
}) {
  const id: string = useId();
  return (
    <section
      aria-labelledby={id}
      className={cx(
        'border-line grid gap-x-7 gap-y-3 border-t py-7.5 first:border-t-0 max-md:py-6 md:grid-cols-[170px_minmax(0,1fr)]',
        className,
      )}
    >
      <div>
        <h2 id={id} className="text-[15px] leading-[1.4] font-semibold tracking-[-0.01em]">
          {title}
        </h2>
        {note && <p className="text-muted mt-1 text-body text-pretty">{note}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

function YourName({ me }: { me: Me }) {
  const { field, name, saved, problem } = useNickname(me);
  return (
    <>
      <div className="flex items-center gap-3.5">
        <Avatar name={me.email} label={name.trim() || nameOf(me)} size={40} initials />
        <input
          {...field}
          aria-label="Your name"
          aria-invalid={!!problem}
          aria-describedby="name-note"
          dir="auto"
          className="field h-9 w-75 min-w-0 py-0 text-subtitle"
        />
        <span
          aria-live="polite"
          className={cx('text-ok text-body transition-opacity duration-240', !saved && 'opacity-0')}
        >
          {saved && 'Saved'}
        </span>
      </div>
      <p
        id="name-note"
        className={cx('mt-2.5 ml-13.5 text-body', problem ? 'text-bad' : 'text-muted')}
      >
        {problem ?? `Shown on your tickets. You sign in as ${me.email}.`}
      </p>
    </>
  );
}

const THEMES = [
  { value: 'light', label: 'Light', icon: 'sun' },
  { value: 'dark', label: 'Dark', icon: 'moon' },
] as const;

function ThemePicker() {
  const theme = usePref('theme') === 'dark' ? 'dark' : 'light';
  return (
    <div role="radiogroup" aria-label="Theme" className="bg-panel2 inline-flex rounded-lg p-[3px]">
      {THEMES.map(({ value, label, icon }) => (
        <label
          key={value}
          className="text-muted has-checked:bg-bg has-checked:text-ink has-checked:shadow-card has-focus-visible:outline-ink flex h-7.5 cursor-pointer items-center gap-2 rounded-md pr-3.5 pl-2.75 text-body font-medium transition-colors has-focus-visible:outline-2"
        >
          <input
            type="radio"
            name="theme"
            className="sr-only"
            checked={theme === value}
            onChange={() => setPref('theme', value)}
          />
          <Icon name={icon} />
          {label}
        </label>
      ))}
    </div>
  );
}

const SHORTCUTS: { keys: string[]; does: string; where: string }[] = [
  { keys: [MOD_KEY, 'K'], does: 'Search', where: 'Anywhere' },
  { keys: ['N'], does: 'New ticket or artifact', where: 'On Board and Artifacts' },
  { keys: ['/'], does: 'Find in the list', where: 'On any page with a list' },
  { keys: ['V'], does: 'Change view', where: 'On Board' },
];

function Shortcuts() {
  return (
    <ul className="grid grid-cols-[repeat(auto-fit,minmax(210px,1fr))] gap-x-6 gap-y-4.5">
      {SHORTCUTS.map(({ keys, does, where }) => (
        <li key={does} className="flex items-center gap-3.5">
          <span className="flex w-21 shrink-0 gap-[5px]">
            {keys.map((key) => (
              <kbd
                key={key}
                className="border-line text-ink grid h-9 min-w-9 place-items-center rounded-lg border bg-(--tk-card) px-2 font-sans text-body font-medium shadow-[0_2px_0_var(--color-line)]"
              >
                {key}
              </kbd>
            ))}
          </span>
          <span className="min-w-0 text-body leading-[1.4]">
            <span className="block font-medium">{does}</span>
            <span className="text-muted block">{where}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * The GitHub organizations forge works in, read only: they change with forge's own settings.
 * Nothing shows for a forge that names none, which is one from before it had them.
 */
function Organizations() {
  const organizations: Organization[] = useOrganizations().data ?? [];
  if (!organizations.length) return null;
  return (
    <Row title="GitHub" note="The organizations forge works in.">
      <ul aria-label="GitHub organizations" className="grid gap-2 text-body">
        {organizations.map((organization) => (
          <li key={organization.login} className="flex items-center gap-2.5">
            <span className="font-medium [overflow-wrap:anywhere]">{organization.name}</span>
            {organization.default && (
              <span className="label" title="A ticket that names no organization gets this one">
                default
              </span>
            )}
          </li>
        ))}
      </ul>
    </Row>
  );
}

export function Component() {
  const me = useMe();
  const isWide: boolean = useMedia('(min-width: 1080px)');

  return (
    <div className="px-7 pt-5.5 pb-10 max-sm:px-4 max-sm:pt-4">
      <title>Settings · Grey Mother</title>
      <h1 className="text-[26px] leading-[1.15] font-semibold tracking-[-0.025em]">Settings</h1>
      <div className="flex gap-x-7">
        <div className="min-w-0 basis-[860px]">
          {me && (
            <Row title="Your name">
              <YourName key={me.id} me={me} />
            </Row>
          )}
          <Row title="Theme">
            <ThemePicker />
          </Row>
          <Row title="Shortcuts" className="max-sm:hidden">
            <Shortcuts />
          </Row>
          {me && (
            <Row title="AI plans" note="Runs of the tickets you create use your own Claude plan.">
              <AiPlans />
            </Row>
          )}
          {me && (
            <Row
              title="Forge in your AI client"
              note="Run Forge from the chat you already have open. Ask what’s moving, start a ticket, approve a plan, and much more."
            >
              <McpSetup me={me} />
            </Row>
          )}
          <Organizations />
        </div>
        {me && isWide && (
          <div className="flex flex-1 shrink-0 basis-[380px] justify-center pt-7.5">
            <ClientScene access={accessFor(me)} />
          </div>
        )}
      </div>
    </div>
  );
}
