export function emailVerificationRequired() {
  return process.env.REQUIRE_EMAIL_VERIFICATION !== '0';
}

export function emailDeliveryConfigured() {
  if (!process.env.INVITE_FROM) return false;
  if (process.env.BREVO_API_KEY) return true;
  if (process.env.SMTP_URL) {
    try {
      const url = new URL(process.env.SMTP_URL);
      return ['smtp:', 'smtps:'].includes(url.protocol) && !!url.hostname;
    } catch {
      return false;
    }
  }
  const port = Number(process.env.SMTP_PORT ?? 465);
  return !!(
    process.env.SMTP_HOST &&
    process.env.SMTP_USER &&
    process.env.SMTP_PASSWORD &&
    Number.isInteger(port) &&
    port > 0 &&
    port <= 65535
  );
}
