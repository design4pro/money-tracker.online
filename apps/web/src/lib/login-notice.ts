export interface LoginSearch {
  redirect?: string;
  /** Set by the email verification link once the address is confirmed. */
  verified?: string;
  /** Set after a successful password reset. */
  reset?: string;
  /** Better Auth error code the verification link was redirected with. */
  error?: string;
}

export interface LoginNotice {
  kind: 'success' | 'error';
  message: string;
}

/** The banner the sign-in page shows after the user returns from an emailed link, if any. */
export function loginNotice({ verified, reset, error }: LoginSearch): LoginNotice | null {
  if (error === 'TOKEN_EXPIRED') {
    return { kind: 'error', message: 'This verification link has expired. Sign in and we will send you a new one.' };
  }
  if (error) {
    return { kind: 'error', message: 'This verification link is not valid. Sign in and we will send you a new one.' };
  }
  if (verified === '1') {
    return { kind: 'success', message: 'Your email address is confirmed. Sign in to continue.' };
  }
  if (reset === '1') return { kind: 'success', message: 'Your password was changed. Sign in with the new one.' };
  return null;
}
