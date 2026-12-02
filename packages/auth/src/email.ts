export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  /** Rich version; clients that cannot show it fall back to `text`. */
  html?: string;
}

/** Delivers a message; implementations throw when the provider refuses it. */
export interface EmailSender {
  send(message: EmailMessage): Promise<void>;
}

const RESEND_URL = 'https://api.resend.com/emails';

/** Sends through Resend's HTTP API. `from` must be an address on a domain verified in Resend. */
export function createResendSender(config: { apiKey: string; from: string; fetch?: typeof fetch }): EmailSender {
  const doFetch = config.fetch ?? fetch;
  return {
    async send({ to, subject, text, html }) {
      const res = await doFetch(RESEND_URL, {
        method: 'POST',
        headers: { authorization: `Bearer ${config.apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({ from: config.from, to: [to], subject, text, html }),
      });
      // The body can echo the recipient, so only the status is reported.
      if (!res.ok) throw new Error(`Resend rejected the message (${res.status})`);
    },
  };
}

/** Sender for an environment configured with a Resend key, or `undefined` so email features stay off. */
export function senderFromEnv(env: { RESEND_API_KEY?: string; EMAIL_FROM?: string }): EmailSender | undefined {
  return env.RESEND_API_KEY && env.EMAIL_FROM
    ? createResendSender({ apiKey: env.RESEND_API_KEY, from: env.EMAIL_FROM })
    : undefined;
}
