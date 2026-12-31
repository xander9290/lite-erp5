import Link from "next/link";
import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { can } from "@/core/permissions";
import { HistoryButton } from "@/modules/admin";
import {
  AnnulCreditButton,
  billableReceipts,
  getInvoice,
  InvoiceActions,
  InvoiceForm,
} from "@/modules/invoicing";
import { Amounts, Facts, Rows } from "@/ui/document-view";
import { Related } from "@/ui/related";
import { Sheet, SheetActions } from "@/ui/sheet";
import { Steps } from "@/ui/steps";

export default async function SupplierInvoicePage({
  params,
}: PageProps<"/facturas-proveedor/[id]">) {
  const ctx = await pageContext("supplierInvoice.read");
  const { id } = await params;
  const invoice = await getInvoice(ctx, id);
  if (!invoice) notFound();
  const isDraft = invoice.status === "DRAFT";
  const isConfirmed = invoice.status === "CONFIRMED";
  const canWrite = can(ctx.permissions, "supplierInvoice.write");
  const canConfirm = can(ctx.permissions, "supplierInvoice.confirm");
  const header = {
    trail: [{ href: "/facturas-proveedor", label: "Facturas de proveedor" }],
    title: invoice.folio,
    tools: can(ctx.permissions, "audit.read") && <HistoryButton entity="supplierInvoice" id={id} />,
    status: (
      <>
        {invoice.status === "CANCELLED" ? (
          <Steps cancelled steps={["Borrador", "Cancelada"]} current={1} />
        ) : (
          <Steps
            steps={["Borrador", "Confirmada", "Pagada"]}
            current={isDraft ? 0 : invoice.balanceSign > 0 ? 1 : 2}
          />
        )}
        <Related
          items={[
            can(ctx.permissions, "contact.read") && {
              href: `/contactos/proveedores/${invoice.supplierId}`,
              label: "Proveedor",
            },
            can(ctx.permissions, "purchase.read") && {
              href: `/compras/${invoice.purchaseId}`,
              label: `Compra ${invoice.purchase}`,
            },
          ]}
        />
      </>
    ),
  };

  if (isDraft && canWrite)
    return (
      <Sheet {...header}>
        <Facts
          items={[
            ["Proveedor", invoice.supplier],
            ["Compra", invoice.purchase],
          ]}
        />
        <InvoiceForm
          id={id}
          purchaseId={invoice.purchaseId}
          values={invoice.values}
          receipts={await billableReceipts(ctx, invoice.purchaseId, id)}
          canConfirm={canConfirm}
        />
      </Sheet>
    );

  return (
    <Sheet
      {...header}
      below={
        <>
          {invoice.payments.length > 0 && (
            <Sheet title="Pagos">
              <Rows
                rows={invoice.payments}
                dimmed={(p) => p.cancelled}
                columns={[
                  {
                    label: "Folio",
                    render: (p) => (
                      <Link href={`/pagos/${p.id}`} className="hover:text-primary hover:underline">
                        {p.folio}
                      </Link>
                    ),
                  },
                  { label: "Fecha", render: (p) => p.date },
                  { label: "Forma de pago", render: (p) => p.method },
                  { label: "Referencia", render: (p) => p.reference },
                  { label: "Importe", render: (p) => p.amount, numeric: true },
                ]}
                action={(p) => p.cancelled && "Anulado"}
              />
            </Sheet>
          )}
          {invoice.credits.length > 0 && (
            <Sheet title="Notas de crédito">
              <Rows
                rows={invoice.credits}
                dimmed={(c) => c.cancelled}
                columns={[
                  { label: "Folio", render: (c) => c.folio },
                  { label: "Folio del proveedor", render: (c) => c.reference },
                  { label: "Fecha", render: (c) => c.date },
                  { label: "Motivo", render: (c) => c.reason },
                  { label: "Importe", render: (c) => c.amount, numeric: true },
                ]}
                action={(c) =>
                  c.cancelled ? "Anulada" : canConfirm && <AnnulCreditButton id={c.id} />
                }
              />
            </Sheet>
          )}
        </>
      }
    >
      <SheetActions>
        {isConfirmed &&
          invoice.balanceSign !== 0 &&
          can(ctx.permissions, "supplierInvoice.pay") && (
            <Link
              href={`/pagos/nuevo?proveedor=${invoice.supplierId}&factura=${id}`}
              className="btn btn-primary btn-sm"
            >
              {invoice.balanceSign > 0 ? "Pagar" : "Usar saldo a favor"}
            </Link>
          )}
        {invoice.canCredit && canConfirm && (
          <Link href={`/facturas-proveedor/${id}/nota`} className="btn btn-secondary btn-sm">
            Nota de crédito
          </Link>
        )}
        <InvoiceActions
          id={id}
          canConfirm={isDraft && canConfirm}
          canCancel={isConfirmed && canConfirm}
        />
      </SheetActions>
      {isConfirmed && invoice.missingCredit && (
        <p role="status" className="alert m-3 alert-warning">
          Devolviste mercancía por {invoice.missingCredit.label} y falta su nota de crédito.
        </p>
      )}
      <Facts
        items={[
          ["Proveedor", invoice.supplier],
          ["Folio del proveedor", invoice.reference],
          ["Folio fiscal", invoice.uuid],
          ["Fecha", invoice.date],
          ["Vence", invoice.dueDate && `${invoice.dueDate}${invoice.overdue ? " (vencida)" : ""}`],
          ["Diferencia", invoice.difference],
          ["Motivo de la diferencia", invoice.difference && invoice.differenceReason],
        ]}
        notes={invoice.notes}
      />
      <Rows
        rows={invoice.receipts}
        columns={[
          { label: "Recepción", render: (r) => r.folio },
          { label: "Recibida", render: (r) => r.date },
          { label: "Referencia", render: (r) => r.reference },
        ]}
      />
      <Amounts
        items={[
          { name: "Lo recibido", amount: invoice.expected },
          { name: "Total de la factura", amount: invoice.total },
          ...(isConfirmed
            ? [
                {
                  name: invoice.balanceSign < 0 ? "A favor" : "Por pagar",
                  amount: invoice.balance,
                },
              ]
            : []),
        ]}
      />
    </Sheet>
  );
}
