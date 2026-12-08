import { describe, expect, it } from 'vitest';

import { renderPasskeyAdded, renderResetPassword, renderVerifyEmail } from '../src/emails/render';

const props = {
  name: 'Ada <b>',
  url: 'https://app.example.com/api/auth/verify-email?token=abc&callbackURL=%2Flogin',
  logoUrl: 'https://app.example.com/brand/email-mark.png',
  expiresInMinutes: 60,
};

describe('email templates', () => {
  it.each([
    ['verification', renderVerifyEmail, 'Verify your email address', 'Verify email'],
    ['password reset', renderResetPassword, 'Reset your password', 'Choose a new password'],
  ])('renders the %s mail as HTML and as text', async (_name, render, subject, button) => {
    const mail = await render(props);
    expect(mail.subject).toBe(subject);

    // HTML: document language, light-only scheme, brand mark with alt text, a button to the link.
    expect(mail.html).toContain('lang="en"');
    expect(mail.html).toContain('light only');
    expect(mail.html).toContain(`src="${props.logoUrl}"`);
    expect(mail.html).toContain('alt="money-tracker.online"');
    expect(mail.html).toContain(button);
    expect(mail.html).toContain(
      'href="https://app.example.com/api/auth/verify-email?token=abc&amp;callbackURL=%2Flogin"',
    );
    expect(mail.html).toContain('#e56a07');
    expect(mail.html).not.toContain('<script');

    // Text: the link exactly once, the lifetime, no markup.
    expect(mail.text.split(props.url).length - 1).toBe(1);
    expect(mail.text).toContain('expires in 60 minutes');
    expect(mail.text).toContain(button);
    expect(mail.text).not.toMatch(/<\/?(html|body|p|a|h1|table|td)[ >]/);
    expect(mail.text).not.toContain('RESET YOUR');
  });

  it('escapes the display name instead of injecting markup', async () => {
    const mail = await renderVerifyEmail(props);
    expect(mail.html).toContain('Ada &lt;b&gt;');
    expect(mail.html).not.toContain('Ada <b>');
  });

  it('greets without a name when there is none', async () => {
    const mail = await renderResetPassword({ ...props, name: undefined });
    expect(mail.text).toContain('Hi,');
  });
});

describe('the added-passkey mail', () => {
  const added = {
    name: 'Ada',
    passkeyName: 'Chrome on <Mac>',
    addedAt: new Date('2026-12-08T23:30:00Z'),
    url: 'https://app.example.com/settings/sign-in',
    logoUrl: props.logoUrl,
  };

  it('names the passkey and the time, says what to do and links to the Sign-in page', async () => {
    const mail = await renderPasskeyAdded(added);
    expect(mail.subject).toBe('A passkey was added to your account');
    expect(mail.html).toContain('Chrome on &lt;Mac&gt;');
    expect(mail.html).toContain(`href="${added.url}"`);

    const text = mail.text.replaceAll('\n', ' ');
    expect(text).toContain('Chrome on <Mac>');
    expect(text).toContain('December 8, 2026 at 11:30 PM UTC');
    expect(text).toContain('If you did not add it, remove it on the Sign-in page and reset your password.');
    expect(text.split(added.url).length - 1).toBe(1);
    expect(text).not.toContain('expires');
  });
});
