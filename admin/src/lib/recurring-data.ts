// Materialisering av återkommande intäkter (migration 0030/0031/0036):
//   - planer utan create_invoices skapar income-rader per förfallodatum
//     (oförändrat beteende från 0031),
//   - planer med create_invoices skapar fakturautkast per period.
// Körs vid sidladdning av Ekonomi, Fakturor, offert- och avtalssidan, och
// från "Fakturera nu" i planformuläret. Därifrån kan också flera perioder
// samlas på en faktura (invoicePeriodsNow) — perioder som en sådan faktura
// täcker hoppas över av genereringen. Tar en vanlig SupabaseClient så den
// fungerar både på servern och i klienten. Saknas en migration hoppas den
// delen över tyst så sidorna alltid renderar.

import type { SupabaseClient } from "@supabase/supabase-js";
import { addDaysISO, computeInvoiceTotals, newLineId, todayISO } from "./invoice";
import {
  type InvoicedRange,
  type Period,
  type RecurringPlan,
  combineLines,
  invoiceCovering,
  monthsPer,
  nextInvoicePeriod,
  occurrenceISO,
  periodAt,
  periodName,
  periodsInSequence,
  planLines,
} from "./recurring";

// Skydd mot att en plan med startdatum långt bak skapar hundratals utkast i
// en enda sidladdning. Resten kommer vid nästa laddning.
const MAX_INVOICES_PER_PLAN = 24;

type CustomerSnapshot = {
  id: string;
  name: string;
  org_number: string | null;
  address: string | null;
  contact_person: string | null;
};

export async function materializeRecurring(supabase: SupabaseClient): Promise<{ invoicesCreated: number }> {
  const { data, error } = await supabase.from("recurring_income").select("*").eq("active", true);
  if (error || !data?.length) return { invoicesCreated: 0 };
  const plans = data as RecurringPlan[];
  const today = todayISO();
  await materializeIncome(supabase, plans.filter((p) => !p.create_invoices), today);
  const invoicePlans = plans.filter((p) => p.create_invoices);
  if (!invoicePlans.length) return { invoicesCreated: 0 };
  return { invoicesCreated: await createDueInvoices(supabase, invoicePlans, today) };
}

// Skapar income-rader för alla passerade förfallodatum och flyttar fram
// next_due_date till nästa framtida datum. Idempotent via unikt index
// (recurring_income_id, date).
async function materializeIncome(supabase: SupabaseClient, plans: RecurringPlan[], today: string) {
  for (const r of plans) {
    const anchor = r.start_date ?? r.next_due_date;
    if (!anchor || anchor > today) continue;
    const months = monthsPer(r.frequency);

    const due: string[] = [];
    let nextDue: string | null = null;
    for (let k = 0; k < 620; k++) {
      const d = occurrenceISO(anchor, months, k);
      if (r.end_date && d > r.end_date) break;
      if (d > today) {
        nextDue = d;
        break;
      }
      due.push(d);
    }

    if (due.length) {
      const { error } = await supabase.from("income").upsert(
        due.map((date) => ({
          description: r.description,
          amount_sek: r.amount_sek,
          source: r.source,
          customer_id: r.customer_id,
          project_id: r.project_id,
          bank_account_id: r.bank_account_id,
          date,
          status: "pending",
          recurring_income_id: r.id,
        })),
        { onConflict: "recurring_income_id,date", ignoreDuplicates: true },
      );
      if (error) continue;
    }
    if (nextDue !== (r.next_due_date ?? null)) {
      await supabase.from("recurring_income").update({ next_due_date: nextDue }).eq("id", r.id);
    }
  }
}

