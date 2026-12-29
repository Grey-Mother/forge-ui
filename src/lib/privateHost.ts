import { IPV4, PRIVATE_IPV4, PRIVATE_IPV6, PRIVATE_SUFFIXES } from './constants';

const isIpv6 = (host: string): boolean => host.startsWith('[');
const isBare = (host: string): boolean => !host.includes('.');

function isPrivateName(host: string): boolean {
  const isInside: boolean = PRIVATE_SUFFIXES.some((suffix) => host.endsWith(suffix));
  const isPrivate: boolean = isBare(host) || isInside;

  return isPrivate;
}

// NOTE: an address is judged by its range, and a name by how it ends.
function addressRange(host: string): RegExp | undefined {
  if (isIpv6(host)) return PRIVATE_IPV6;

  const range: RegExp | undefined = IPV4.test(host) ? PRIVATE_IPV4 : undefined;

  return range;
}

// NOTE: the agents reach a private address only with a network rule.
export function isPrivateHost(url: string): boolean {
  if (!URL.canParse(url)) return false;

  const host: string = new URL(url).hostname.replace(/\.$/, '');
  const pattern: RegExp | undefined = addressRange(host);
  const isPrivate: boolean = pattern ? pattern.test(host) : isPrivateName(host);

  return isPrivate;
}
