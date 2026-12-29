import { useMcpServers, useRemoveMcpServer, useSaveMcpServer } from '../api/queries';
import { McpServerDialog, STATION_NAMES } from '../components/McpServerDialog';
import { useRef, useState, type ReactNode, type RefObject } from 'react';
import type { McpAuthType, McpServer, Me } from '../api/types';
import { TwoClickButton } from '../components/TwoClickButton';
import { isConflict, isNotFound } from '../api';
import { NETWORK_NOTE } from '../lib/constants';
import { useCan, useMe } from '../api/queries';
import { toast } from '../lib/toast';
import { Link } from 'react-router';

const H1: string = 'text-[26px] leading-[1.15] font-semibold tracking-[-0.025em] outline-none';
const REMOVE_WARNS: string =
  'A running agent keeps the server until it ends. Revoke the token at the provider to cut it off at once.';

const TOO_OLD: string = 'This forge is too old for MCP servers. Upgrade forge, then reload.';

const SIGN_IN: Record<McpAuthType, (header?: string) => string> = {
  bearer: () => 'Bearer token',
  header: (header) => `Header ${header}`,
};

function Notice({ title, children }: { title: string; children: ReactNode }): ReactNode {
  return (
    <div className="grid min-h-[70vh] place-content-center justify-items-center gap-2 px-6 text-center">
      <h1 className={H1}>{title}</h1>
      <p className="text-muted text-subtitle max-w-[60ch] text-balance">{children}</p>
      <Link to="/tickets" className="tk-btn tk-pri mt-3.5">
        Back to the board
      </Link>
    </div>
  );
}

function Facts({ server }: { server: McpServer }): ReactNode {
  const { auth_type, auth_header, all_organizations, organizations, stations, token_readable } =
    server;

  const signsIn: string = SIGN_IN[auth_type](auth_header);
  const picked: string = organizations.join(', ') || 'No organization';
  const who: string = all_organizations ? 'All organizations' : picked;
  const where: string = stations.map((station) => STATION_NAMES[station]).join(', ');

  return (
    <ul className="text-muted text-caption flex flex-wrap gap-x-4 gap-y-0.5">
      <li>{signsIn}</li>
      <li className={token_readable ? undefined : 'text-bad'}>
        {token_readable ? 'Token set' : 'Token unreadable, replace it'}
      </li>
      <li>{who}</li>
      <li>{where}</li>
    </ul>
  );
}

function EnabledSwitch({ server }: { server: McpServer }): ReactNode {
  const save: ReturnType<typeof useSaveMcpServer> = useSaveMcpServer((error) =>
    toast(error.message),
  );

  const { id, name, enabled }: McpServer = server;
  const flip = (): void => {
    if (save.isPending) return;

    const body: Pick<McpServer, 'enabled'> = { enabled: !enabled };
    save.mutate({ id, body });
  };

  return (
    <button
      type="button"
      role="switch"
      aria-checked={enabled}
      aria-label={`Use ${name}`}
      // NOTE: not `disabled`, which would drop the keyboard's focus.
      aria-disabled={save.isPending}
      onClick={flip}
      className="inline-flex shrink-0 items-center aria-disabled:opacity-45"
    >
      <span aria-hidden className="orbit-switch" />
    </button>
  );
}

function Remove({ server, onRemoved }: { server: McpServer; onRemoved: () => void }): ReactNode {
  const { id, name }: McpServer = server;
  const remove: ReturnType<typeof useRemoveMcpServer> = useRemoveMcpServer(() => {
    toast(`${name} removed.`);
    onRemoved();
  });

  return (
    <TwoClickButton
      verb="Remove"
      what={name}
      warns={REMOVE_WARNS}
      busy={remove.isPending}
      onConfirm={() => remove.mutate(id)}
    />
  );
}