async function fetchContext(supabase: SupabaseClient, customerIds: string[]) {
  const [customers, settings] = await Promise.all([
    customerIds.length
      ? supabase.from("customers").select("id,name,org_number,address,contact_person").in("id", customerIds)
      : Promise.resolve({ data: [] as CustomerSnapshot[] }),
    supabase.from("company_settings").select("payment_terms_days").eq("id", 1).maybeSingle(),
  ]);
  const terms = Number(settings.data?.payment_terms_days);
  return {
    customers: new Map(((customers.data ?? []) as CustomerSnapshot[]).map((c) => [c.id, c])),
    defaultTerms: Number.isFinite(terms) && terms >= 0 ? terms : 30,
  };
}

// Fakturautkastet för en period — eller, med periods > 1, för flera perioder
// i följd: `period` är då hela spannet och raderna får antalet × periods.
// Kunduppgifterna kopieras in (som när en faktura skapas för hand) så att
// fakturan inte ändras om kunden redigeras.
function invoiceRow(
  plan: RecurringPlan,
  period: Period,
  customer: CustomerSnapshot,
  defaultTerms: number,
  today: string,
  periods = 1,
) {
  const items = combineLines(planLines(plan), periods).map((l) => ({ ...l, id: newLineId() }));
  const totals = computeInvoiceTotals(items, plan.vat_rate ?? 25, plan.currency ?? "SEK");
  const terms = plan.payment_terms_days ?? defaultTerms;
  const periodEnd = plan.end_date && period.end > plan.end_date ? plan.end_date : period.end;
  return {
    status: "draft",
    customer_id: customer.id,
    customer_name: customer.name,
    customer_org_number: customer.org_number || null,
    customer_address: customer.address || null,
    reference: customer.contact_person || null,
    our_reference: plan.our_reference || null,
    issued_at: today,
    payment_terms_days: terms,
    due_date: addDaysISO(today, terms),
    period_start: period.start,
    period_end: periodEnd,
    items,
    vat_rate: plan.vat_rate ?? 25,
    currency: plan.currency ?? "SEK",
    net_amount: totals.net,
    vat_amount: totals.vat,
    amount_sek: totals.toPay,
    message: plan.invoice_message || null,
    notes:
      periods > 1
        ? `Samlingsfaktura från återkommande fakturering: ${plan.description} — ${periods} perioder (${periodName({ start: period.start, end: periodEnd })}).`
        : `Skapad automatiskt från återkommande fakturering: ${plan.description}.`,
    offer_id: plan.offer_id ?? null,
    agreement_id: plan.agreement_id ?? null,
    project_id: plan.project_id,
    bank_account_id: plan.bank_account_id,
    recurring_income_id: plan.id,
    // Mottagaren för fakturamejlet (0038) — bara när planen har en, så att
    // genereringen fungerar även innan migrationen körts.
    ...(plan.email_to ? { email_to: plan.email_to } : {}),
  };
}

// Upsert mot (recurring_income_id, period_start): körs två sidladdningar
// samtidigt blir det ändå bara ett utkast per period.
async function insertPeriodInvoice(supabase: SupabaseClient, row: ReturnType<typeof invoiceRow>) {
  return supabase
    .from("invoices")
    .upsert(row, { onConflict: "recurring_income_id,period_start", ignoreDuplicates: true })
    .select("id");
}

// Leveransperioderna för fakturor som planerna redan har, från `from` och
// framåt — det genereringen behöver för att inte fakturera en period som en
// samlingsfaktura (eller en faktura vars period har förlängts) redan täcker.
async function fetchInvoicedRanges(
  supabase: SupabaseClient,
  planIds: string[],
  from: string | null,
): Promise<Map<string, InvoicedRange[]>> {
  const byPlan = new Map<string, InvoicedRange[]>();
  if (!planIds.length) return byPlan;
  let query = supabase
    .from("invoices")
    .select("recurring_income_id,period_start,period_end")
    .in("recurring_income_id", planIds)
    .not("period_start", "is", null)
    .order("period_start", { ascending: false });
  if (from) query = query.gte("period_end", from);
  const { data } = await query;
  for (const row of (data ?? []) as (InvoicedRange & { recurring_income_id: string })[]) {
    byPlan.set(row.recurring_income_id, [...(byPlan.get(row.recurring_income_id) ?? []), row]);
  }
  return byPlan;
}

