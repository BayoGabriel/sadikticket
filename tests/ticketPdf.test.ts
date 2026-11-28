import { describe, it, expect } from "vitest";
import { ticketPdfService } from "@/services/ticketPdfService";
import { qrCodeService } from "@/services/qrCodeService";
import { formatEventDate, formatEventTime } from "@/lib/format";

describe("ticketPdfService", () => {
  it("builds a valid one-page PDF", async () => {
    const qrPng = await qrCodeService.toBuffer("https://example.com/ticket/verify/abc");
    const pdf = await ticketPdfService.build({
      eventName: "Sip & Paint: Sunset Edition",
      when: "Sat 21 Jun · 6:00 PM",
      venueName: "The Garden Rooftop, Ikoyi",
      holderName: "Adébáyọ̀ Ọláwálé", // diacritics — must not throw
      ticketType: "VIP",
      ticketCode: "ABC123XYZ789",
      qrPng,
    });
    expect(pdf.subarray(0, 8).toString()).toBe("%PDF-1.7");
    expect(pdf.length).toBeGreaterThan(1000);
  });

  it("formats event times in Lagos regardless of server TZ", () => {
    process.env.TZ = "UTC";
    const iso = "2026-12-05T17:00:00.000Z"; // 6pm WAT
    // 12h vs 24h style varies by ICU build — what matters is the hour is Lagos.
    expect(formatEventTime(iso)).toMatch(/18:00|6:00\s?PM/i);
    expect(formatEventDate(iso)).toContain("5");
  });
});
