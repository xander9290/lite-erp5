import { redirect } from "next/navigation";
import { pageContext } from "@/core/context";
import { today } from "@/core/dates";
import { listParams } from "@/core/list";
import { billableReceipts, InvoiceForm, invoicedPurchase } from "@/modules/invoicing";
import { Facts } from "@/ui/document-view";
import { Sheet } from "@/ui/sheet";
import { Steps } from "@/ui/steps";

export default async function NewSupplierInvoicePage({
  searchParams,
}: PageProps<"/facturas-proveedor/nuevo">) {
  const ctx = await pageContext("supplierInvoice.write");
  const { filters } = await listParams(searchParams, ["compra", "recepcion"]);
  const purchase = await invoicedPurchase(ctx, filters.compra);
  const receipts = purchase ? await billableReceipts(ctx, purchase.id) : [];
  // Toda factura parte de algo recibido: se elige de la lista.
  if (!purchase || !receipts.length) redirect("/sin-factura");
  const chosen = receipts.filter((r) => !filters.recepcion || r.value === filters.recepcion);
  return (
    <Sheet
      trail={[{ href: "/facturas-proveedor", label: "Facturas de proveedor" }]}
      title="Nueva factura"
      status={<Steps steps={["Borrador", "Confirmada", "Pagada"]} current={0} />}
    >
      <Facts
        items={[
          ["Proveedor", purchase.supplierName],
          ["Compra", purchase.folio],
        ]}
      />
      <InvoiceForm
        purchaseId={purchase.id}
        receipts={receipts}
        values={{
          receiptIds: chosen.map((r) => r.value),
          // Al recibir se pudo anotar el folio de la factura.
          reference: chosen.find((r) => r.reference)?.reference ?? "",
          uuid: "",
          date: today(),
          total: "",
          differenceReason: "",
          notes: "",
        }}
        canConfirm={false}
      />
    </Sheet>
  );
}
