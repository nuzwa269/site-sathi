export const SCOPE: string;
export function seal(value: unknown, secret: string): string;
export function unseal(text: string, secret: string): { t?: string; state?: string } | null;
export function handle(request: Request, env?: Record<string, string | undefined>, net?: typeof fetch): Promise<Response>;
