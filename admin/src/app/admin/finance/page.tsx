import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { ChevronRight } from "lucide-react";
import { FinanceStat, Section } from "@/components/FinanceBlocks";
import { BANK_NAME } from "@/lib/bank-sync";
import { type BankCashRow, buildCashflow } from "@/lib/cashflow";
import { fmtDate } from "@/lib/date";
import { effectiveStatus, isOutstanding, todayISO } from "@/lib/invoice";
import { type RecurringPlan, toMonthly } from "@/lib/recurring";
import { materializeRecurring } from "@/lib/recurring-data";
import {
  BankAccountsGrid,
  NewBankAccountButton,
  type BankAccount,
  type BankAccountWithBalance,
} from "./BankAccountsSection";
import { BankConnectionBar } from "./BankConnectionBar";
import { CashflowChart } from "./CashflowChart";
import { FinanceHeader } from "./FinanceHeader";
import { loadBank } from "./bank-data";

export const dynamic = "force-dynamic";

const SEK = (n: number) =>
  new Intl.NumberFormat("sv-SE", { style: "currency", currency: "SEK", maximumFractionDigits: 0 }).format(n);

const sumAmount = (rows: any[]) => rows.reduce((s: number, r: any) => s + Number(r.amount_sek || 0), 0);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const CASHFLOW_MONTHS = 12;

type Todo = { text: string; amount?: number; href: string; urgent?: boolean };

