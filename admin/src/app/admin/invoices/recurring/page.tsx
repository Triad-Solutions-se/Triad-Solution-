import { createClient } from "@/lib/supabase/server";
import { Section } from "@/components/FinanceBlocks";
import { type RecurringPlan, toMonthly } from "@/lib/recurring";
import { materializeRecurring } from "@/lib/recurring-data";
import { InvoicingHeader } from "../InvoicingHeader";
import { NewPlanButton, type PlanInvoiceRef, PlansTable } from "./RecurringPlans";

export const dynamic = "force-dynamic";

const SEK = (n: number) =>
  new Intl.NumberFormat("sv-SE", { style: "currency", currency: "SEK", maximumFractionDigits: 0 }).format(n);

export default async function RecurringPage() {
  const supabase = await createClient();
  await materializeRecurring(supabase);
  const [plansRes, customersRes, invoicesRes] = await Promise.all([
    supabase
      .from("recurring_income")
      .select("*")
      .order("active", { ascending: false })
      .order("next_due_date", { ascending: true, nullsFirst: false }),
    supabase.from("customers").select("id,name").order("name"),
    supabase.from("invoices").select("*").not("recurring_income_id", "is", null),
  ]);
  const plans = (plansRes.data ?? []) as RecurringPlan[];
  const monthly = plans.filter((p) => p.active).reduce((s, p) => s + toMonthly(p.amount_sek, p.frequency), 0);

  return (
    <>
      <InvoicingHeader right={<NewPlanButton label="Ny plan" variant="primary" />} />
      <Section
        title="Återkommande fakturering"
        hint="Varje plan skapar en faktura per period, och mejlar den om du vill."
        right={
          <span className="text-xs text-[var(--muted)]">
            Aktiva planer ger <span className="font-mono text-white">{SEK(Math.round(monthly))}/mån</span>
          </span>
        }
      >
        <PlansTable
          rows={plans}
          customers={(customersRes.data ?? []) as { id: string; name: string }[]}
          invoices={(invoicesRes.data ?? []) as PlanInvoiceRef[]}
        />
      </Section>
    </>
  );
}
