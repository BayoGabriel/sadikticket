import nodemailer from 'nodemailer';
import { env } from '@/lib/env';
import { connectDb } from '@/lib/db';
import { EmailLogModel } from '@/models/emailLog';

const transporter = nodemailer.createTransport({
  host: env.SMTP_HOST,
  port: env.SMTP_PORT,
  secure: env.SMTP_PORT === 465,
  auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
});

// nodemailer accepts richer attachment shapes — this is all we send.
type EmailAttachment = {
  filename: string;
  content: Buffer;
  cid?: string;
  contentType?: string;
};

function textToHtml(text: string) {
  return text
    .split(/\n{2,}/)
    .map((p) => `<p>${p.replace(/\n/g, '<br/>')}</p>`)
    .join('');
}

export const emailService = {
  // Generic send — every email through the system is logged to EmailLog.
  async send(params: {
    to: string;
    subject: string;
    text?: string;
    html?: string;
    template?: string;
    meta?: Record<string, unknown>;
    attachments?: EmailAttachment[];
  }) {
    const html = params.html ?? textToHtml(params.text ?? '');
    const logEntry = {
      to: params.to,
      subject: params.subject,
      template: params.template,
      body: params.text ?? params.html ?? '',
      meta: params.meta,
    };

    if (!env.SMTP_HOST) {
      await EmailLogModel.create({ ...logEntry, status: 'FAILED', error: 'SMTP not configured' }).catch(() => {});
      return { queued: false, failed: true } as const;
    }

    try {
      const info = await transporter.sendMail({
        from: env.EMAIL_FROM,
        to: params.to,
        subject: params.subject,
        html,
        attachments: params.attachments,
      });
      await EmailLogModel.create({ ...logEntry, status: 'SENT' }).catch(() => {});
      return info;
    } catch (e) {
      await EmailLogModel.create({
        ...logEntry,
        status: 'FAILED',
        error: (e as Error).message,
      }).catch(() => {});
      throw e;
    }
  },

  // Legacy name used by the ticket flow — kept for compatibility.
  async sendTicketEmail(params: {
    to: string;
    subject: string;
    html: string;
    attachments?: EmailAttachment[];
    meta?: Record<string, unknown>;
  }) {
    return this.send({ ...params, template: 'ticket-confirmation' });
  },

  async resend(logId: string) {
    await connectDb();
    const { EmailLogModel: Log } = await import('@/models/emailLog');
    const log = await Log.findById(logId).lean<{
      to: string;
      subject: string;
      body?: string;
      template?: string;
      meta?: { ticketId?: string };
    } | null>();
    if (!log) throw new Error('Email not found');

    // Ticket emails carry a QR attachment the stored body can't replay —
    // regenerate the full email from the ticket instead.
    if (log.template === 'ticket-confirmation' && log.meta?.ticketId) {
      const { ticketEmailService } = await import('@/services/ticketEmailService');
      return ticketEmailService.resendTicket(log.meta.ticketId);
    }

    const looksHtml = log.body?.trimStart().startsWith('<');
    return this.send({
      to: log.to,
      subject: log.subject,
      html: looksHtml ? log.body : undefined,
      text: looksHtml ? undefined : log.body || ' ',
      template: log.template,
    });
  },
};
