import { createClient } from "@/lib/supabase/server";
import { Section } from "@/components/FinanceBlocks";
import { economyByCustomer, toReceive } from "@/lib/customer";
import { materializeRecurring } from "@/lib/recurring-data";
import { InvoicingHeader } from "../InvoicingHeader";
import { NewInvoiceButton } from "../NewInvoiceButton";
import { CustomersTable } from "./CustomersTable";
import { type Income, IncomeTable } from "./IncomeTable";

export const dynamic = "force-dynamic";

export default async function InvoicingCustomersPage() {
  const supabase = await createClient();
  await materializeRecurring(supabase);
  const [customersRes, invoicesRes, incomeRes, plansRes, projectsRes, banksRes] = await Promise.all([
    supabase.from("customers").select("id,name").order("name"),
    supabase.from("invoices").select("customer_id,status,due_date,amount_sek,credited_invoice_id"),
    supabase.from("income").select("*").order("date", { ascending: false }),
    supabase.from("recurring_income").select("customer_id,amount_sek,frequency,active"),
    supabase.from("projects").select("id,name").order("name"),
    supabase.from("bank_accounts").select("id,name").order("name"),
  ]);
  const customers = (customersRes.data ?? []) as { id: string; name: string }[];
  const income = (incomeRes.data ?? []) as Income[];
  const economy = economyByCustomer({
    income,
    invoices: invoicesRes.data ?? [],
    plans: plansRes.data ?? [],
  });
  // Mest att få in först, sedan bokstavsordning.
  const rows = customers
    .filter((c) => economy.has(c.id))
    .map((c) => ({ ...economy.get(c.id)!, id: c.id, name: c.name }))
    .sort((a, b) => toReceive(b) - toReceive(a) || a.name.localeCompare(b.name, "sv"));
  const unassigned = income.filter((r) => !r.customer_id && !r.invoice_id);

  return (
    <>
      <InvoicingHeader right={<NewInvoiceButton customers={customers} />} />
      <Section title="Kunder" hint="Öppna en kund för fakturor, planer och kunduppgifter.">
        <CustomersTable rows={rows} />
      </Section>
      {unassigned.length > 0 && (
        <Section title="Intäkter utan kund" hint="Äldre intäktsrader som inte hör till någon kund eller faktura.">
          <IncomeTable
            rows={unassigned}
            customers={customers}
            projects={projectsRes.data ?? []}
            bankAccounts={banksRes.data ?? []}
            showCustomer={false}
          />
        </Section>
      )}
    </>
  );
}
