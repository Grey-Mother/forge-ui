export function askClaude(
  comment: unknown,
  options: { cwd: string; signal: AbortSignal },
): Promise<string>;
