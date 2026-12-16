// Browsers have crypto.randomUUID only over HTTPS and on localhost. A UI served from a pod over
// plain HTTP needs it too: every request to forge carries a new X-Request-Id.
type Uuid = ReturnType<Crypto['randomUUID']>;

export function randomUUID(): Uuid {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  // Version 4, variant 8.
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20)}`;
}

crypto.randomUUID ??= randomUUID;
