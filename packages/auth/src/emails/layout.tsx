import { Body, Container, Head, Hr, Html, Img, Preview, Section, Text } from '@react-email/components';
import type { ReactNode } from 'react';

import { color, font } from './tokens';

export interface EmailLayoutProps {
  /** Text some clients show next to the subject in the inbox list. */
  preview: string;
  /** Absolute URL of the mark (PNG: Gmail and Outlook do not render SVG). */
  logoUrl: string;
  children: ReactNode;
}

/** Shared frame of every message: brand mark, a card for the content and a footer. */
export function EmailLayout({ preview, logoUrl, children }: EmailLayoutProps) {
  return (
    <Html lang="en">
      <Head>
        {/* Keeps clients from inverting the palette, which was only checked for contrast on the light theme. */}
        <meta name="color-scheme" content="light only" />
        <meta name="supported-color-schemes" content="light only" />
      </Head>
      <Preview>{preview}</Preview>
      <Body style={{ margin: 0, padding: '24px 12px', backgroundColor: color.recessed, fontFamily: font.sans }}>
        <Container style={{ maxWidth: 520, margin: '0 auto' }}>
          <Section style={{ padding: '0 0 16px' }}>
            <Img src={logoUrl} width="40" height="40" alt="money-tracker.online" style={{ borderRadius: 8 }} />
          </Section>
          <Section
            style={{
              backgroundColor: color.base,
              border: `1px solid ${color.hairline}`,
              borderRadius: 8,
              padding: '24px',
            }}
          >
            {children}
          </Section>
          <Hr style={{ borderColor: color.hairline, margin: '24px 0 12px' }} />
          <Text style={{ margin: 0, fontSize: 12, lineHeight: '18px', color: color.textSubtle }}>
            money-tracker.online, an open-source budget tracker. You are receiving this message because this address was
            used on money-tracker.online.
          </Text>
        </Container>
      </Body>
    </Html>
  );
}
