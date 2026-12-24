import type { AiCredential, AiProvider, User } from '../api/types';
import { useRemoveAiCredential } from '../api/queries';
import { TwoClickButton } from './TwoClickButton';
import { nameOf } from '../lib/people';
import type { ReactNode } from 'react';
import { toast } from '../lib/toast';

const PLAN_NAME: Record<AiProvider, string> = { claude: 'Claude plan' };

/** That a person gave forge the token of an AI plan, and the way for an admin to remove it. */
export function PersonPlan({
  user,
  plan,
  onRemoved,
}: {
  user: User;
  plan: AiCredential;
  onRemoved: () => void;
}): ReactNode {
  const remove: ReturnType<typeof useRemoveAiCredential> = useRemoveAiCredential();
  const name: string = PLAN_NAME[plan.provider];
  const confirm = (): void =>
    remove.mutate(
      { provider: plan.provider, userId: user.id },
      {
        onSuccess: () => {
          toast(`The ${name} of ${nameOf(user)} was removed.`);
          onRemoved();
        },
        onError: (error) => toast(error.message),
      },
    );

  return (
    <div className="mt-1 flex flex-wrap items-center gap-2">
      <span className="text-muted text-caption font-normal">{name}</span>
      <TwoClickButton
        verb="Remove plan"
        what={`of ${nameOf(user)}`}
        busy={remove.isPending}
        onConfirm={confirm}
      />
    </div>
  );
}
