import { useEffect, useRef, useState, type ReactNode } from 'react';
import { isConflict } from '../api';
import { useRevokeToken, useTokens } from '../api/queries';
import type { CreatedToken, Me, Token, TokenAccess } from '../api/types';
import { ago, cx, dateTime, day } from '../lib/format';
import { toast } from '../lib/toast';
import { ACCESS_NAME, accessFor } from '../lib/tokens';
import { CopyButton } from './CopyButton';
import { NewTokenDialog } from './NewTokenDialog';
import { TwoClickButton } from './TwoClickButton';
import { Icon } from './ui';

const TOKEN_PLACEHOLDER: string = '<your token>';

const CLIENTS = ['Claude Code', 'Cursor', 'VS Code', 'Other'] as const;
type Client = (typeof CLIENTS)[number];

const isExpired = ({ expires }: Token): boolean => Date.parse(expires) <= Date.now();

/** Forge as a client's settings name it. */
interface Server {
  type?: 'http';
  url: string;
  headers?: { Authorization: string };
  tools?: string[];
}

/** Opens Cursor with forge filled in. It carries the token, so it does not go through a website. */
const cursorLink = (forge: Server): string =>
  `cursor://anysphere.cursor-deeplink/mcp/install?name=forge&config=${encodeURIComponent(btoa(JSON.stringify(forge)))}`;

interface Setup {
  how: ReactNode;
  /** Where the code goes. */
  tab: string;
  code: string;
  /** Adds it in one click, where the client has a link for that. */
  link?: string;
  /** It signs in with the browser, so its setup has no token. */
  signsIn?: boolean;
}

/** What to run or paste for a client. No header where sign-in is off: forge asks for no token there. */
function setupFor(client: Client, url: string, token?: string): Setup {
  const authorization: string | undefined = token && `Bearer ${token}`;
  const headers = authorization && { headers: { Authorization: authorization } };
  if (client === 'Claude Code') {
    return {
      how: (
        <>
          Run this in a terminal, then start a new Claude Code session, type <code>/mcp</code> and
          sign in to forge: your browser asks what it may do. The forge skill comes with it: ask
          about a ticket, or type <code>/mcp__forge__status</code>. If forge is already there, such
          as with a token, run <code>claude mcp remove --scope user forge</code> first.
        </>
      ),
      tab: 'Terminal',
      code: `claude mcp add --transport http --scope user forge ${url}`,
      signsIn: true,
    };
  }

  if (client === 'Cursor') {
    const forge: Server = { url, ...headers };
    return {
      how: (
        <>
          Add this to <code>~/.cursor/mcp.json</code>. If the file has other servers, add only the{' '}
          <code>forge</code> part. If Cursor says that forge requires authentication, the token
          expired or was revoked: create a new one here.
        </>
      ),
      tab: 'mcp.json',
      code: JSON.stringify({ mcpServers: { forge } }, null, 2),
      link: cursorLink(forge),
    };
  }

  if (client === 'VS Code') {
    const forge: Server = { type: 'http', url, ...headers, tools: ['*'] };
    return {
      how: (
        <>
          Add this to <code>~/.copilot/mcp-config.json</code>, which Copilot in VS Code reads in
          every workspace. If the file has other servers, add only the <code>forge</code> part.
        </>
      ),
      tab: 'mcp-config.json',
      code: JSON.stringify({ mcpServers: { forge } }, null, 2),
    };
  }

  return {
    how: 'Any client that supports remote MCP servers over Streamable HTTP needs these.',
    tab: 'HTTP',
    code: [`URL: ${url}`, ...(authorization ? [`Authorization: ${authorization}`] : [])].join('\n'),
  };
}

