import Link from "next/link";
import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { can } from "@/core/permissions";
import { HistoryButton } from "@/modules/admin";
import { getPayment, PaymentActions } from "@/modules/invoicing";
import { Amounts, Facts, Rows } from "@/ui/document-view";
import { Related } from "@/ui/related";
import { Sheet, SheetActions } from "@/ui/sheet";
import { Steps } from "@/ui/steps";

export default async function PaymentPage({ params }: PageProps<"/pagos/[id]">) {
  const ctx = await pageContext("supplierInvoice.read");
  const { id } = await params;
  const payment = await getPayment(ctx, id);
  if (!payment) notFound();
  return (
    <Sheet
      create={can(ctx.permissions, "supplierInvoice.pay") && "/pagos/nuevo"}
      trail={[{ href: "/pagos", label: "Pagos" }]}
      title={payment.folio}
      tools={
        can(ctx.permissions, "audit.read") && <HistoryButton entity="supplierPayment" id={id} />
      }
      status={
        <>
          <Steps
            cancelled={payment.cancelled}
            steps={payment.cancelled ? ["Registrado", "Anulado"] : ["Registrado"]}
            current={payment.cancelled ? 1 : 0}
          />
          <Related
            items={[
              can(ctx.permissions, "contact.read") && {
                href: `/contactos/proveedores/${payment.supplierId}`,
                label: "Proveedor",
              },
            ]}
          />
        </>
      }
    >
      <SheetActions>
        {!payment.cancelled && can(ctx.permissions, "supplierInvoice.pay") && (
          <PaymentActions id={id} />
        )}
      </SheetActions>
      <Facts
        items={[
          ["Proveedor", payment.supplier],
          ["Fecha", payment.date],
          ["Tipo", payment.kind],
          ["Forma de pago", payment.method],
          ["Referencia", payment.reference],
        ]}
      />
      <Rows
        rows={payment.lines}
        columns={[
          {
            label: "Factura",
            render: (l) => (
              <Link
                href={`/facturas-proveedor/${l.id}`}
                className="hover:text-primary hover:underline"
              >
                {l.folio}
              </Link>
            ),
          },
          { label: "Folio del proveedor", render: (l) => l.reference },
          { label: "Fecha", render: (l) => l.date },
          { label: "Importe", render: (l) => l.amount, numeric: true },
        ]}
      />
      <Amounts items={[{ name: "Total", amount: payment.amount }]} />
    </Sheet>
  );
}
