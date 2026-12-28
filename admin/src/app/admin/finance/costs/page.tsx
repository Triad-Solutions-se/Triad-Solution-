import { createClient } from "@/lib/supabase/server";
import { Section } from "@/components/FinanceBlocks";
import { toMonthly } from "@/lib/recurring";
import { ExpensesTable, NewExpenseButton } from "../ExpensesSection";
import { FinanceHeader } from "../FinanceHeader";
import { NewPaymentButton, PaymentsTable } from "../PaymentsSection";
import { NewRecurringButton, RecurringTable } from "../RecurringSection";

export const dynamic = "force-dynamic";

const SEK = (n: number) =>
  new Intl.NumberFormat("sv-SE", { style: "currency", currency: "SEK", maximumFractionDigits: 0 }).format(n);

const sum = (rows: any[]) => rows.reduce((s: number, r: any) => s + Number(r.amount_sek || 0), 0);

function Total({ label, value }: { label: string; value: string }) {
  return (
    <span className="text-xs text-[var(--muted)]">
      {label} <span className="font-mono text-white">{value}</span>
    </span>
  );
}

export default async function CostsPage() {
  const supabase = await createClient();
  const [expensesRes, paymentsRes, recurringRes, profilesRes, banksRes, projectsRes] = await Promise.all([
    supabase.from("expenses").select("*").order("date", { ascending: false }),
    supabase
      .from("payments")
      .select("*, assignee:profiles!payments_assignee_id_fkey(id,display_name,email)")
      .order("due_date", { ascending: true, nullsFirst: false }),
    supabase
      .from("recurring_payments")
      .select("*, assignee:profiles!recurring_payments_assignee_id_fkey(id,display_name,email)")
      .order("next_due_date", { ascending: true, nullsFirst: false }),
    supabase.from("profiles").select("id,display_name,email").order("display_name"),
    supabase.from("bank_accounts").select("id,name").order("archived").order("name"),
    supabase.from("projects").select("id,name").order("name"),
  ]);
  const expenses = (expensesRes.data ?? []) as any[];
  const payments = (paymentsRes.data ?? []) as any[];
  const recurring = (recurringRes.data ?? []) as any[];
  const profiles = profilesRes.data ?? [];
  const banks = banksRes.data ?? [];
  const projects = projectsRes.data ?? [];

  const unpaid = sum(payments.filter((r) => r.status !== "paid"));
  const unreimbursed = sum(expenses.filter((r) => r.status !== "reimbursed"));
  const monthly = recurring
    .filter((r) => r.active)
    .reduce((s, r) => s + toMonthly(r.amount_sek, r.frequency), 0);

  return (
    <>
      <FinanceHeader />

      <Section
        title="Utlägg"
        hint="Köp som någon i teamet har betalat själv och ska få tillbaka."
        right={
          <>
            {unreimbursed > 0 && <Total label="Att återbetala" value={SEK(unreimbursed)} />}
            <NewExpenseButton projects={projects} bankAccounts={banks} variant="small" />
          </>
        }
      >
        <ExpensesTable rows={expenses} projects={projects} bankAccounts={banks} />
      </Section>

      <Section
        title="Leverantörsfakturor"
        hint="Räkningar som företaget ska betala."
        right={
          <>
            {unpaid > 0 && <Total label="Att betala" value={SEK(unpaid)} />}
            <NewPaymentButton
              profiles={profiles}
              projects={projects}
              bankAccounts={banks}
              label="Ny leverantörsfaktura"
              variant="small"
            />
          </>
        }
      >
        <PaymentsTable rows={payments} profiles={profiles} projects={projects} bankAccounts={banks} />
      </Section>

      <Section
        title="Fasta kostnader"
        hint="Prenumerationer och andra återkommande kostnader."
        right={
          <>
            {monthly > 0 && <Total label="Per månad" value={SEK(Math.round(monthly))} />}
            <NewRecurringButton
              profiles={profiles}
              projects={projects}
              bankAccounts={banks}
              label="Ny fast kostnad"
              variant="small"
            />
          </>
        }
      >
        <RecurringTable rows={recurring} profiles={profiles} projects={projects} bankAccounts={banks} />
      </Section>
    </>
  );
}
