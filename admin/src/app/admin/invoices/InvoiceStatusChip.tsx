import { Chip } from "@/components/Chip";
import { INVOICE_STATUS, effectiveStatus } from "@/lib/invoice";

// Statuschip med framräknade lägen: "Förfallen" för skickade fakturor efter
// förfallodagen och "Schemalagd" för utkast som mejlas på sitt fakturadatum.
export function InvoiceStatusChip({
  invoice,
}: {
  invoice: {
    status: string | null;
    due_date: string | null;
    credited_invoice_id?: string | null;
    send_on_issue_date?: boolean | null;
  };
}) {
  if (invoice.status === "draft" && invoice.send_on_issue_date) return <Chip tone="teal">Schemalagd</Chip>;
  const info = INVOICE_STATUS[effectiveStatus(invoice)];
  return <Chip tone={info.tone}>{info.label}</Chip>;
}
