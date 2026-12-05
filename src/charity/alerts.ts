/**
 * Alert delivery. Nothing is sent unless a provider key exists.
 * Resend is the intended email slot. Web push is not registered in this build.
 */

export type AlertChannel = 'email' | 'web_push';
export type AlertPlan = 'free_digest' | 'pro_instant';

export interface AlertMessage {
  to: string;
  subject: string;
  body: string;
  channel: AlertChannel;
  plan: AlertPlan;
}

export type AlertResult = 'not_configured' | 'rate_limited' | 'unsubscribed' | 'sent';

const sentAt: number[] = [];

export async function deliverAlert(message: AlertMessage, opts: { unsubscribed: boolean }): Promise<AlertResult> {
  if (opts.unsubscribed) return 'unsubscribed';
  const hourAgo = Date.now() - 3600_000;
  const recent = sentAt.filter((stamp) => stamp > hourAgo);
  if (recent.length >= 20) return 'rate_limited';
  const key = import.meta.env.VITE_RESEND_API_KEY as string | undefined;
  if (!key) return 'not_configured';
  sentAt.push(Date.now());
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: 'Marginn <alerts@example.com>',
      to: message.to,
      subject: message.subject,
      text: message.body,
    }),
  });
  return response.ok ? 'sent' : 'not_configured';
}

export function alertPlanLabel(pro: boolean): string {
  return pro
    ? 'Reseller Pro is £3.99/month and is not billed yet. Instant alerts are the intended behaviour. None are sent without a provider key.'
    : 'Free account: a daily digest is the intended behaviour. None are sent without a provider key.';
}
