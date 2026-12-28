import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { FinanceStat } from "@/components/FinanceBlocks";
import { SortSelect } from "@/components/SortSelect";
import { AlertTriangle, Search } from "lucide-react";
import { effectiveStatus, fmtAmount, isOutstanding, todayISO } from "@/lib/invoice";
import { fetchInvoiceSettings } from "@/lib/invoice-data";
import { materializeRecurring } from "@/lib/recurring-data";
import { InvoicingHeader } from "./InvoicingHeader";
import { InvoiceTable, type InvoiceListRow } from "./InvoiceTable";
import { NewInvoiceButton } from "./NewInvoiceButton";

export const dynamic = "force-dynamic";

const SORTS = [
  { value: "date_desc", label: "Nyast först" },
  { value: "date_asc", label: "Äldst först" },
  { value: "due", label: "Förfallodatum" },
  { value: "amount", label: "Belopp" },
];

type Row = InvoiceListRow & { ocr: string | null };

const FILTERS: { value: string; label: string; match: (r: Row, today: string) => boolean }[] = [
  { value: "all", label: "Alla", match: () => true },
  { value: "draft", label: "Utkast", match: (r) => r.status === "draft" },
  { value: "unpaid", label: "Obetalda", match: (r) => isOutstanding(r) },
  { value: "overdue", label: "Förfallna", match: (r, today) => effectiveStatus(r, today) === "overdue" },
  { value: "paid", label: "Betalda", match: (r) => r.status === "paid" },
  { value: "credited", label: "Krediterade", match: (r) => r.status === "credited" || !!r.credited_invoice_id },
];

const count = (n: number) => `${n} ${n === 1 ? "faktura" : "fakturor"}`;

