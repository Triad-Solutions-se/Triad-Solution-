"use client";
// En rad per kund med fakturor, planer eller intäkter. Raden öppnar kundsidan.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { fmtDate } from "@/lib/date";
import { type CustomerEconomy, customerEconomyHref, toReceive } from "@/lib/customer";

export type CustomerRow = CustomerEconomy & { id: string; name: string };

const SEK = (n: number) =>
  new Intl.NumberFormat("sv-SE", { style: "currency", currency: "SEK", maximumFractionDigits: 0 }).format(n);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const dash = <span className="text-[var(--muted)]">—</span>;

export function CustomersTable({ rows }: { rows: CustomerRow[] }) {
  const router = useRouter();
  if (!rows.length) {
    return <p className="p-10 text-center text-sm text-[var(--muted)]">Inga kunder har fakturerats än.</p>;
  }
  return (
    <table className="w-full min-w-[640px] text-sm">
      <thead className="bg-white/[0.03] text-left text-xs text-[var(--muted)]">
        <tr>
          <th className="px-5 py-3 font-medium">Kund</th>
          <th className="p-3 text-right font-medium">Att få in</th>
          <th className="p-3 text-right font-medium">Betalt i år</th>
          <th className="p-3 text-right font-medium">Återkommande</th>
          <th className="p-3 font-medium">Senast betalt</th>
          <th className="w-10 p-3" />
        </tr>
      </thead>
      <tbody className="divide-y divide-white/5">
        {rows.map((r) => {
          const href = customerEconomyHref(r.id);
          const due = toReceive(r);
          return (
            <tr
              key={r.id}
              onClick={() => router.push(href)}
              className="cursor-pointer transition-colors hover:bg-white/[0.04]"
            >
              <td className="px-5 py-3">
                <Link href={href} onClick={(e) => e.stopPropagation()} className="font-medium hover:text-teal-300">
                  {r.name}
                </Link>
                <div className="text-xs text-[var(--muted)]">
                  {[
                    r.invoiceCount ? plural(r.invoiceCount, "faktura", "fakturor") : null,
                    r.activePlans ? plural(r.activePlans, "aktiv plan", "aktiva planer") : null,
                    r.pendingCount ? plural(r.pendingCount, "intäkt att bekräfta", "intäkter att bekräfta") : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </div>
              </td>
              <td className="p-3 text-right font-mono">
                {due ? SEK(due) : dash}
                {r.overdue > 0 && <div className="text-xs text-rose-300">varav {SEK(r.overdue)} förfallet</div>}
              </td>
              <td className="p-3 text-right font-mono">{r.receivedYear ? SEK(r.receivedYear) : dash}</td>
              <td className="p-3 text-right font-mono">
                {r.monthly > 0 ? `${SEK(Math.round(r.monthly))}/mån` : dash}
              </td>
              <td className="p-3 text-[var(--muted)]">{fmtDate(r.lastReceived)}</td>
              <td className="p-3 text-[var(--muted)]">
                <ChevronRight size={16} />
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
