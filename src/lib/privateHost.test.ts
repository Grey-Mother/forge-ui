import { isPrivateHost } from './privateHost';
import { describe, expect, it } from 'vitest';

describe('isPrivateHost', () => {
  it.each([
    { url: 'https://10.0.0.5/mcp', isPrivate: true },
    { url: 'https://172.31.0.1/mcp', isPrivate: true },
    { url: 'https://192.168.1.1:8443', isPrivate: true },
    { url: 'https://100.64.0.1', isPrivate: true },
    { url: 'https://127.1/mcp', isPrivate: true },
    { url: 'https://[::1]/mcp', isPrivate: true },
    { url: 'https://[fd12::1]/mcp', isPrivate: true },
    { url: 'https://localhost/mcp', isPrivate: true },
    { url: 'https://docs/mcp', isPrivate: true },
    { url: 'https://docs.svc/mcp', isPrivate: true },
    { url: 'https://docs.tools.svc.cluster.local./mcp', isPrivate: true },
    { url: 'https://wiki.acme.internal', isPrivate: true },
    { url: 'https://mcp.acme.example/mcp', isPrivate: false },
    { url: 'https://10.example.com', isPrivate: false },
    { url: 'https://172.32.0.1', isPrivate: false },
    { url: 'https://8.8.8.8', isPrivate: false },
    { url: 'https://[2606:4700::1111]', isPrivate: false },
    { url: 'not a url', isPrivate: false },
  ])('says $url is private: $isPrivate', ({ url, isPrivate }) => {
    expect(isPrivateHost(url)).toBe(isPrivate);
  });
});
