import { Resend } from "resend";

/**
 * Transactional email delivery through Resend.
 *
 * From/reply-to default to the production addresses but can be overridden by env
 * (`EMAIL_FROM`, `EMAIL_REPLY_TO`). Missing key or a Resend rejection throws
 * `EmailDeliveryError`; the auth route logs it and answers with a generic failure.
 */
export const DEFAULT_EMAIL_FROM = "Masroof <no-reply@send.masroof-ai.com>";
export const DEFAULT_EMAIL_REPLY_TO = "support@masroof-ai.com";

export type OutgoingEmail = {
  to: string;
  subject: string;
  html: string;
  text: string;
};

export type EmailSender = (message: OutgoingEmail) => Promise<void>;

export class EmailDeliveryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EmailDeliveryError";
  }
}

export function resendSender(env: NodeJS.ProcessEnv = process.env): EmailSender {
  return async (message) => {
    const apiKey = env.RESEND_API_KEY?.trim();
    if (!apiKey) throw new EmailDeliveryError("RESEND_API_KEY is not configured");
    const from = env.EMAIL_FROM?.trim() || DEFAULT_EMAIL_FROM;
    const replyTo = env.EMAIL_REPLY_TO?.trim() || DEFAULT_EMAIL_REPLY_TO;
    const resend = new Resend(apiKey);
    const { data, error } = await resend.emails.send({
      from,
      to: message.to,
      replyTo,
      subject: message.subject,
      html: message.html,
      text: message.text,
    });
    if (error) {
      throw new EmailDeliveryError(error.message || "Resend rejected the email");
    }
    if (!data?.id) throw new EmailDeliveryError("Resend returned no email id");
  };
}
