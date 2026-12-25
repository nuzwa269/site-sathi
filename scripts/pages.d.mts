export interface SiteInfo { seller: string; contact: string; host: string; updated: string; days: number }
export function pages(info: SiteInfo): Record<string, string>;