export default async function InvoicesPage({
  searchParams,
}: {
  searchParams: Promise<{ sort?: string; q?: string; status?: string }>;
}) {
  const sp = await searchParams;
  const sort = sp.sort ?? "date_desc";
  const filter = FILTERS.find((f) => f.value === sp.status) ?? FILTERS[0];
  const query = sp.q?.toLowerCase().trim() ?? "";

  const supabase = await createClient();
  // Fakturautkast från återkommande fakturering skapas innan listan hämtas.
  await materializeRecurring(supabase);
  const [invoicesRes, customersRes, { settings, error: settingsError }, matchesRes, failedPlansRes] =
    await Promise.all([
      supabase
        .from("invoices")
        .select("*")
        .order("issued_at", { ascending: false, nullsFirst: false })
        .order("number", { ascending: false }),
      supabase.from("customers").select("id,name").order("name"),
      fetchInvoiceSettings(supabase),
      supabase.from("bank_invoice_matches").select("invoice_id").eq("status", "applied"),
      supabase.from("recurring_income").select("id,description,last_error").not("last_error", "is", null),
    ]);

  const all = (invoicesRes.data ?? []) as Row[];
  const customers = (customersRes.data ?? []) as { id: string; name: string }[];
  const today = todayISO();
  const year = today.slice(0, 4);

  const sum = (rows: Row[]) => `${fmtAmount(rows.reduce((s, r) => s + Number(r.amount_sek || 0), 0))} kr`;
  const drafts = all.filter((r) => r.status === "draft");
  const scheduled = drafts.filter((r) => r.send_on_issue_date).length;
  const outstanding = all.filter((r) => isOutstanding(r));
  const overdue = outstanding.filter((r) => effectiveStatus(r, today) === "overdue");
  const paidThisYear = all.filter((r) => r.status === "paid" && (r.paid_at ?? "").startsWith(year));
  const failedSends = [
    ...drafts
      .filter((r) => r.scheduled_send_error)
      .map((r) => ({ key: r.id, href: `/admin/invoices/${r.id}`, text: `Faktura ${r.number}: ${r.scheduled_send_error}` })),
    ...((failedPlansRes.data ?? []) as { id: string; description: string; last_error: string }[]).map((p) => ({
      key: p.id,
      href: "/admin/invoices/recurring",
      text: `${p.description}: ${p.last_error}`,
    })),
  ];

  const rows = all
    .filter((r) => filter.match(r, today))
    .filter(
      (r) =>
        !query ||
        r.number.toLowerCase().includes(query) ||
        (r.ocr ?? "").includes(query) ||
        (r.customer_name ?? "").toLowerCase().includes(query),
    );
  if (sort === "date_asc") rows.reverse();
  else if (sort === "due") rows.sort((a, b) => (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999"));
  else if (sort === "amount") rows.sort((a, b) => Number(b.amount_sek || 0) - Number(a.amount_sek || 0));

  // Länk till ett filter som behåller sökning och sortering.
  const filterHref = (status: string) => {
    const params = new URLSearchParams();
    if (sp.sort) params.set("sort", sp.sort);
    if (sp.q) params.set("q", sp.q);
    if (status !== "all") params.set("status", status);
    const qs = params.toString();
    return `/admin/invoices${qs ? `?${qs}` : ""}`;
  };

  return (
    <>
      <InvoicingHeader right={<NewInvoiceButton customers={customers} />} />

      {invoicesRes.error && <Notice>Fakturorna kunde inte hämtas: {invoicesRes.error.message}</Notice>}
      {!settingsError && !settings.bankgiro && (
        <Notice>
          Bankgironummer saknas — det måste finnas med på fakturorna.{" "}
          <Link href="/admin/settings" className="underline hover:text-white">
            Fyll i det under Inställningar
          </Link>
          .
        </Notice>
      )}
      {failedSends.map((f) => (
        <Notice key={f.key}>
          <span className="font-medium">Ett automatiskt utskick misslyckades.</span>{" "}
          <Link href={f.href} className="underline hover:text-white">
            {f.text}
          </Link>
        </Notice>
      ))}

      <div className="mb-6 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <FinanceStat label="Att få betalt" value={sum(outstanding)} color="blue" hint={count(outstanding.length)} href={filterHref("unpaid")} />
        <FinanceStat label="Förfallet" value={sum(overdue)} color={overdue.length ? "red" : "gray"} hint={count(overdue.length)} href={filterHref("overdue")} />
        <FinanceStat label={`Betalt ${year}`} value={sum(paidThisYear)} color="green" hint={count(paidThisYear.length)} href={filterHref("paid")} />
        <FinanceStat
          label="Utkast"
          value={sum(drafts)}
          color="gray"
          hint={`${count(drafts.length)}${scheduled ? ` · ${scheduled} ${scheduled === 1 ? "schemalagd" : "schemalagda"}` : ""}`}
          href={filterHref("draft")}
        />
      </div>

      <section className="glass overflow-hidden rounded-xl border border-white/10">
        <div className="flex flex-col gap-3 border-b border-white/5 p-3 lg:flex-row lg:items-center lg:justify-between">
          <nav className="flex flex-wrap gap-1" aria-label="Filtrera på status">
            {FILTERS.map((f) => {
              const n = all.filter((r) => f.match(r, today)).length;
              return (
                <Link
                  key={f.value}
                  href={filterHref(f.value)}
                  aria-current={filter === f ? "true" : undefined}
                  className={`rounded-btn px-3 py-1.5 text-xs transition-colors ${
                    filter === f
                      ? "bg-white/10 font-medium text-white"
                      : "text-[var(--muted)] hover:bg-white/5 hover:text-white"
                  }`}
                >
                  {f.label} <span className="ml-0.5 opacity-60">{n}</span>
                </Link>
              );
            })}
          </nav>
          <div className="flex flex-wrap items-center gap-2">
            <form method="GET" className="relative min-w-[220px] flex-1 lg:w-64">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
              <input
                name="q"
                defaultValue={sp.q ?? ""}
                placeholder="Sök kund, nummer eller OCR"
                aria-label="Sök fakturor"
                className="w-full rounded-btn border border-white/10 bg-black/20 py-2 pl-9 pr-3 text-sm placeholder:text-[var(--muted)] focus:border-teal-400/40 focus:outline-none"
              />
              {sp.sort && <input type="hidden" name="sort" value={sp.sort} />}
              {sp.status && <input type="hidden" name="status" value={sp.status} />}
            </form>
            <SortSelect options={SORTS} defaultValue="date_desc" />
          </div>
        </div>
        <InvoiceTable
          rows={rows}
          today={today}
          paidViaBank={(matchesRes.data ?? []).map((m: { invoice_id: string }) => m.invoice_id)}
          emptyText={
            all.length === 0 ? "Inga fakturor än. Skapa den första med Ny faktura." : "Inga fakturor matchar filtret."
          }
        />
      </section>
    </>
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <div className="mb-4 flex items-start gap-2 rounded-xl border border-amber-400/30 bg-amber-400/5 p-4 text-sm text-amber-200">
      <AlertTriangle size={16} className="mt-0.5 shrink-0" />
      <span>{children}</span>
    </div>
  );
}