function Code({
  text,
  label,
  tab,
  secret,
}: {
  text: string;
  label: string;
  tab?: string;
  secret?: boolean;
}) {
  return (
    <div
      data-secret={secret || undefined}
      className="flex flex-wrap items-start gap-x-2 rounded-[9px] bg-(--tk-card) shadow-[var(--tk-ring),var(--tk-shadow)]"
    >
      {tab && (
        <span className="text-muted border-line w-full border-b px-3.5 py-2 font-mono text-caption">
          {tab}
        </span>
      )}
      <pre className="min-w-0 flex-1 py-3 pl-3.5 font-mono text-caption leading-relaxed [overflow-wrap:anywhere] whitespace-pre-wrap">
        {text}
      </pre>
      <CopyButton text={text} className="btn-sm m-2" aria-label={`Copy ${label}`} />
    </div>
  );
}

/** A step on the line that joins them; a check takes its number's place once it is done. */
function Step({
  n,
  title,
  done = false,
  children,
}: {
  n: number;
  title: string;
  done?: boolean;
  children: ReactNode;
}) {
  return (
    <li className="group relative flex gap-3.5">
      <i
        aria-hidden="true"
        className="bg-line absolute top-5.5 -bottom-8 left-2.75 w-px group-last:hidden"
      />
      <span
        className={cx(
          'relative grid size-5.5 shrink-0 place-items-center rounded-full text-caption font-medium',
          done ? 'bg-ok text-white' : 'bg-panel2 text-muted',
        )}
      >
        {done ? <Icon name="check" size={12} aria-label="Done" /> : n}
      </span>
      <div className="grid min-w-0 flex-1 gap-3">
        <h3 className="text-subtitle font-semibold">{title}</h3>
        {children}
      </div>
    </li>
  );
}

function TokenRow({ me, token, onRevoked }: { me: Me; token: Token; onRevoked: () => void }) {
  const revoke = useRevokeToken();
  const { id, name, host, access, expires, last_used, created } = token;
  // NOTE: made before their role changed: forge holds it to what the role allows now.
  const allowed: TokenAccess[] = accessFor(me);
  const isHeld: boolean = !allowed.includes(access);
  const confirm = (): void => {
    revoke.mutate(id, {
      onSuccess: () => {
        toast(`“${name}” no longer works.`);
        onRevoked();
      },
      onError: (error) => toast(error.message),
    });
  };

  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <div className="min-w-0 flex-1">
        <p className="text-body font-semibold [overflow-wrap:anywhere]">{name}</p>
        <p className="text-muted text-caption">
          {host && `App by ${host} · `}
          {ACCESS_NAME[access]}
          {isHeld &&
            ` (${ACCESS_NAME[allowed.at(-1) ?? 'read'].toLowerCase()} with your role)`} ·{' '}
          <time
            dateTime={expires}
            title={dateTime(expires)}
            className={isExpired(token) ? 'text-bad' : undefined}
          >
            {isExpired(token) ? 'expired' : 'expires'} {day(expires)}
          </time>{' '}
          · {last_used ? `last used ${ago(last_used)}` : 'never used'}
          {host && (
            <>
              {' '}
              · <time dateTime={created}>connected {dateTime(created)}</time>
            </>
          )}
        </p>
      </div>
      <TwoClickButton verb="Revoke" what={name} busy={revoke.isPending} onConfirm={confirm} />
    </li>
  );
}

