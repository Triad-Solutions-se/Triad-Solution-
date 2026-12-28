// Bankdata för Ekonomi: kopplingens status, senaste transaktionerna och
// avstämningen mot fakturor. Delas av Översikt och Transaktioner.

import type { createClient } from "@/lib/supabase/server";
import { enableBankingConfigured } from "@/lib/enable-banking";
import { type BankInvoiceMatch, type MatchInvoice, type TxMatchInfo, describeMatches } from "@/lib/bank-match";
import { MATCH_COLUMNS, MATCH_INVOICE_COLUMNS } from "@/lib/bank-match-data";
import type { BankConnectionInfo } from "./BankConnectionBar";
import type { BankTransaction } from "./BankTransactionsTable";

type Client = Awaited<ReturnType<typeof createClient>>;

const BANK_TX_COLUMNS = "id,bank_account_id,status,booking_date,amount,currency,counterparty,description,reference";

/** Senaste banktransaktionerna, med kvitto om migration 0041 är körd (annars utan). */
async function loadTransactions(supabase: Client, limit: number) {
  const query = (columns: string) =>
    supabase
      .from("bank_transactions")
      .select(columns)
      .order("booking_date", { ascending: false, nullsFirst: true })
      .order("created_at", { ascending: false })
      .limit(limit)
      .returns<BankTransaction[]>();
  const withReceipts = await query(`${BANK_TX_COLUMNS},receipt_path`);
  if (!withReceipts.error) return { rows: withReceipts.data ?? [], receipts: true };
  return { rows: (await query(BANK_TX_COLUMNS)).data ?? [], receipts: false };
}

export async function loadBank(supabase: Client, limit = 100) {
  const [connections, transactions, invoices, matches] = await Promise.all([
    supabase
      .from("bank_connections")
      .select("id,aspsp_name,status,valid_until,last_synced_at,last_error")
      .in("status", ["active", "expired", "error"])
      .order("created_at", { ascending: false }),
    loadTransactions(supabase, limit),
    supabase.from("invoices").select(MATCH_INVOICE_COLUMNS),
    supabase.from("bank_invoice_matches").select(MATCH_COLUMNS),
  ]);
  // Bankkopplingen visas när migrationen 0039 är körd och Enable Banking är konfigurerat.
  const enabled = !connections.error && enableBankingConfigured();
  const connectionList = (connections.data ?? []) as BankConnectionInfo[];
  // Avstämning inbetalning → faktura (migration 0040). Utan tabellen visas inga förslag.
  const txMatches: Record<string, TxMatchInfo> =
    enabled && !matches.error
      ? describeMatches(
          transactions.rows,
          (invoices.data ?? []) as MatchInvoice[],
          (matches.data ?? []) as BankInvoiceMatch[],
        )
      : {};
  return {
    enabled,
    connection: connectionList[0] ?? null,
    // Kopplingar vars saldo går att lita på (även utgångna — saldot är det senast kända).
    liveConnections: new Set(
      connectionList.filter((c) => c.status === "active" || c.status === "expired").map((c) => c.id),
    ),
    transactions: transactions.rows,
    receipts: transactions.receipts,
    txMatches,
    suggestionCount: Object.values(txMatches).filter((m) => m.suggestions.length > 0).length,
  };
}
