import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/PageHeader";
import { Chip } from "@/components/Chip";
import { AlertTriangle, ChevronLeft } from "lucide-react";
import { fmtDate } from "@/lib/date";
import { isOutstanding, todayISO } from "@/lib/invoice";
import { type RecurringPlan } from "@/lib/recurring";
import { materializeRecurring } from "@/lib/recurring-data";
import { customerEconomyHref, customerStatus, economyByCustomer, emptyEconomy, toReceive } from "@/lib/customer";
import { EditCustomerButton } from "../../../customers/EditCustomerButton";
import { FinanceStat, Section } from "@/components/FinanceBlocks";
import { InvoiceTable, type InvoiceListRow } from "../../InvoiceTable";
import { NewInvoiceButton } from "../../NewInvoiceButton";
import { NewPlanButton, type PlanInvoiceRef, PlansTable } from "../../recurring/RecurringPlans";
import { type Income, IncomeTable } from "../IncomeTable";

export const dynamic = "force-dynamic";

const SEK = (n: number) =>
  new Intl.NumberFormat("sv-SE", { style: "currency", currency: "SEK", maximumFractionDigits: 0 }).format(n);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const FILTERS = [
  { value: "all", label: "Alla" },
  { value: "unpaid", label: "Obetalda" },
  { value: "paid", label: "Betalda" },
];

type InvoiceRow = InvoiceListRow & PlanInvoiceRef;

