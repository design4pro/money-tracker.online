/** Only same-site paths are valid post-login targets; anything else would be an open redirect. */
export function safeRedirectPath(target: unknown): string {
  return typeof target === 'string' && target.startsWith('/') && !target.startsWith('//') && !target.includes('\\')
    ? target
    : '/accounts';
}
