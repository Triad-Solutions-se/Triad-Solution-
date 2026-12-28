import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { runRecurringBilling } from "@/lib/recurring-send";
import { runScheduledInvoices } from "@/lib/scheduled-send";
import { todayISO } from "@/lib/invoice";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// GET /api/cron/invoices — körs dagligen av Vercel Cron (admin/vercel.json).
// Skapar återkommande fakturor för perioder vars fakturadag har passerat och
// mejlar dem för planer med "Skicka automatiskt". Mejlar också utkast som
// schemalagts till sitt fakturadatum. Vercel skickar
// "Authorization: Bearer <CRON_SECRET>" när CRON_SECRET är satt. Ligger
// utanför /admin så att middleware inte kräver inloggning; använder service
// role-nyckeln och går därför bara att anropa med hemligheten.
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const expected = Buffer.from(`Bearer ${secret ?? ""}`);
  const given = Buffer.from(req.headers.get("authorization") ?? "");
  if (!secret || given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const today = todayISO();
  const supabase = createAdminClient();
  const scheduled = await runScheduledInvoices(supabase, today);
  const run = await runRecurringBilling(supabase, scheduled.scheduledIds);
  const results = [...scheduled.results, ...run.results];
  const error = [scheduled.error, run.error].filter(Boolean).join("; ");
  return NextResponse.json(
    {
      today,
      invoicesCreated: run.invoicesCreated,
      emailed: results.filter((r) => r.ok).length,
      failed: results.filter((r) => !r.ok).length,
      results,
      ...(error ? { error } : {}),
    },
    { status: error ? 500 : 200 },
  );
}
