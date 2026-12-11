/**
 * What every notice about a change to how an account is signed in to needs. No account name: whoever holds a session can
 * rewrite it, and these mails warn the owner about such a session.
 */
export interface SecurityNoticeProps {
  /** When it happened. */
  at: Date;
  /** The web app's Sign-in page. */
  url: string;
  logoUrl: string;
}