async function createDueInvoices(supabase: SupabaseClient, plans: RecurringPlan[], today: string): Promise<number> {
  const ctx = await fetchContext(supabase, [...new Set(plans.map((p) => p.customer_id).filter(Boolean) as string[])]);
  // Bara fakturor som slutar på eller efter den tidigaste markören kan täcka
  // en period som genereringen tittar på.
  const markers = plans.map((p) => p.next_due_date ?? p.start_date).filter(Boolean) as string[];
  const invoiced = await fetchInvoicedRanges(supabase, plans.map((p) => p.id), markers.sort()[0] ?? null);
  let created = 0;

  for (const plan of plans) {
    const customer = plan.customer_id ? ctx.customers.get(plan.customer_id) : undefined;
    if (!customer || planLines(plan).length === 0) continue;
    const anchor = plan.start_date ?? plan.next_due_date;
    if (!anchor) continue;

    let cursor = plan.next_due_date;
    for (let n = 0; n < MAX_INVOICES_PER_PLAN; n++) {
      const next = nextInvoicePeriod({ ...plan, next_due_date: cursor });
      if (!next) {
        // Slut på planen: markören pekar på första perioden efter slutdatum,
        // så serien fortsätter rätt om slutdatumet flyttas fram.
        cursor = periodAt(anchor, plan.frequency, periodIndexAfterEnd(plan, anchor)).start;
        break;
      }
      cursor = next.period.start;
      // Redan fakturerad, t.ex. på en samlingsfaktura — vidare till nästa period.
      if (invoiceCovering(invoiced.get(plan.id) ?? [], next.period.start)) {
        cursor = periodAt(anchor, plan.frequency, next.index + 1).start;
        continue;
      }
      if (next.invoiceDate > today) break;
      const { data, error } = await insertPeriodInvoice(
        supabase,
        invoiceRow(plan, next.period, customer, ctx.defaultTerms, today),
      );
      if (error) break;
      created += data?.length ?? 0;
      cursor = periodAt(anchor, plan.frequency, next.index + 1).start;
    }

    if (cursor && cursor !== plan.next_due_date) {
      await supabase.from("recurring_income").update({ next_due_date: cursor }).eq("id", plan.id);
    }
  }
  return created;
}

function periodIndexAfterEnd(plan: RecurringPlan, anchor: string): number {
  const months = monthsPer(plan.frequency);
  let k = 0;
  while (k < 1200 && plan.end_date && occurrenceISO(anchor, months, k) <= plan.end_date) k++;
  return k;
}

// "Fakturera nu": skapar utkastet för nästa period direkt, oavsett när det
// annars skulle ha skapats, och flyttar fram markören. Returnerar fakturans id.
export async function invoiceNextPeriodNow(
  supabase: SupabaseClient,
  plan: RecurringPlan,
): Promise<{ invoiceId: string | null; error: string | null }> {
  const next = nextInvoicePeriod(plan);
  if (!next) return { invoiceId: null, error: "Planen har inga fler perioder att fakturera." };
  if (!plan.customer_id) return { invoiceId: null, error: "Planen saknar kund." };
  if (planLines(plan).length === 0) return { invoiceId: null, error: "Planen saknar fakturarader." };
  const ctx = await fetchContext(supabase, [plan.customer_id]);
  const customer = ctx.customers.get(plan.customer_id);
  if (!customer) return { invoiceId: null, error: "Kunden hittades inte." };

  const anchor = (plan.start_date ?? plan.next_due_date)!;
  const { data, error } = await insertPeriodInvoice(
    supabase,
    invoiceRow(plan, next.period, customer, ctx.defaultTerms, todayISO()),
  );
  if (error) return { invoiceId: null, error: error.message };

  await supabase
    .from("recurring_income")
    .update({ next_due_date: periodAt(anchor, plan.frequency, next.index + 1).start })
    .eq("id", plan.id);

  let invoiceId = data?.[0]?.id ?? null;
  if (!invoiceId) {
    // Perioden var redan fakturerad (t.ex. markören hade flyttats bakåt).
    const { data: existing } = await supabase
      .from("invoices")
      .select("id")
      .eq("recurring_income_id", plan.id)
      .eq("period_start", next.period.start)
      .maybeSingle();
    invoiceId = existing?.id ?? null;
  }
  return { invoiceId, error: null };
}

