import nodemailer from 'nodemailer';
import { logger, emailDeliveryConfigured } from '@syncteam/server';

export function invitationTransport() {
  const smtp = process.env.SMTP_URL;
  const from = process.env.INVITE_FROM;
  const apiKey = process.env.BREVO_API_KEY;
  // HTTPS works on hosts that block outbound SMTP. Provider failures remain
  // failures so the existing encrypted account-mail outbox can retry them.
  if (apiKey && from) {
    const named = /^\s*(.*?)\s*<([^<>]+)>\s*$/.exec(from);
    const sender = named ? { name: named[1], email: named[2] } : { email: from };
    return async (email: string, subject: string, text: string) => {
      try {
        const response = await fetch('https://api.brevo.com/v3/smtp/email', {
          method: 'POST',
          headers: {
            'api-key': apiKey,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({ sender, to: [{ email }], subject, textContent: text }),
          signal: AbortSignal.timeout(15000),
          redirect: 'error',
        });
        await response.body?.cancel();
        if (response.status === 201) return 'sent' as const;
        logger.warn({ status: response.status }, 'HTTPS email provider did not accept message');
      } catch {
        logger.warn(
          'HTTPS email delivery failed; queued account messages remain available for retry',
        );
      }
      return 'failed' as const;
    };
  }
  const transport = emailDeliveryConfigured()
    ? nodemailer.createTransport({
        ...(smtp
          ? { url: smtp }
          : {
              host: process.env.SMTP_HOST,
              port: Number(process.env.SMTP_PORT ?? 465),
              secure: process.env.SMTP_SECURE !== '0',
              auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD },
            }),
        connectionTimeout: 15000,
        greetingTimeout: 10000,
        socketTimeout: 20000,
        requireTLS: process.env.NODE_ENV === 'production',
        tls: { minVersion: 'TLSv1.2', rejectUnauthorized: true },
      })
    : undefined;
  return async (email: string, subject: string, text: string) => {
    if (!transport || !from) return 'not-configured' as const;
    try {
      const info = await transport.sendMail({
        from,
        to: { name: '', address: email },
        subject,
        text,
      });
      return info.accepted.length ? ('sent' as const) : ('failed' as const);
    } catch (error: any) {
      // Do not log provider errors that may contain SMTP credentials or addresses.
      logger.warn(
        {
          smtpCode: /^E[A-Z_]{1,24}$/.test(error?.code ?? '') ? error.code : undefined,
          smtpStatus: Number.isInteger(error?.responseCode) ? error.responseCode : undefined,
          smtpCommand: /^[A-Z]{1,12}$/.test(String(error?.command ?? '').split(' ')[0])
            ? String(error.command).split(' ')[0]
            : undefined,
        },
        'Email delivery failed; queued account messages remain available for retry',
      );
      return 'failed' as const;
    }
  };
}

export function invitationMailer(origin: string) {
  const deliver = invitationTransport();
  const url = new URL('/dashboard', origin).href;
  return (email: string, title: string, sender: string, role: 'viewer' | 'editor') =>
    deliver(
      email,
      'You have a SyncTeam canvas invitation',
      `${sender} invited you to ${role === 'editor' ? 'edit' : 'view'} “${title}”.\n\nOpen ${url} and sign in or create an account with this email address. Accept the invitation from the Invitations menu.\n\nThis invitation expires in seven days.`,
    );
}
