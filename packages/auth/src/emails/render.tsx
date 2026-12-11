import { render } from '@react-email/render';
import type { ReactElement } from 'react';

import type { ActionEmailProps } from './action-email';
import type { SecurityNoticeProps } from './security-notice';
import { PasskeyAdded, passkeyAddedSubject, type PasskeyAddedProps } from './templates/passkey-added';
import { PasswordChanged, passwordChangedSubject } from './templates/password-changed';
import { PasswordSet, passwordSetSubject } from './templates/password-set';
import {
  ProviderConnected,
  providerConnectedSubject,
  type ProviderConnectedProps,
} from './templates/provider-connected';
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

export const renderPasswordChanged = (props: SecurityNoticeProps) =>
  renderEmail(passwordChangedSubject, <PasswordChanged {...props} />);

export const renderPasswordSet = (props: SecurityNoticeProps) =>
  renderEmail(passwordSetSubject, <PasswordSet {...props} />);

export const renderProviderConnected = (props: ProviderConnectedProps) =>
  renderEmail(providerConnectedSubject(props.provider), <ProviderConnected {...props} />);
