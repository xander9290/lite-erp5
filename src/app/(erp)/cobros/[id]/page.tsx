import Link from "next/link";
import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { can } from "@/core/permissions";
import { HistoryButton } from "@/modules/admin";
import { missingComplements, paymentInvoices, SALE_INVOICE_STATUSES } from "@/modules/invoicing";
import { AnnulButton, getCollection } from "@/modules/sales";
import { Amounts, Facts, Rows } from "@/ui/document-view";
import { Related } from "@/ui/related";
import { Sheet, SheetActions } from "@/ui/sheet";
import { Steps } from "@/ui/steps";

export default async function CollectionPage({ params }: PageProps<"/cobros/[id]">) {
  const ctx = await pageContext("saleInvoice.read");
  const { id } = await params;
  const payment = await getCollection(ctx, id);
  if (!payment) notFound();
  const [missing, invoices] = await Promise.all([
    missingComplements(ctx),
    paymentInvoices(ctx, id),
  ]);
  const needsComplement = missing.has(id);
  return (
    <Sheet
      create={can(ctx.permissions, "sale.collect") && "/cobros/nuevo"}
      trail={[{ href: "/cobros", label: "Cobros" }]}
      title={payment.folio}
      tools={can(ctx.permissions, "audit.read") && <HistoryButton entity="payment" id={id} />}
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
                href: `/contactos/clientes/${payment.customerId}`,
                label: "Cliente",
              },
              ...invoices.map((i) => ({
                href: `/facturas/${i.id}`,
                label: `Complemento ${i.folio}${i.status === "STAMPED" ? "" : ` (${SALE_INVOICE_STATUSES[i.status].toLowerCase()})`}`,
              })),
            ]}
          />
        </>
      }
    >
      <SheetActions>
        {needsComplement && can(ctx.permissions, "sale.stamp") && (
          <Link href={`/cobros/${id}/complemento`} className="btn btn-primary btn-sm">
            Timbrar complemento
          </Link>
        )}
        {!payment.cancelled && can(ctx.permissions, "sale.collect") && (
          <AnnulButton id={id} kind="payment" />
        )}
      </SheetActions>
      {needsComplement && (
        <p role="status" className="m-3 mb-0 alert alert-warning">
          Falta timbrar su complemento de pago. El SAT lo pide a más tardar el{" "}
          {payment.deadline.label}.
        </p>
      )}
      <Facts
        items={[
          ["Cliente", payment.customer],
          ["Fecha", payment.date],
          ["Tipo", payment.type],
          ["Forma de pago", payment.method],
          ["Referencia", payment.reference],
          ["Turno de caja", payment.shift],
        ]}
      />
      <Rows
        rows={payment.lines}
        columns={[
          {
            label: "Venta",
            render: (l) => (
              <Link href={`/ventas/${l.id}`} className="link">
                {l.folio}
              </Link>
            ),
          },
          { label: "Fecha", render: (l) => l.date },
          { label: "Total de la venta", render: (l) => l.total, numeric: true },
          { label: "Importe", render: (l) => l.amount, numeric: true },
        ]}
      />
      <Amounts items={[{ name: "Total", amount: payment.amount }]} />
    </Sheet>
  );
}