// Kundsidan under Fakturering: nyckeltal, fakturor, återkommande planer och
// kunduppgifter.
export default async function CustomerEconomyPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ status?: string }>;
}) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const filter = FILTERS.some((f) => f.value === sp.status) ? sp.status! : "all";
  const supabase = await createClient();

  const { data: customer } = await supabase.from("customers").select("*").eq("id", id).maybeSingle();
  if (!customer) notFound();

  // Fakturautkast och intäktsrader för passerade perioder skapas innan datan hämtas.
  await materializeRecurring(supabase);
  const [invoicesRes, incomeRes, plansRes, customersRes, projectsRes, banksRes, matchesRes] =
    await Promise.all([
      supabase
        .from("invoices")
        .select("*")
        .eq("customer_id", id)
        .order("issued_at", { ascending: false, nullsFirst: false })
        .order("number", { ascending: false }),
      supabase.from("income").select("*").eq("customer_id", id).order("date", { ascending: false }),
      supabase
        .from("recurring_income")
        .select("*")
        .eq("customer_id", id)
        .order("next_due_date", { ascending: true, nullsFirst: false }),
      supabase.from("customers").select("id,name").order("name"),
      supabase.from("projects").select("id,name").order("name"),
      supabase.from("bank_accounts").select("id,name").order("archived").order("name"),
      // Fel (migration 0040 ej körd) → ingen bankikon.
      supabase.from("bank_invoice_matches").select("invoice_id").eq("status", "applied"),
    ]);

  const invoices = (invoicesRes.data ?? []) as InvoiceRow[];
  const income = (incomeRes.data ?? []) as Income[];
  const plans = (plansRes.data ?? []) as RecurringPlan[];
  const customerList = (customersRes.data ?? []) as { id: string; name: string }[];
  const projectList = (projectsRes.data ?? []) as { id: string; name: string }[];
  const bankList = (banksRes.data ?? []) as { id: string; name: string }[];
  const paidViaBank = (matchesRes.data ?? []).map((m: { invoice_id: string }) => m.invoice_id);
  // Betalda fakturor syns redan i fakturalistan — här bara rader utan faktura.
  const otherIncome = income.filter((r) => !r.invoice_id);

  const today = todayISO();
  const e = economyByCustomer({ income, invoices, plans }, today).get(id) ?? emptyEconomy();
  const due = toReceive(e);
  const status = customerStatus(customer.status);

  const unpaid = invoices.filter((r) => isOutstanding(r));
  const paid = invoices.filter((r) => r.status === "paid");
  const shown = filter === "unpaid" ? unpaid : filter === "paid" ? paid : invoices;
  const counts: Record<string, number> = { all: invoices.length, unpaid: unpaid.length, paid: paid.length };

  const dueHint =
    [
      e.outstandingCount ? plural(e.outstandingCount, "obetald faktura", "obetalda fakturor") : null,
      e.pendingCount ? plural(e.pendingCount, "intäkt att bekräfta", "intäkter att bekräfta") : null,
    ]
      .filter(Boolean)
      .join(" · ") || "Inget obetalt";

  return (
    <>
      <div className="mb-2">
        <Link
          href="/admin/invoices/customers"
          className="inline-flex items-center gap-1 text-xs text-[var(--muted)] hover:text-white"
        >
          <ChevronLeft size={14} /> Alla kunder
        </Link>
      </div>
      <PageHeader
        title={customer.name}
        right={
          <div className="flex flex-wrap items-center gap-2">
            <EditCustomerButton customer={customer} />
            <NewInvoiceButton
              customers={[{ id, name: customer.name }]}
              preset={{ customerId: id }}
              label="Ny faktura"
            />
          </div>
        }
      />

      <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <FinanceStat
          label="Att få in"
          value={SEK(due)}
          color="blue"
          hint={dueHint}
          note={e.overdue > 0 ? { text: `${SEK(e.overdue)} har förfallit`, tone: "red" } : undefined}
        />
        <FinanceStat
          label="Betalt i år"
          value={SEK(e.receivedYear)}
          color="green"
          hint={e.lastReceived ? `Senast ${fmtDate(e.lastReceived)}` : "Inga betalningar än"}
        />
        <FinanceStat
          label="Återkommande / mån"
          value={SEK(Math.round(e.monthly))}
          color="teal"
          hint={e.activePlans ? plural(e.activePlans, "aktiv plan", "aktiva planer") : "Inga aktiva planer"}
        />
      </div>

      <Section
        title="Fakturor"
        right={
          <div className="flex flex-wrap items-center gap-2">
            {FILTERS.map((f) => (
              <Link
                key={f.value}
                href={f.value === "all" ? customerEconomyHref(id) : `${customerEconomyHref(id)}?status=${f.value}`}
                scroll={false}
                className={`rounded-full border px-3 py-1 text-xs transition-colors ${
                  filter === f.value
                    ? "bg-white/10 border-white/20 text-white"
                    : "border-white/10 text-[var(--muted)] hover:text-white hover:bg-white/5"
                }`}
              >
                {f.label} <span className="text-[var(--muted)]">{counts[f.value]}</span>
              </Link>
            ))}
          </div>
        }
      >
        <InvoiceTable
          rows={shown}
          today={today}
          paidViaBank={paidViaBank}
          showCustomer={false}
          emptyText={invoices.length ? "Inga fakturor matchar filtret." : "Inga fakturor till kunden än."}
        />
      </Section>

      <Section
        title="Återkommande fakturering"
        right={<NewPlanButton preset={{ customerId: id }} label="Ny plan" variant="small" />}
      >
        <PlansTable
          rows={plans}
          customers={customerList}
          invoices={invoices.filter((r) => r.recurring_income_id)}
          showCustomer={false}
          emptyText="Ingen återkommande fakturering för kunden än."
        />
      </Section>

      {otherIncome.length > 0 && (
        <Section
          title="Intäkter utan faktura"
          hint="Äldre rader. Bekräfta när pengarna har kommit in, eller ta bort raden om perioden har fakturerats."
        >
          <IncomeTable
            rows={otherIncome}
            customers={customerList}
            projects={projectList}
            bankAccounts={bankList}
            showCustomer={false}
          />
        </Section>
      )}

      <Section title="Kunduppgifter" right={<Chip tone={status.tone}>{status.label}</Chip>}>
        <dl className="grid grid-cols-1 gap-x-6 gap-y-4 p-5 text-sm sm:grid-cols-2 xl:grid-cols-4">
          <Field label="Kontaktperson">
            {customer.contact_person ?? "—"}
            {customer.contact_role && <span className="text-[var(--muted)]"> · {customer.contact_role}</span>}
          </Field>
          <Field label="E-post">
            {customer.email ? (
              <a href={`mailto:${customer.email}`} className="hover:text-teal-300 break-all">
                {customer.email}
              </a>
            ) : (
              "—"
            )}
          </Field>
          <Field label="Telefon">
            {customer.phone ? (
              <a href={`tel:${customer.phone}`} className="hover:text-teal-300">
                {customer.phone}
              </a>
            ) : (
              "—"
            )}
          </Field>
          <Field label="Webbplats">
            {customer.website ? (
              <a
                href={customer.website.startsWith("http") ? customer.website : `https://${customer.website}`}
                target="_blank"
                rel="noreferrer"
                className="text-teal-400 hover:underline break-all"
              >
                {customer.website}
              </a>
            ) : (
              "—"
            )}
          </Field>
          <Field label="Org.nr">
            {customer.org_number ? <span className="font-mono">{customer.org_number}</span> : <Missing />}
          </Field>
          <Field label="Adress">{customer.address ?? <Missing />}</Field>
          <Field label="Bransch">{customer.industry ?? "—"}</Field>
          <Field label="Tillagd">{fmtDate(customer.created_at)}</Field>
          {customer.notes && (
            <div className="sm:col-span-2 xl:col-span-4">
              <dt className="text-xs uppercase tracking-wider text-[var(--muted)]">Anteckningar</dt>
              <dd className="mt-1 whitespace-pre-wrap text-[var(--muted)]">{customer.notes}</dd>
            </div>
          )}
        </dl>
      </Section>
    </>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs uppercase tracking-wider text-[var(--muted)]">{label}</dt>
      <dd className="mt-1">{children}</dd>
    </div>
  );
}

function Missing() {
  return (
    <span className="inline-flex items-center gap-1 text-xs text-amber-300">
      <AlertTriangle size={11} /> Saknas (krävs för fakturor och avtal)
    </span>
  );
}
