export type ExternalUrlKind = 'web' | 'mailto' | 'file' | 'unsupported';

/**
 * Classify a link URL into safe external handling buckets.
 * Rejects javascript:, data:, vbscript:, etc. so untrusted Markdown cannot execute scripts or hijack the app window.
 */
export function classifyExternalUrl(rawUrl: string | null | undefined): ExternalUrlKind {
  if (!rawUrl || typeof rawUrl !== 'string') return 'unsupported';
  const trimmed = rawUrl.trim();
  if (!trimmed) return 'unsupported';
  try {
    const parsed = new URL(trimmed);
    const proto = parsed.protocol.toLowerCase();
    if (proto === 'http:' || proto === 'https:') return 'web';
    if (proto === 'mailto:') return 'mailto';
    if (proto === 'file:') return 'file';
    return 'unsupported';
  } catch {
    return 'unsupported';
  }
}

export function isOpenableExternalUrl(rawUrl: string | null | undefined): boolean {
  const kind = classifyExternalUrl(rawUrl);
  return kind === 'web' || kind === 'mailto' || kind === 'file';
}
