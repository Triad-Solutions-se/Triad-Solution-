import { SectionTabs } from "@/components/SectionTabs";

const TABS = [
  { href: "/admin/bookkeeping", label: "Att godkänna", exact: true },
  { href: "/admin/bookkeeping/verifikationer", label: "Verifikationer" },
  { href: "/admin/bookkeeping/huvudbok", label: "Huvudbok" },
  { href: "/admin/bookkeeping/moms", label: "Moms" },
  { href: "/admin/bookkeeping/kundfordringar", label: "Kundfordringar" },
  { href: "/admin/bookkeeping/rapporter", label: "Rapporter" },
  { href: "/admin/bookkeeping/installningar", label: "Inställningar" },
];

export function BookkeepingTabs() {
  return <SectionTabs tabs={TABS} label="Bokföring" />;
}
