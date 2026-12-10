import { Suspense, useState } from 'react';
import { PlanDialog } from './PlanDialog';
import { TicketDialog, type TicketDialogTarget } from './TicketDialog';

/** The ticket form and the plan reader, for any page that opens them. Render `dialogs` once. */
export function useTicketDialogs() {
  const [ticket, setTicket] = useState<TicketDialogTarget | null>(null);
  const [planId, setPlanId] = useState<string | null>(null);
  // Their own boundary, so a dialog that still needs data never blanks the page behind it.
  const dialogs = (
    <Suspense>
      {ticket && (
        <TicketDialog target={ticket} onClose={() => setTicket(null)} onOpenPlan={setPlanId} />
      )}
      {planId && <PlanDialog ticketId={planId} onClose={() => setPlanId(null)} />}
    </Suspense>
  );
  return { openTicket: setTicket, openPlan: setPlanId, isOpen: !!ticket || !!planId, dialogs };
}
