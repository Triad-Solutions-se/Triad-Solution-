"use client";
// Fakturalistan — delas av Fakturor och kundsidan. Hela raden öppnar fakturan.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight, Landmark, Repeat } from "lucide-react";
import { fmtDate } from "@/lib/date";
import { type InvoiceHint, fmtAmount, invoiceHint } from "@/lib/invoice";
import { periodName } from "@/lib/recurring";
import { InvoiceStatusChip } from "./InvoiceStatusChip";

export type InvoiceListRow = {
  id: string;
  number: string;
  status: string;
  customer_id: string | null;
  customer_name: string | null;
  issued_at: string | null;
  due_date: string | null;
  paid_at: string | null;
  period_start: string | null;
  period_end: string | null;
  amount_sek: number | string | null;
  currency: string | null;
  credited_invoice_id: string | null;
  recurring_income_id?: string | null;
  // Migration 0046 — saknas tills den körts.
  send_on_issue_date?: boolean | null;
  scheduled_send_error?: string | null;
};

const HINT_TONE: Record<InvoiceHint["tone"], string> = {
  muted: "text-[var(--muted)]",
  green: "text-teal-300",
  amber: "text-amber-300",
  red: "text-rose-300",
};

function Hint({ row, today }: { row: InvoiceListRow; today: string }) {
  const hint = invoiceHint(row, today);
  return hint && <div className={`mt-0.5 text-[11px] ${HINT_TONE[hint.tone]}`}>{hint.text}</div>;
}

function Marks({ row, viaBank }: { row: InvoiceListRow; viaBank: boolean }) {
  return (
    <>
      {row.credited_invoice_id && (
        <span className="text-[10px] uppercase tracking-wider text-orange-300">Kredit</span>
      )}
      {row.recurring_income_id && (
        <span title="Skapad av återkommande fakturering" className="text-[var(--muted)]">
          <Repeat size={12} aria-label="Återkommande" />
        </span>
      )}
      {viaBank && (
        <span title="Betald — kopplad till en inbetalning från banken" className="text-teal-300">
          <Landmark size={12} aria-label="Betald via banken" />
        </span>
      )}
    </>
  );
}

export function InvoiceTable({
  rows,
  today,
  paidViaBank = [],
  showCustomer = true,
  emptyText,
}: {
  rows: InvoiceListRow[];
  today: string;
  // Fakturor som är kopplade till en inbetalning från banken.
  paidViaBank?: string[];
  showCustomer?: boolean;
  emptyText: string;
}) {
  const router = useRouter();
  const viaBank = new Set(paidViaBank);
  const period = (r: InvoiceListRow) =>
    r.period_start && r.period_end ? periodName({ start: r.period_start, end: r.period_end }) : "—";
  if (!rows.length) return <p className="p-10 text-center text-sm text-[var(--muted)]">{emptyText}</p>;
  return (
    <>
      <table className="hidden w-full text-sm sm:table">
        <thead className="bg-white/[0.03] text-left text-xs text-[var(--muted)]">
          <tr>
            <th className="px-5 py-3 font-medium">Faktura</th>
            {showCustomer && <th className="p-3 font-medium">Kund</th>}
            <th className="hidden p-3 font-medium lg:table-cell">Period</th>
            <th className="hidden p-3 font-medium md:table-cell">Fakturadatum</th>
            <th className="p-3 font-medium">Förfaller</th>
            <th className="p-3 font-medium">Status</th>
            <th className="px-5 py-3 text-right font-medium">Belopp</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-white/5">
          {rows.map((r) => (
            <tr
              key={r.id}
              onClick={() => router.push(`/admin/invoices/${r.id}`)}
              className="cursor-pointer transition-colors hover:bg-white/[0.04]"
            >
              <td className="whitespace-nowrap px-5 py-3">
                <span className="inline-flex items-center gap-1.5">
                  <Link
                    href={`/admin/invoices/${r.id}`}
                    onClick={(e) => e.stopPropagation()}
                    className="font-mono text-xs font-semibold hover:text-teal-300"
                  >
                    {r.number}
                  </Link>
                  <Marks row={r} viaBank={viaBank.has(r.id)} />
                </span>
              </td>
              {showCustomer && <td className="p-3 font-medium">{r.customer_name ?? "—"}</td>}
              <td className="hidden p-3 text-[var(--muted)] lg:table-cell">{period(r)}</td>
              <td className="hidden p-3 text-[var(--muted)] md:table-cell">{fmtDate(r.issued_at)}</td>
              <td className="p-3 text-[var(--muted)]">{r.credited_invoice_id ? "—" : fmtDate(r.due_date)}</td>
              <td className="p-3">
                <InvoiceStatusChip invoice={r} />
                <Hint row={r} today={today} />
              </td>
              <td className="whitespace-nowrap px-5 py-3 text-right font-mono">
                {fmtAmount(r.amount_sek)} <span className="text-xs text-[var(--muted)]">{r.currency ?? "SEK"}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <ul className="divide-y divide-white/5 sm:hidden">
        {rows.map((r) => (
          <li key={r.id}>
            <Link href={`/admin/invoices/${r.id}`} className="flex items-center gap-3 p-4">
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold">{showCustomer ? r.customer_name ?? "—" : period(r)}</div>
                <div className="mt-0.5 flex items-center gap-1.5 text-xs text-[var(--muted)]">
                  <span className="font-mono">{r.number}</span>
                  <Marks row={r} viaBank={viaBank.has(r.id)} />
                </div>
              </div>
              <div className="shrink-0 text-right">
                <div className="mb-1 font-mono text-sm">
                  {fmtAmount(r.amount_sek)} {r.currency ?? "SEK"}
                </div>
                <InvoiceStatusChip invoice={r} />
                <Hint row={r} today={today} />
              </div>
              <ChevronRight size={16} className="shrink-0 text-[var(--muted)]" />
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
