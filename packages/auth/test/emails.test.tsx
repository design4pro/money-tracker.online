import { describe, expect, it } from 'vitest';

import { renderResetPassword, renderVerifyEmail } from '../src/emails/render';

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
