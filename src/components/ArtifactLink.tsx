import { useState } from 'react';
import { useArtifact } from '../api/queries';
import type { ArtifactSummary } from '../api/types';
import { openable } from '../lib/artifacts';
import { Dialog } from './Dialog';
import { Markdown } from './Markdown';

function ArtifactDialog({ id, name, onClose }: { id: string; name: string; onClose: () => void }) {
  const { data, error, isPending } = useArtifact(id);
  const link = data?.type === 'link' ? data.content.trim() : undefined;
  return (
    <Dialog title={name} onClose={onClose} className="w-[min(860px,94vw)]">
      <div className="min-h-0 overflow-y-auto p-4">
        {error ? (
          <p className="text-bad text-body">{error.message}</p>
        ) : isPending ? (
          <p className="label animate-breathe">loading…</p>
        ) : link && openable(link) ? (
          <a
            href={link}
            target="_blank"
            rel="noopener noreferrer"
            className="font-mono text-body [overflow-wrap:anywhere] underline underline-offset-2"
          >
            {link}
          </a>
        ) : (
          <Markdown>{data.content}</Markdown>
        )}
      </div>
    </Dialog>
  );
}

/** An artifact's name. Lists leave its content out, so a click fetches it and shows it. */
export function ArtifactLink({ artifact }: { artifact: Pick<ArtifactSummary, 'id' | 'name'> }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="min-w-0 truncate text-left underline-offset-2 hover:underline"
      >
        {artifact.name}
      </button>
      {open && (
        <ArtifactDialog id={artifact.id} name={artifact.name} onClose={() => setOpen(false)} />
      )}
    </>
  );
}
