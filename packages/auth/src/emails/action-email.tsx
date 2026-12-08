import { Button, Heading, Link, Text } from '@react-email/components';

import { EmailLayout } from './layout';
import { color, font } from './tokens';

/**
 * No account name: it is free text of any length, and the verification mail goes to an address nobody has confirmed yet.
 * The greeting is therefore the nameless one.
 */
export interface ActionEmailProps {
  /** The link the message is about. */
  url: string;
  logoUrl: string;
  expiresInMinutes: number;
}

interface ActionCopy {
  preview: string;
  heading: string;
  intro: string;
  /** A line of its own under the paragraph, for a value the sentence around it must not absorb. */
  detail?: string;
  button: string;
  ignore: string;
}

const paragraph = { margin: '0 0 16px', fontSize: 16, lineHeight: '24px', color: color.text } as const;

/**
 * Heading, one paragraph, an optional detail line, a primary button, the link as text and a note for the reader who did not ask. A link without
 * `expiresInMinutes` is a lasting one, to a page of the app.
 */
export function ActionEmail({
  url,
  logoUrl,
  expiresInMinutes,
  copy,
}: Omit<ActionEmailProps, 'expiresInMinutes'> & { expiresInMinutes?: number; copy: ActionCopy }) {
  return (
    <EmailLayout preview={copy.preview} logoUrl={logoUrl}>
      <Heading as="h1" style={{ margin: '0 0 16px', fontSize: 24, lineHeight: '30px', color: color.text }}>
        {copy.heading}
      </Heading>
      <Text style={paragraph}>Hi,</Text>
      <Text style={paragraph}>{copy.intro}</Text>
      {copy.detail && <Text style={{ ...paragraph, wordBreak: 'break-word' }}>{copy.detail}</Text>}
      {/* The class lets the plain-text rendering print the label only, since the link follows as text. */}
      <Button
        className="cta"
        href={url}
        style={{
          backgroundColor: color.accent,
          color: color.accentFg,
          fontSize: 16,
          fontWeight: 600,
          lineHeight: '24px',
          padding: '12px 24px',
          borderRadius: 8,
          textDecoration: 'none',
          display: 'inline-block',
        }}
      >
        {copy.button}
      </Button>
      <Text style={{ ...paragraph, margin: '24px 0 8px', fontSize: 14, lineHeight: '20px', color: color.textSubtle }}>
        If the button does not work, open this link.
        {expiresInMinutes === undefined ? '' : ` It expires in ${expiresInMinutes} minutes.`}
      </Text>
      <Text
        style={{ margin: '0 0 16px', fontSize: 13, lineHeight: '20px', fontFamily: font.mono, wordBreak: 'break-all' }}
      >
        <Link href={url} style={{ color: color.link }}>
          {url}
        </Link>
      </Text>
      <Text style={{ ...paragraph, margin: 0, fontSize: 14, lineHeight: '20px', color: color.textSubtle }}>
        {copy.ignore}
      </Text>
    </EmailLayout>
  );
}