function Server({
  server,
  onEdit,
  onRemoved,
}: {
  server: McpServer;
  onEdit: () => void;
  onRemoved: () => void;
}): ReactNode {
  const { name, url }: McpServer = server;

  return (
    <li aria-label={name} className="border-line flex flex-wrap items-center gap-3 border-t py-3">
      <div className="min-w-0 flex-[1_1_320px]">
        <p className="text-subtitle font-medium">{name}</p>
        <p className="text-muted text-caption font-mono [overflow-wrap:anywhere]">{url}</p>
        <Facts server={server} />
      </div>
      <EnabledSwitch server={server} />
      <button type="button" className="btn btn-sm" aria-label={`Edit ${name}`} onClick={onEdit}>
        Edit
      </button>
      <Remove server={server} onRemoved={onRemoved} />
    </li>
  );
}

function List({
  servers,
  onEdit,
  onRemoved,
}: {
  servers: McpServer[];
  onEdit: (server: McpServer) => void;
  onRemoved: () => void;
}): ReactNode {
  if (!servers.length) return <p className="text-muted text-body">No MCP servers yet.</p>;

  return (
    <ul aria-label="MCP servers">
      {servers.map((server) => (
        <Server
          key={server.id}
          server={server}
          onEdit={() => onEdit(server)}
          onRemoved={onRemoved}
        />
      ))}
    </ul>
  );
}

// NOTE: the dialog that is open: for a new server, for a saved one, or none.
type Open = { server?: McpServer } | undefined;

function Intro({
  heading,
  onAdd,
}: {
  heading: RefObject<HTMLHeadingElement | null>;
  onAdd: () => void;
}): ReactNode {
  return (
    <>
      <header className="flex flex-wrap items-center gap-2">
        <h1 ref={heading} tabIndex={-1} className={`${H1} flex-1`}>
          MCP servers
        </h1>
        <button type="button" className="btn btn-pri" onClick={onAdd}>
          Add server
        </button>
      </header>
      <p className="text-muted text-body max-w-[75ch]">
        The tools our agents can call. A change applies from the next run. {NETWORK_NOTE}
      </p>
    </>
  );
}

function Servers({ servers, stale }: { servers: McpServer[]; stale?: string }): ReactNode {
  const [open, setOpen]: [Open, (open: Open) => void] = useState<Open>();
  const heading: RefObject<HTMLHeadingElement | null> = useRef<HTMLHeadingElement>(null);

  return (
    <div className="grid max-w-[980px] gap-4 px-7 pt-5.5 pb-10 max-sm:px-4 max-sm:pt-4">
      <Intro heading={heading} onAdd={() => setOpen({})} />
      {stale && (
        <p role="alert" className="text-bad text-body">
          This list could not be refreshed. {stale}
        </p>
      )}
      <List
        servers={servers}
        onEdit={(server) => setOpen({ server })}
        onRemoved={() => heading.current?.focus()}
      />
      {open && <McpServerDialog server={open.server} onClose={() => setOpen(undefined)} />}
    </div>
  );
}

function Loaded(): ReactNode {
  const { data, error, refetch }: ReturnType<typeof useMcpServers> = useMcpServers();
  if (isNotFound(error)) return <Notice title="MCP servers">{TOO_OLD}</Notice>;
  if (isConflict(error)) return <Notice title="MCP servers are off">{error?.message}</Notice>;
  if (data) return <Servers servers={data} stale={error?.message} />;
  if (!error) return <p className="label animate-breathe p-6">loading…</p>;

  return (
    <div role="alert" className="grid justify-items-start gap-3 p-6">
      <p className="text-bad text-body">The MCP servers could not be loaded. {error.message}</p>
      <button type="button" className="btn" onClick={() => void refetch()}>
        Try again
      </button>
    </div>
  );
}

function Page(): ReactNode {
  const canManage: boolean = useCan('mcp-servers:manage');
  // NOTE: a forge without MCP servers gives no one the permission; its admins learn why.
  const isAdmin: boolean = useCan('users:manage');
  if (canManage) return <Loaded />;
  if (isAdmin) return <Notice title="MCP servers">{TOO_OLD}</Notice>;

  return <Notice title="MCP servers is for admins">Ask an admin if agents need a tool.</Notice>;
}

export function Component(): ReactNode {
  const me: Me | undefined = useMe();
  if (!me) return null;

  return (
    <>
      <title>MCP servers · Grey Mother</title>
      <Page />
    </>
  );
}
