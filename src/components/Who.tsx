import { useNameOf } from '../api/queries';
import { Avatar } from './ui';

/** Who did something, by the name they go by; their email shows on hover. */
export function Who({ email, size = 20 }: { email: string; size?: number }) {
  const name: string = useNameOf()(email);
  return (
    <span title={email} className="flex items-center gap-1.5">
      <Avatar name={email} label={name} size={size} />
      <span className="min-w-0 [overflow-wrap:anywhere]">{name}</span>
    </span>
  );
}
