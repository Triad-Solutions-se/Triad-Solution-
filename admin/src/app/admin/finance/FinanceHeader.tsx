import { PageHeader } from "@/components/PageHeader";
import { SectionTabs } from "@/components/SectionTabs";

const TABS = [
  { href: "/admin/finance", label: "Översikt", exact: true },
  { href: "/admin/finance/transactions", label: "Transaktioner" },
  { href: "/admin/finance/costs", label: "Kostnader" },
  { href: "/admin/finance/files", label: "Underlag" },
];

// Rubrik och flikar för Ekonomi: företagets kassa, bank och kostnader.
export function FinanceHeader({ right }: { right?: React.ReactNode }) {
  return (
    <>
      <PageHeader title="Ekonomi" subtitle="Kassa, bank och företagets kostnader." right={right} />
      <SectionTabs tabs={TABS} label="Ekonomi" />
    </>
  );
}