export default async function FinancePage() {
  const supabase = await createClient();
  // Fakturautkast för passerade perioder skapas innan datan hämtas.
  await materializeRecurring(supabase);
  // Första dagen i cashflow-diagrammets tidsfönster (samma 12 månader som CashflowChart).
  const now = new Date();
  const windowStart = new Date(now.getFullYear(), now.getMonth() - (CASHFLOW_MONTHS - 1), 1);
  const windowStartISO = `${windowStart.getFullYear()}-${String(windowStart.getMonth() + 1).padStart(2, "0")}-01`;
  const [bank, expenses, income, invoices, payments, recurring, plans, bankAccounts, bankCashTx] = await Promise.all([
    loadBank(supabase),
    supabase.from("expenses").select("amount_sek,status,date,bank_account_id"),
    supabase.from("income").select("amount_sek,status,date,bank_account_id"),
    supabase.from("invoices").select("amount_sek,status,due_date,credited_invoice_id"),
    supabase.from("payments").select("amount_sek,status,due_date,paid_at,bank_account_id"),
    supabase.from("recurring_payments").select("amount_sek,frequency").eq("active", true),
    supabase.from("recurring_income").select("amount_sek,frequency").eq("active", true),
    supabase.from("bank_accounts").select("*").order("archived").order("name"),
    supabase
      .from("bank_transactions")
      .select("bank_account_id,booking_date,amount")
      .eq("status", "BOOK")
      .gte("booking_date", windowStartISO),
  ]);
  const expensesData = expenses.data ?? [];
  const incomeData = income.data ?? [];
  const paymentsData = payments.data ?? [];
  const bankList = (bankAccounts.data ?? []) as BankAccount[];
  const today = todayISO();

  const monthly = (rows: Pick<RecurringPlan, "amount_sek" | "frequency">[]) =>
    Math.round(rows.reduce((s, r) => s + toMonthly(r.amount_sek, r.frequency), 0));
  const monthlyIn = monthly(plans.data ?? []);
  const monthlyOut = monthly(recurring.data ?? []);

  // Bank balances: starting balance + received income + reimbursed/paid expenses + paid payments
  const bankWithBalance: BankAccountWithBalance[] = bankList.map((b) => {
    const start = Number(b.starting_balance || 0);
    const inflow = incomeData
      .filter((r: any) => r.bank_account_id === b.id && r.status === "received")
      .reduce((s: number, r: any) => s + Number(r.amount_sek || 0), 0);
    const expOut = expensesData
      .filter((r: any) => r.bank_account_id === b.id && r.status === "reimbursed")
      .reduce((s: number, r: any) => s + Number(r.amount_sek || 0), 0);
    const payOut = paymentsData
      .filter((r: any) => r.bank_account_id === b.id && r.status === "paid")
      .reduce((s: number, r: any) => s + Number(r.amount_sek || 0), 0);
    const outflow = expOut + payOut;
    const synced =
      b.connection_id && bank.liveConnections.has(b.connection_id) && b.synced_balance != null
        ? Number(b.synced_balance)
        : null;
    return {
      ...b,
      starting_balance: start,
      inflow,
      outflow,
      currentBalance: start + inflow - outflow,
      bankBalance: synced,
    };
  });
  // Kassa: bankens saldo för kopplade konton, annars portalens beräknade.
  const openAccounts = bankWithBalance.filter((b) => !b.archived);
  const totalCash = openAccounts.reduce((s, b) => s + (b.bankBalance ?? b.currentBalance), 0);
  const syncedAccounts = openAccounts.filter((b) => b.bankBalance != null).length;
  const cashHint = !openAccounts.length
    ? "Inga bankkonton än"
    : syncedAccounts === openAccounts.length
      ? "Saldo enligt banken"
      : syncedAccounts > 0
        ? "Bankens saldo + portalens beräkning"
        : "Beräknat i portalen";

  // Att få in: skickade fakturor som inte är betalda, plus äldre intäktsrader
  // utan faktura som ingen har bekräftat.
  const outstanding = (invoices.data ?? []).filter((r) => isOutstanding(r));
  const overdue = outstanding.filter((r) => effectiveStatus(r, today) === "overdue");
  const pendingIncome = incomeData.filter((r) => r.status !== "received");
  // Att betala: leverantörsfakturor och utlägg som inte är återbetalda.
  const unpaid = paymentsData.filter((r) => r.status !== "paid");
  const latePayments = unpaid.filter((r) => r.status === "overdue" || (r.due_date && r.due_date < today));
  const unreimbursed = expensesData.filter((r) => r.status !== "reimbursed");
  const hint = (parts: (string | null)[], empty: string) => parts.filter(Boolean).join(" · ") || empty;

  const missingReceipts = bank.receipts
    ? bank.transactions.filter((t) => Number(t.amount) < 0 && t.status === "BOOK" && !t.receipt_path).length
    : 0;
  const candidates: (Todo | 0)[] = [
    overdue.length && {
      text: plural(overdue.length, "kundfaktura har förfallit", "kundfakturor har förfallit"),
      amount: sumAmount(overdue),
      href: "/admin/invoices?status=overdue",
      urgent: true,
    },
    latePayments.length && {
      text: plural(latePayments.length, "leverantörsfaktura är försenad", "leverantörsfakturor är försenade"),
      amount: sumAmount(latePayments),
      href: "/admin/finance/costs",
      urgent: true,
    },
    bank.suggestionCount && {
      text: plural(bank.suggestionCount, "inbetalning kan höra till en faktura", "inbetalningar kan höra till fakturor"),
      href: "/admin/finance/transactions?show=match",
    },
    unreimbursed.length && {
      text: plural(unreimbursed.length, "utlägg att återbetala", "utlägg att återbetala"),
      amount: sumAmount(unreimbursed),
      href: "/admin/finance/costs",
    },
    missingReceipts && {
      text: plural(missingReceipts, "köp saknar kvitto", "köp saknar kvitto"),
      href: "/admin/finance/transactions?show=receipt",
    },
    pendingIncome.length && {
      text: plural(pendingIncome.length, "intäkt utan faktura att bekräfta", "intäkter utan faktura att bekräfta"),
      amount: sumAmount(pendingIncome),
      href: "/admin/invoices/customers",
    },
  ];
  const todos = candidates.filter((t): t is Todo => !!t);

  // Cashflow: bankens bokförda transaktioner för kopplade konton, portalens
  // poster (mottagna intäkter, återbetalda utlägg, betalda betalningar) för
  // resten. Bankhistoriken börjar vid kontots första bokförda transaktion.
  const syncedIds = bankWithBalance.filter((b) => b.bankBalance != null).map((b) => b.id);
  const firstBooked = await Promise.all(
    syncedIds.map((id) =>
      supabase
        .from("bank_transactions")
        .select("booking_date")
        .eq("bank_account_id", id)
        .eq("status", "BOOK")
        .not("booking_date", "is", null)
        .order("booking_date", { ascending: true })
        .limit(1)
        .maybeSingle(),
    ),
  );
  const historyStart = new Map<string, string>();
  syncedIds.forEach((id, i) => {
    const date = firstBooked[i].data?.booking_date;
    if (date) historyStart.set(id, date);
  });
  const cashflow = buildCashflow({
    income: incomeData
      .filter((r: any) => r.status === "received")
      .map((r: any) => ({ date: r.date, amount_sek: r.amount_sek, bank_account_id: r.bank_account_id })),
    outgoing: [
      ...expensesData
        .filter((r: any) => r.status === "reimbursed")
        .map((r: any) => ({ date: r.date, amount_sek: r.amount_sek, bank_account_id: r.bank_account_id })),
      ...paymentsData
        .filter((r: any) => r.status === "paid")
        .map((r: any) => ({
          date: r.paid_at ?? r.due_date,
          amount_sek: r.amount_sek,
          bank_account_id: r.bank_account_id,
        })),
    ],
    bankTx: (bankCashTx.data ?? []) as BankCashRow[],
    historyStart,
  });
  const cashflowHint = historyStart.size
    ? `Pengar som faktiskt har rört sig: bankens transaktioner för kopplade konton (även insättningar som aktiekapital), portalens poster för övriga konton och före ${fmtDate([...historyStart.values()].sort()[0])}.`
    : "Bara pengar som faktiskt har rört sig: mottagna intäkter (även betalda fakturor), återbetalda utlägg och betalda betalningar.";

  return (
    <>
      <FinanceHeader />

      <div className="mb-6 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <FinanceStat label="Kassa" value={SEK(Math.round(totalCash))} color="teal" hint={cashHint} />
        <FinanceStat
          label="Att få in"
          value={SEK(sumAmount(outstanding) + sumAmount(pendingIncome))}
          color="blue"
          hint={hint(
            [
              outstanding.length ? plural(outstanding.length, "obetald faktura", "obetalda fakturor") : null,
              pendingIncome.length ? `${pendingIncome.length} utan faktura` : null,
            ],
            "Allt är betalt",
          )}
          href="/admin/invoices?status=unpaid"
        />
        <FinanceStat
          label="Att betala"
          value={SEK(sumAmount(unpaid) + sumAmount(unreimbursed))}
          color="amber"
          hint={hint(
            [
              unpaid.length ? plural(unpaid.length, "leverantörsfaktura", "leverantörsfakturor") : null,
              unreimbursed.length ? `${unreimbursed.length} utlägg` : null,
            ],
            "Inget att betala",
          )}
          href="/admin/finance/costs"
        />
        <FinanceStat
          label="Återkommande / mån"
          value={SEK(monthlyIn)}
          color="green"
          hint={monthlyOut > 0 ? `Fasta kostnader ${SEK(monthlyOut)}` : "Från aktiva planer"}
          href="/admin/invoices/recurring"
        />
      </div>

      {todos.length > 0 && (
        <Section title="Att göra">
          <ul className="divide-y divide-white/5">
            {todos.map((t) => (
              <li key={t.text}>
                <Link
                  href={t.href}
                  className="flex items-center gap-3 px-5 py-3 text-sm transition-colors hover:bg-white/[0.04]"
                >
                  <span className={`h-2 w-2 shrink-0 rounded-full ${t.urgent ? "bg-rose-400" : "bg-amber-400"}`} />
                  <span className="min-w-0 flex-1">{t.text}</span>
                  {t.amount != null && <span className="font-mono text-[var(--muted)]">{SEK(t.amount)}</span>}
                  <ChevronRight size={16} className="shrink-0 text-[var(--muted)]" />
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section title="Kassaflöde" hint={cashflowHint}>
        <CashflowChart income={cashflow.income} expenses={cashflow.expenses} months={CASHFLOW_MONTHS} />
      </Section>

      <Section title="Bankkonton" right={<NewBankAccountButton variant="small" />}>
        {bank.enabled && <BankConnectionBar connection={bank.connection} bankName={BANK_NAME} />}
        <BankAccountsGrid accounts={bankWithBalance} canConnect={bank.enabled} />
      </Section>
    </>
  );
}
