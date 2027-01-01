import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { CancelForm, getSaleInvoice } from "@/modules/invoicing";
import { Sheet } from "@/ui/sheet";

export default async function CancelInvoicePage({ params }: PageProps<"/facturas/[id]/cancelar">) {
  const ctx = await pageContext("sale.cancelInvoice");
  const { id } = await params;
  const invoice = await getSaleInvoice(ctx, id);
  if (invoice?.status !== "STAMPED") notFound();
  return (
    <Sheet
      trail={[
        { href: "/facturas", label: "Facturas de venta" },
        { href: `/facturas/${id}`, label: invoice.folio },
      ]}
      title="Cancelar ante el SAT"
    >
      <CancelForm
        id={id}
        replacement={invoice.replacement?.folio}
        isGlobal={invoice.kind === "GLOBAL"}
        successHref={`/facturas/${id}`}
      />
    </Sheet>
  );
}
