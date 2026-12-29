import { IPV4, PRIVATE_IPV4, PRIVATE_IPV6, PRIVATE_SUFFIXES } from './constants';

const isIpv6 = (host: string): boolean => host.startsWith('[');
const isBare = (host: string): boolean => !host.includes('.');

function isPrivateName(host: string): boolean {
  const isInside: boolean = PRIVATE_SUFFIXES.some((suffix) => host.endsWith(suffix));
  const isPrivate: boolean = isBare(host) || isInside;

  return isPrivate;
}

/** Whether the address looks like one the agents reach only with a network rule. */
export function isPrivateHost(url: string): boolean {
  if (!URL.canParse(url)) return false;

  const host: string = new URL(url).hostname.replace(/\.$/, '');
  if (isIpv6(host)) return PRIVATE_IPV6.test(host);
  if (IPV4.test(host)) return PRIVATE_IPV4.test(host);

  const isPrivate: boolean = isPrivateName(host);

  return isPrivate;
}
