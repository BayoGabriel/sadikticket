import Link from "next/link";
import { connectDb } from "@/lib/db";
import { TicketModel, type Ticket } from "@/models/ticket";
import { OrderModel } from "@/models/order";
import { EventModel, type Event } from "@/models/event";
import { TicketTypeModel } from "@/models/ticketType";
import { formatEventDate, formatEventTime } from "@/lib/format";

export const dynamic = "force-dynamic";

// What the QR in a ticket email points at — anyone can verify a ticket is
// real; only the door's scanner (which checks the same token) can check in.
export default async function VerifyTicketPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  await connectDb();

  const ticket = await TicketModel.findOne({
    $or: [{ qrToken: token }, { ticketCode: token.toUpperCase() }],
  }).lean<Ticket | null>();

  const [event, order, type] = ticket
    ? await Promise.all([
        EventModel.findById(ticket.eventId).lean<Event | null>(),
        OrderModel.findById(ticket.orderId).lean<{ status: string } | null>(),
        TicketTypeModel.findById(ticket.ticketTypeId).lean<{ name: string } | null>(),
      ])
    : [null, null, null];

  const valid =
    !!ticket &&
    ticket.status !== "VOID" &&
    order?.status === "PAID";

  return (
    <main className="min-h-screen bg-(--surface-muted) grid place-items-center px-4 py-12">
      <div className="w-full max-w-md rounded-3xl bg-white border border-(--border) p-8 text-center shadow-sm">
        <div className="text-xs font-medium tracking-wide text-(--brand-primary)">
          SERENART · TICKET CHECK
        </div>

        {!ticket ? (
          <>
            <div className="mt-6 text-5xl">✕</div>
            <h1 className="mt-3 text-xl font-semibold">Ticket not found</h1>
            <p className="mt-2 text-sm text-(--text-muted)">
              This code doesn&apos;t match any ticket. Check the link or typed
              code and try again.
            </p>
          </>
        ) : (
          <>
            <div
              className={`mx-auto mt-6 grid size-16 place-items-center rounded-full text-3xl text-white ${
                valid ? "bg-[#003118]" : "bg-[#b3261e]"
              }`}
            >
              {valid ? "✓" : "✕"}
            </div>
            <h1 className="mt-4 text-xl font-semibold">
              {valid
                ? ticket.status === "CHECKED_IN"
                  ? "Already checked in"
                  : "Valid ticket"
                : "Not valid for entry"}
            </h1>
            <p className="mt-2 text-sm text-(--text-muted)">
              {order?.status !== "PAID"
                ? "The order behind this ticket isn't paid."
                : ticket.status === "VOID"
                  ? "This ticket was refunded or cancelled."
                  : ticket.status === "CHECKED_IN"
                    ? "This guest was already let in."
                    : "Show this at the door."}
            </p>

            <dl className="mt-6 space-y-3 rounded-2xl bg-(--surface-muted) p-4 text-left text-sm">
              {event && (
                <>
                  <div>
                    <dt className="text-(--text-muted)">Event</dt>
                    <dd className="font-medium">{event.name}</dd>
                  </div>
                  <div>
                    <dt className="text-(--text-muted)">When</dt>
                    <dd className="font-medium">
                      {formatEventDate(event.startsAt)} ·{" "}
                      {formatEventTime(event.startsAt)}
                    </dd>
                  </div>
                </>
              )}
              <div>
                <dt className="text-(--text-muted)">Ticket holder</dt>
                <dd className="font-medium">{ticket.holderName}</dd>
              </div>
              <div>
                <dt className="text-(--text-muted)">Type</dt>
                <dd className="font-medium">{type?.name ?? "Ticket"}</dd>
              </div>
              <div>
                <dt className="text-(--text-muted)">Ticket code</dt>
                <dd className="font-mono font-medium">{ticket.ticketCode}</dd>
              </div>
            </dl>
          </>
        )}

        <Link
          href="/"
          className="mt-6 inline-block text-sm font-medium text-(--brand-primary) underline underline-offset-4"
        >
          Back to SerenArt
        </Link>
      </div>
    </main>
  );
}
