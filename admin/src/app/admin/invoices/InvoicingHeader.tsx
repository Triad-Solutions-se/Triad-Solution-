import { PageHeader } from "@/components/PageHeader";
import { SectionTabs } from "@/components/SectionTabs";

const TABS = [
  { href: "/admin/invoices", label: "Fakturor", exact: true },
  { href: "/admin/invoices/recurring", label: "Återkommande" },
  { href: "/admin/invoices/customers", label: "Kunder" },
];

// Rubrik och flikar för Fakturering: allt som rör pengar från kunder.
export function InvoicingHeader({ right }: { right?: React.ReactNode }) {
  return (
    <>
      <PageHeader title="Fakturering" subtitle="Fakturera kunder och följ upp betalningar." right={right} />
      <SectionTabs tabs={TABS} label="Fakturering" />
    </>
  );
}
