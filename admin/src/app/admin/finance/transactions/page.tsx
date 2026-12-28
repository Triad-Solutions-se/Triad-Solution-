import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { Section } from "@/components/FinanceBlocks";
import { BankTransactionsTable } from "../BankTransactionsTable";
import { FinanceHeader } from "../FinanceHeader";
import { loadBank } from "../bank-data";

export const dynamic = "force-dynamic";

const FILTERS = [
  { value: "all", label: "Alla" },
  { value: "in", label: "In" },
  { value: "out", label: "Ut" },
  { value: "receipt", label: "Saknar kvitto" },
  { value: "match", label: "Att koppla" },
];

export default async function TransactionsPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const sp = await searchParams;
  const supabase = await createClient();
  const [bank, accountsRes] = await Promise.all([
    loadBank(supabase, 300),
    supabase.from("bank_accounts").select("id,name,color").order("name"),
  ]);
  const filters = FILTERS.filter((f) => f.value !== "receipt" || bank.receipts);
  const show = filters.find((f) => f.value === sp.show)?.value ?? "all";
  const rows = bank.transactions.filter((t) => {
    const amount = Number(t.amount);
    if (show === "in") return amount > 0;
    if (show === "out") return amount < 0;
    if (show === "receipt") return amount < 0 && t.status === "BOOK" && !t.receipt_path;
    if (show === "match") return (bank.txMatches[t.id]?.suggestions.length ?? 0) > 0;
    return true;
  });

  return (
    <>
      <FinanceHeader />
      <Section
        title="Banktransaktioner"
        hint="Koppla inbetalningar till fakturor och bifoga kvitton på köp."
        right={
          <nav className="flex flex-wrap gap-1" aria-label="Filtrera transaktioner">
            {filters.map((f) => (
              <Link
                key={f.value}
                href={f.value === "all" ? "/admin/finance/transactions" : `/admin/finance/transactions?show=${f.value}`}
                aria-current={show === f.value ? "true" : undefined}
                className={`rounded-btn px-3 py-1.5 text-xs transition-colors ${
                  show === f.value
                    ? "bg-white/10 font-medium text-white"
                    : "text-[var(--muted)] hover:bg-white/5 hover:text-white"
                }`}
              >
                {f.label}
                {f.value === "match" && bank.suggestionCount > 0 && (
                  <span className="ml-1 text-teal-300">{bank.suggestionCount}</span>
                )}
              </Link>
            ))}
          </nav>
        }
      >
        <BankTransactionsTable
          rows={rows}
          accounts={accountsRes.data ?? []}
          matches={bank.txMatches}
          receipts={bank.receipts}
          emptyText={bank.transactions.length ? "Inga transaktioner matchar filtret." : undefined}
        />
      </Section>
    </>
  );
}
