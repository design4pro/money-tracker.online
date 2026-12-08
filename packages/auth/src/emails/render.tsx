import { render } from '@react-email/render';
import type { ReactElement } from 'react';

import type { ActionEmailProps } from './action-email';
import { PasskeyAdded, passkeyAddedSubject, type PasskeyAddedProps } from './templates/passkey-added';
import { ResetPassword, resetPasswordSubject } from './templates/reset-password';
import { VerifyEmail, verifyEmailSubject } from './templates/verify-email';

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

/** The button label alone: the link follows as plain text, so printing it twice would only add noise. */
const plainText = {
  htmlToTextOptions: {
    selectors: [
      { selector: 'h1', format: 'heading', options: { uppercase: false } },
      { selector: 'a.cta', format: 'inline', options: { ignoreHref: true } },
    ],
  },
};

async function renderEmail(subject: string, element: ReactElement): Promise<RenderedEmail> {
  const [html, text] = await Promise.all([render(element), render(element, { plainText: true, ...plainText })]);
  return { subject, html, text };
}

export const renderVerifyEmail = (props: ActionEmailProps) =>
  renderEmail(verifyEmailSubject, <VerifyEmail {...props} />);

export const renderResetPassword = (props: ActionEmailProps) =>
  renderEmail(resetPasswordSubject, <ResetPassword {...props} />);

export const renderPasskeyAdded = (props: PasskeyAddedProps) =>
  renderEmail(passkeyAddedSubject, <PasskeyAdded {...props} />);