// "Samlingsfaktura": ett utkast för flera perioder i följd — t.ex. fyra
// månader som aldrig fakturerades. Raderna får antalet × antal perioder och
// leveransperioden går från första periodens start till sista periodens slut.
// Markören flyttas förbi perioderna om den stod på någon av dem; perioderna
// räknas som fakturerade så länge fakturan finns kvar.
export async function invoicePeriodsNow(
  supabase: SupabaseClient,
  plan: RecurringPlan,
  periods: Period[],
): Promise<{ invoiceId: string | null; error: string | null }> {
  const fail = (error: string) => ({ invoiceId: null, error });
  const sorted = [...periods].sort((a, b) => a.start.localeCompare(b.start));
  if (sorted.length === 0) return fail("Välj minst en period att fakturera.");
  if (!periodsInSequence(sorted)) {
    return fail("Perioderna måste följa direkt på varandra — en faktura har en sammanhängande leveransperiod.");
  }
  if (!plan.customer_id) return fail("Planen saknar kund.");
  if (planLines(plan).length === 0) return fail("Planen saknar fakturarader.");
  const span: Period = { start: sorted[0].start, end: sorted[sorted.length - 1].end };
  if (plan.end_date && span.start > plan.end_date) return fail("Perioderna ligger efter planens slutdatum.");

  const [ctx, existing] = await Promise.all([
    fetchContext(supabase, [plan.customer_id]),
    supabase
      .from("invoices")
      .select("number,period_start,period_end")
      .eq("recurring_income_id", plan.id)
      .not("period_start", "is", null)
      // Från markören om den ligger före perioderna, så att den kan flyttas rätt.
      .gte("period_end", [span.start, plan.next_due_date ?? span.start].sort()[0]),
  ]);
  if (existing.error) return fail(existing.error.message);
  const customer = ctx.customers.get(plan.customer_id);
  if (!customer) return fail("Kunden hittades inte.");
  const ranges = (existing.data ?? []) as (InvoicedRange & { number: string })[];
  for (const p of sorted) {
    const hit = invoiceCovering(ranges, p.start);
    if (hit) return fail(`${periodName(p)} är redan fakturerad (${hit.number}).`);
  }

  const { data, error } = await supabase
    .from("invoices")
    .insert(invoiceRow(plan, span, customer, ctx.defaultTerms, todayISO(), sorted.length))
    .select("id")
    .single();
  if (error || !data) {
    // Unikt index (recurring_income_id, period_start): någon hann före.
    if (error?.code === "23505") return fail(`${periodName(sorted[0])} är redan fakturerad.`);
    return fail(error?.message ?? "Kunde inte skapa fakturan.");
  }

  // Markören: första perioden från den nuvarande som inte är fakturerad.
  const anchor = plan.start_date ?? plan.next_due_date;
  if (anchor) {
    const covered = [...ranges, { period_start: span.start, period_end: span.end }];
    let next = nextInvoicePeriod(plan);
    for (let n = 0; next && invoiceCovering(covered, next.period.start) && n < 240; n++) {
      next = nextInvoicePeriod({ ...plan, next_due_date: periodAt(anchor, plan.frequency, next.index + 1).start });
    }
    const marker = next
      ? next.period.start
      : periodAt(anchor, plan.frequency, periodIndexAfterEnd(plan, anchor)).start;
    if (marker !== plan.next_due_date) {
      await supabase.from("recurring_income").update({ next_due_date: marker }).eq("id", plan.id);
    }
  }
  return { invoiceId: data.id as string, error: null };
}
