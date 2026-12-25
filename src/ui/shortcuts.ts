export const SHORTCUTS = [{ keys: 'Alt+N', label: 'Add', act: 'add' }, { keys: 'Alt+H', label: 'Home', act: 'home' }, { keys: 'Alt+P', label: 'Projects', act: 'projects' }, { keys: 'Alt+L', label: 'Library', act: 'library' }, { keys: 'Alt+I', label: 'Inbox', act: 'inbox' }, { keys: 'Alt+B', label: 'Backup and storage', act: 'data' }, { keys: '/', label: 'Search', act: 'search' }] as const;
/** Never acts while someone is typing, and leaves every browser shortcut alone. */
export function shortcutFor(e: Pick<KeyboardEvent, 'key' | 'code' | 'altKey' | 'ctrlKey' | 'metaKey' | 'target' | 'isComposing'>): (typeof SHORTCUTS)[number]['act'] | null {
  const el = e.target as HTMLElement | null; const typing = !!el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName ?? '') || el.isContentEditable); if (e.isComposing || e.ctrlKey || e.metaKey || typing) return null;
  if (!e.altKey) return e.key === '/' ? 'search' : null; const hit = SHORTCUTS.find((s) => s.keys.startsWith('Alt+') && e.code === `Key${s.keys.slice(4)}`); return hit?.act ?? null;
}
