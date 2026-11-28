import { Types } from "mongoose";
import { TicketModel, type Ticket } from "@/models/ticket";
import { OrderModel } from "@/models/order";
import { EventModel, type Event } from "@/models/event";
import { TicketTypeModel, type TicketType } from "@/models/ticketType";
import { emailService } from "./emailService";
import { qrCodeService } from "./qrCodeService";
import { ticketPdfService } from "./ticketPdfService";
import { env } from "@/lib/env";
import { connectDb } from "@/lib/db";
import { formatEventDate, formatEventTime } from "@/lib/format";

function ticketVerifyUrl(token: string) {
  return `${env.APP_URL}/ticket/verify/${token}`;
}

function ticketEmailHtml(params: {
  eventName: string;
  venueName?: string;
  startsAt: Date;
  holderName: string;
  ticketType: string;
  ticketCode: string;
  qrCid: string;
}) {
  const when = `${formatEventDate(params.startsAt)} · ${formatEventTime(params.startsAt)}`;
  return `
  <div style="font-family:Arial,Helvetica,sans-serif;max-width:640px;margin:0 auto;color:#111">
    <h2>Your ticket for ${params.eventName}</h2>
    <p><strong>When:</strong> ${when} (WAT)</p>
    ${params.venueName ? `<p><strong>Where:</strong> ${params.venueName}</p>` : ""}
    <p><strong>Ticket holder:</strong> ${params.holderName}</p>
    <p><strong>Type:</strong> ${params.ticketType}</p>
    <p><strong>Ticket code:</strong> ${params.ticketCode}</p>
    <p><img src="cid:${params.qrCid}" alt="QR Code" style="width:200px;height:200px" /></p>
    <p>Your ticket is also attached as a PDF — it always shows, even if your email app hides images.</p>
    <p>Show this QR — or give the ticket code — at the entrance. Keep this email safe.</p>
  </div>`;
}

type LeanTicket = Ticket & { _id: Types.ObjectId };

// Sends one ticket's email: QR PNG attached inline (cid — data: URIs get
// stripped by Gmail et al), ticket code in the body. Returns true on send.
async function deliver(t: LeanTicket, event: Event | null, ticketTypeName: string) {
  const qrCid = `ticket-qr-${t.ticketCode}`;
  const qrPng = await qrCodeService.toBuffer(ticketVerifyUrl(t.qrToken));
  const when = `${formatEventDate(event?.startsAt ?? new Date())} · ${formatEventTime(event?.startsAt ?? new Date())}`;
  const pdf = await ticketPdfService.build({
    eventName: event?.name ?? "Your Event",
    when,
    venueName: event?.venueName ?? undefined,
    holderName: t.holderName,
    ticketType: ticketTypeName,
    ticketCode: t.ticketCode,
    qrPng,
  });
  const html = ticketEmailHtml({
    eventName: event?.name ?? "Your Event",
    venueName: event?.venueName ?? undefined,
    startsAt: event?.startsAt ?? new Date(),
    holderName: t.holderName,
    ticketType: ticketTypeName,
    ticketCode: t.ticketCode,
    qrCid,
  });

  try {
    const res = await emailService.sendTicketEmail({
      to: t.holderEmail,
      subject: `Your ticket for ${event?.name ?? "event"}`,
      html,
      attachments: [
        {
          filename: `ticket-${t.ticketCode}.pdf`,
          content: pdf,
          contentType: "application/pdf",
        },
        {
          filename: `ticket-${t.ticketCode}.png`,
          content: qrPng,
          cid: qrCid,
          contentType: "image/png",
        },
      ],
      meta: { orderId: String(t.orderId), ticketId: String(t._id) },
    });
    // emailService returns { failed: true } instead of throwing when
    // SMTP isn't configured — don't stamp SENT on a send that never
    // happened, or it's skipped forever.
    if (res && typeof res === "object" && "failed" in res && res.failed) {
      throw new Error("SMTP not configured");
    }
    await TicketModel.updateOne(
      { _id: t._id },
      { $set: { emailStatus: "SENT", emailedAt: new Date() } },
    );
    return true;
  } catch {
    await TicketModel.updateOne(
      { _id: t._id },
      { $set: { emailStatus: "FAILED" } },
    );
    return false;
  }
}

export const ticketEmailService = {
  async sendAllForOrder(orderId: string, opts?: { force?: boolean }) {
    await connectDb();
    const tickets = await TicketModel.find({
      orderId,
      ...(opts?.force ? {} : { emailStatus: { $ne: "SENT" } }),
    }).lean<LeanTicket[]>();
    if (tickets.length === 0) return { sent: 0 };

    const event = await EventModel.findById(
      tickets[0].eventId,
    ).lean<Event | null>();
    const types = await TicketTypeModel.find({
      _id: { $in: tickets.map((t) => t.ticketTypeId) },
    }).lean<TicketType[]>();

    let sent = 0;
    for (const t of tickets) {
      const type = types.find((x) => String(x._id) === String(t.ticketTypeId));
      if (await deliver(t, event, type?.name ?? "Ticket")) sent += 1;
    }

    return { sent };
  },

  // Rebuild + resend one ticket's email (used by the email-log Resend button).
  async resendTicket(ticketId: string) {
    await connectDb();
    const ticket = await TicketModel.findById(ticketId).lean<LeanTicket | null>();
    if (!ticket) throw new Error("Ticket not found");
    const [event, type] = await Promise.all([
      EventModel.findById(ticket.eventId).lean<Event | null>(),
      TicketTypeModel.findById(ticket.ticketTypeId).lean<TicketType | null>(),
    ]);
    const sent = await deliver(ticket, event, type?.name ?? "Ticket");
    return { sent: sent ? 1 : 0 };
  },

  // Bulk resend — every non-void ticket on paid orders, optionally one event.
  async resendAll(opts?: { eventId?: string }) {
    await connectDb();
    const tickets = await TicketModel.find({
      status: { $ne: "VOID" },
      ...(opts?.eventId ? { eventId: new Types.ObjectId(opts.eventId) } : {}),
    }).lean<LeanTicket[]>();
    if (tickets.length === 0) return { sent: 0, failed: 0, total: 0 };

    const orders = await OrderModel.find({
      _id: { $in: [...new Set(tickets.map((t) => String(t.orderId)))] },
      status: "PAID",
    })
      .select("_id")
      .lean<{ _id: Types.ObjectId }[]>();
    const paidOrders = new Set(orders.map((o) => String(o._id)));
    const eligible = tickets.filter((t) => paidOrders.has(String(t.orderId)));
    if (eligible.length === 0) return { sent: 0, failed: 0, total: 0 };

    const [events, types] = await Promise.all([
      EventModel.find({
        _id: { $in: [...new Set(eligible.map((t) => String(t.eventId)))] },
      }).lean<Event[]>(),
      TicketTypeModel.find({
        _id: { $in: [...new Set(eligible.map((t) => String(t.ticketTypeId)))] },
      }).lean<TicketType[]>(),
    ]);

    let sent = 0;
    let failed = 0;
    for (const t of eligible) {
      const event = events.find((e) => String(e._id) === String(t.eventId)) ?? null;
      const type = types.find((x) => String(x._id) === String(t.ticketTypeId));
      if (await deliver(t, event, type?.name ?? "Ticket")) sent += 1;
      else failed += 1;
    }

    return { sent, failed, total: eligible.length };
  },
};
