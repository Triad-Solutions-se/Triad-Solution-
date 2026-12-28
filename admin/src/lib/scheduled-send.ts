// Schemalagda fakturamejl (migration 0046): utkast med send_on_issue_date
// mejlas av den dagliga körningen när fakturadatumet är inne. Server-only
// (sendInvoiceEmail läser API-nyckeln).
//
// Ett misslyckat utskick görs inte om: schemat slås av och felet sparas på
// fakturan (scheduled_send_error), som i återkommande fakturering.

import type { SupabaseClient } from "@supabase/supabase-js";
import { todayISO } from "./invoice";
import { sendInvoiceEmail } from "./invoice-email";

export type ScheduledSendResult = { invoiceId: string; number: string; ok: boolean; error?: string };

export async function runScheduledInvoices(
  supabase: SupabaseClient,
  today: string = todayISO(),
): Promise<{
  results: ScheduledSendResult[];
  // Alla schemalagda utkast, även framtida — återkommande fakturering ska
  // inte mejla dem före deras datum.
  scheduledIds: Set<string>;
  error?: string;
}> {
  const { data, error } = await supabase
    .from("invoices")
    .select("id,number,issued_at")
    .eq("send_on_issue_date", true)
    .eq("status", "draft")
    .order("number");
  if (error) return { results: [], scheduledIds: new Set(), error: error.message };

  const scheduled = (data ?? []) as { id: string; number: string; issued_at: string | null }[];
  const results: ScheduledSendResult[] = [];
  for (const inv of scheduled) {
    if (!inv.issued_at || inv.issued_at > today) continue;
    const sent = await sendInvoiceEmail(supabase, inv.id, {
      automatic: true,
      // Datumet ingår så att en faktura som schemaläggs om får ett nytt utskick,
      // medan en dubbelkörning samma dag inte ger två mejl.
      idempotencyKey: `invoice-${inv.id}-${today}`,
    });
    if (!sent.ok) {
      await supabase
        .from("invoices")
        .update({ send_on_issue_date: false, scheduled_send_error: sent.error })
        .eq("id", inv.id)
        .eq("status", "draft");
    }
    results.push({ invoiceId: inv.id, number: inv.number, ok: sent.ok, ...(sent.ok ? {} : { error: sent.error }) });
  }
  return { results, scheduledIds: new Set(scheduled.map((i) => i.id)) };
}
