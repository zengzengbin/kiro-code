import type { SlashCommand } from '@shared/types';

export interface SlashTriggerMatch {
  /** Index of the `/` character in the text */
  start: number;
  /** End index of the `/query` token (equals cursor position) */
  end: number;
  /** Query text after `/` (may be empty) */
  query: string;
  /** True when only whitespace precedes this `/` token (eligible for GUI built-in commands) */
  atStart: boolean;
}

/**
 * Detect an active `/query` trigger immediately before the textarea cursor.
 * Supports invoking multiple `/skill` commands in a single prompt (e.g. `/skill-a /skill-b ...`)
 * as well as typing `/` after leading whitespace or existing text, while avoiding false positives
 * inside URLs (`https://...`), paths (`src/foo`), or mid-word edits.
 */
export function findSlashTrigger(text: string, cursorPos: number): SlashTriggerMatch | null {
  const safeCursor = Math.max(0, Math.min(cursorPos, text.length));
  const after = text.slice(safeCursor);
  if (after.length > 0 && !/^\s/.test(after)) {
    return null;
  }

  const before = text.slice(0, safeCursor);
  const match = before.match(/(^|\s)\/([^\s/]*)$/);
  if (!match) return null;

  const prefixLen = match[1].length;
  const start = safeCursor - match[0].length + prefixLen;
  const query = match[2];
  const atStart = text.slice(0, start).trim().length === 0;

  return {
    start,
    end: safeCursor,
    query,
    atStart,
  };
}

/** Replace only the active `/query` token with `/<commandName> ` and return the new text and cursor index. */
export function applySlashTrigger(
  text: string,
  match: SlashTriggerMatch,
  commandName: string
): { text: string; cursor: number } {
  const before = text.slice(0, match.start);
  const after = text.slice(match.end);
  const hasTrailingSpace = after.length > 0 && /^[ \t]/.test(after);
  const inserted = `/${commandName}${hasTrailingSpace ? '' : ' '}`;
  const nextText = `${before}${inserted}${after}`;
  const cursor = before.length + inserted.length + (hasTrailingSpace ? 1 : 0);
  return { text: nextText, cursor };
}

/** Insert a `/` trigger at the cursor (adding a separating space when needed) to open the skill picker. */
export function insertSlashAtCursor(text: string, cursorPos: number): { text: string; cursor: number } {
  const safeCursor = Math.max(0, Math.min(cursorPos, text.length));
  const before = text.slice(0, safeCursor);
  const after = text.slice(safeCursor);
  const needsLeadingSpace = before.length > 0 && !/\s$/.test(before);
  const inserted = `${needsLeadingSpace ? ' ' : ''}/`;
  const nextText = `${before}${inserted}${after}`;
  const cursor = before.length + inserted.length;
  return { text: nextText, cursor };
}

const SOURCE_PRIORITY: Record<SlashCommand['source'], number> = {
  skill: 0,
  acp: 1,
  steering: 2,
  agent: 3,
  builtin: 4,
};

export function filterSlashCommands(
  commands: SlashCommand[],
  query: string | null,
  options?: { allowBuiltin?: boolean }
): SlashCommand[] {
  if (query === null) return [];
  const allowBuiltin = options?.allowBuiltin ?? true;
  const q = query.trim().toLowerCase();

  const matched = commands.filter((c) => {
    if (!allowBuiltin && c.source === 'builtin') return false;
    if (!q) return true;
    return c.name.toLowerCase().includes(q) || c.description.toLowerCase().includes(q);
  });

  return matched.sort((a, b) => {
    if (q) {
      const aName = a.name.toLowerCase();
      const bName = b.name.toLowerCase();
      const aExact = aName === q ? 0 : aName.startsWith(q) ? 1 : aName.includes(q) ? 2 : 3;
      const bExact = bName === q ? 0 : bName.startsWith(q) ? 1 : bName.includes(q) ? 2 : 3;
      if (aExact !== bExact) return aExact - bExact;
    }
    const pa = SOURCE_PRIORITY[a.source] ?? 9;
    const pb = SOURCE_PRIORITY[b.source] ?? 9;
    if (pa !== pb) return pa - pb;
    return a.name.localeCompare(b.name);
  });
}

/** Merge external draft injection (skill pill, @file mention, starter prompt) into current composer text. */
export function mergeDraftInjection(prev: string, injection: string): string {
  if (!prev.trim()) return injection;
  if (injection.startsWith('/') || injection.startsWith('@') || prev.trimStart().startsWith('/')) {
    const sep = /\s$/.test(prev) ? '' : ' ';
    return `${prev}${sep}${injection}`;
  }
  return injection;
}