/** How to connect an AI client to forge, from nothing to a first question. */
export function McpSetup({ me }: { me: Me }) {
  const { data: tokens, error, isPending, dataUpdatedAt } = useTokens();
  const [fresh, setFresh] = useState<{ token: CreatedToken; at: number }>();
  const add = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLElement>(null);
  const [adding, setAdding] = useState(false);
  const [client, setClient] = useState<Client>('Claude Code');
  // NOTE: gone once a later list is without it, also when the answer to its revoke got lost.
  const isGone: boolean =
    !!fresh &&
    !!tokens &&
    dataUpdatedAt > fresh.at &&
    !tokens.some(({ id }) => id === fresh.token.id);
  const created: CreatedToken | undefined = isGone ? undefined : fresh?.token;
  const createdId: string | undefined = created?.id;
  // NOTE: the dialog gives the focus back to its opener; what comes next is to copy the token.
  useEffect(() => {
    if (createdId) box.current?.querySelector('button')?.focus();
  }, [createdId]);
  const forget = () => {
    setFresh(undefined);
    add.current?.focus();
  };
  const url: string = `${window.location.origin}/mcp`;
  // NOTE: a forge that runs without sign-in answers 409: it has no people, so no tokens either.
  const needsToken: boolean = !isConflict(error);
  const { how, tab, code, link, signsIn } = setupFor(
    client,
    url,
    needsToken ? (created?.token ?? TOKEN_PLACEHOLDER) : undefined,
  );

  return (
    <ol className="grid gap-8">
      <Step
        n={1}
        title="Add Forge to your client"
        done={!!tokens?.some((t) => t.last_used && !isExpired(t))}
      >
        <div
          role="radiogroup"
          aria-label="Client"
          className="views max-w-full justify-self-start overflow-x-auto"
        >
          {CLIENTS.map((name) => (
            <label key={name} className="shrink-0 cursor-pointer whitespace-nowrap">
              <input
                type="radio"
                name="client"
                className="sr-only"
                checked={client === name}
                onChange={() => setClient(name)}
              />
              {name}
            </label>
          ))}
        </div>
        {link && (created || !needsToken) && (
          <a href={link} data-secret className="btn btn-pri justify-self-start">
            Add to {client}
          </a>
        )}
        {needsToken && !created && !signsIn && (
          <p className="text-muted text-caption">
            {link
              ? `Create a token below first, and you can add forge to ${client} in one click.`
              : 'Create a token below first, and it is filled in here.'}
          </p>
        )}
        <p className="text-muted text-caption">{how}</p>
        <Code text={code} tab={tab} label={`the ${client} setup`} secret={!!created && !signsIn} />
        <p className="text-muted text-caption">
          If you need a VPN to open Forge, your client needs it too.
        </p>
      </Step>
      <Step n={2} title="Connected apps and tokens">
        {needsToken ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-muted min-w-0 flex-1 text-body">
                What can use forge as you. A client that cannot open your browser needs a token: use
                one for each, so you can revoke them apart.
              </p>
              <button
                ref={add}
                type="button"
                className="btn btn-pri"
                disabled={isPending}
                onClick={() => setAdding(true)}
              >
                New token
              </button>
            </div>
            {created && (
              <section
                ref={box}
                aria-label="Your new token"
                className="border-line grid gap-2 rounded-xl border p-3"
              >
                <p className="text-body font-semibold [overflow-wrap:anywhere]">
                  Copy “{created.name}” now: it is not shown again.
                  {!signsIn && ' It is already in the setup above.'}
                </p>
                <Code text={created.token} label="the token" secret />
                <button type="button" className="btn btn-sm justify-self-end" onClick={forget}>
                  Done
                </button>
              </section>
            )}
            {error && (
              <p role="alert" className="text-bad text-body">
                Your tokens could not be loaded. {error.message}
              </p>
            )}
            {!!tokens?.length && (
              <ul
                aria-label="Your apps and tokens"
                className="border-line grid gap-3 border-t pt-4"
              >
                {tokens.map((token) => (
                  <TokenRow
                    key={token.id}
                    me={me}
                    token={token}
                    onRevoked={() => {
                      setFresh((now) => (now?.token.id === token.id ? undefined : now));
                      add.current?.focus();
                    }}
                  />
                ))}
              </ul>
            )}
            {adding && (
              <NewTokenDialog
                me={me}
                onClose={() => setAdding(false)}
                onCreated={(token) => {
                  setFresh({ token, at: Date.now() });
                  setAdding(false);
                }}
              />
            )}
          </>
        ) : (
          <p className="text-muted text-body">Sign-in is off here, so no token is needed.</p>
        )}
      </Step>
    </ol>
  );
}
