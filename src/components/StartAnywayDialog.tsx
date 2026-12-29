import { settleStartAsk, useStartAsk, type StartAsk } from '../lib/startAnyway';
import type { MouseEvent, ReactNode } from 'react';
import type { LinkedTicket } from '../api/types';
import { isSingle, keysOf } from '../lib/links';
import { TicketLinks } from './TicketLinks';
import { Dialog } from './Dialog';

const isRepeat = ({ detail }: Pick<MouseEvent, 'detail'>): boolean => detail > 1;

function titleOf(unfinished: LinkedTicket[]): string {
  const keys: string[] = keysOf(unfinished);
  const which: string = isSingle(keys) ? `${keys.join()} is` : `${keys.length} tickets are`;
  const title: string = `${which} not done yet. Start anyway?`;

  return title;
}

function Question({ ask }: { ask: StartAsk }): ReactNode {
  const { what, unfinished, start } = ask;
  const title: string = titleOf(unfinished);
  const settle = (): void => settleStartAsk(ask);
  const onStart = (e: MouseEvent): void => {
    // NOTE: the second press of a double-click would answer the next question.
    if (isRepeat(e)) return;
    settle();
    start();
  };

  return (
    <Dialog title={title} asks onClose={settle} className="w-[min(460px,94vw)]">
      <div className="grid gap-2.5 overflow-y-auto p-4">
        <p className="text-muted text-body">{what} waits for:</p>
        <TicketLinks tickets={unfinished} onFollow={settle} />
      </div>
      <div className="border-line flex justify-end gap-2 border-t px-4 py-3">
        <button type="button" data-autofocus className="btn" onClick={settle}>
          Not now
        </button>
        <button type="button" className="btn btn-pri" onClick={onStart}>
          Start anyway
        </button>
      </div>
    </Dialog>
  );
}

// NOTE: mounted once in the shell, as the person can leave the page before forge answers.
export function StartAnywayDialog(): ReactNode {
  const ask: StartAsk | undefined = useStartAsk();
  if (!ask) return null;

  return <Question key={ask.id} ask={ask} />;
}
