import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { today } from "@/core/dates";
import { CreditForm, getInvoice } from "@/modules/invoicing";
import { Sheet } from "@/ui/sheet";

export default async function SupplierCreditPage({
  params,
}: PageProps<"/facturas-proveedor/[id]/nota">) {
  const ctx = await pageContext("supplierInvoice.confirm");
  const { id } = await params;
  const invoice = await getInvoice(ctx, id);
  if (!invoice?.canCredit) notFound();
  return (
    <Sheet
      trail={[
        { href: "/facturas-proveedor", label: "Facturas de proveedor" },
        { href: `/facturas-proveedor/${id}`, label: invoice.folio },
      ]}
      title="Nota de crédito"
    >
      <CreditForm
        invoiceId={id}
        amount={invoice.missingCredit?.value ?? ""}
        limit={invoice.creditable}
        today={today()}
      />
    </Sheet>
  );
}
