"use client";

import { useState } from "react";
import { ConfirmDialog } from "@/components/admin/ui/Modal";
import { useToast } from "@/components/admin/ui/Toast";

// "Resend tickets" on an event's attendee list — re-emails every guest on a
// paid order for this event with their ticket code + QR attached.
export function ResendTicketsButton({ eventId }: { eventId: string }) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const run = async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/v1/admin/emails/actions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "resend-all-tickets", eventId }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error();
      const r = data.data as { sent: number; failed: number; total: number };
      toast(
        r.total === 0
          ? "No tickets to resend."
          : `Re-sent ${r.sent} of ${r.total} ticket emails${r.failed ? ` — ${r.failed} failed` : ""}.`,
      );
      setOpen(false);
    } catch {
      toast("Couldn't resend — try again.", { error: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="a-btn a-btn-ghost a-btn-sm">
        Resend tickets
      </button>
      <ConfirmDialog
        open={open}
        onClose={() => setOpen(false)}
        onConfirm={() => void run()}
        title="Resend tickets for this event?"
        body="Everyone on this list gets a fresh ticket email — ticket code and QR code attached."
        confirmLabel="Send to everyone"
        loading={busy}
      />
    </>
  );
}
