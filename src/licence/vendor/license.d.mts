export interface Licence { prefix: string; licence_id: string; plan: string; bind: string; issued_on: string; expires_on: string; customer: string; machine_code: string; domain: string; edition: string }
export interface KeyState { valid: boolean; reason: string; days_left: number; licence: Licence | null }
export function checkKey(key: string, o: { prefix: string; publicKey: string; machineCode?: string; domain?: string; today?: string }): Promise<KeyState>;
export function machineCodeFrom(prefix: string, ...parts: string[]): Promise<string>;
export function normalizeMachineCode(s: string): string | null;
