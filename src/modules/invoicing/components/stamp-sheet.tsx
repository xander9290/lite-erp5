import Link from "next/link";
import { notFound } from "next/navigation";
import type { ComponentProps, ReactNode } from "react";
import { pageContext } from "@/core/context";
import { can } from "@/core/permissions";
import { TAX_REGIMES } from "@/core/sat";
import { Facts, Rows } from "@/ui/document-view";
import { Sheet } from "@/ui/sheet";
import type { Target } from "../drafts";
import { invoicePreview } from "../sale-queries";
import { SALE_INVOICE_KINDS } from "../schemas";
import { StampCreditForm, StampForm, StampPaymentForm } from "./sale-invoice-forms";

/** Todo lo que falta, para corregirlo de una vez. */
export function Missing({ items, children }: { items: string[]; children?: ReactNode }) {
  return (
    <div role="alert" className="m-3 alert items-start alert-warning">
      <div>
        <p className="font-semibold">Falta para poder timbrar:</p>
        <ul className="list-disc pl-5">
          {items.map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ul>
        {children}
      </div>
    </div>
  );
}

/** Las facturas que cubre un complemento. */
export function DocumentRows({
  rows,
}: {
  rows: NonNullable<Awaited<ReturnType<typeof invoicePreview>>>["documents"];
}) {
  return (
    <Rows
      rows={rows.map((d) => ({ ...d, id: d.uuid }))}
      columns={[
        { label: "Factura", render: (d) => d.folio },
        { label: "Parcialidad", render: (d) => d.installment, numeric: true },
        { label: "Saldo anterior", render: (d) => d.before, numeric: true },
        { label: "Pagado", render: (d) => d.paid, numeric: true },
        { label: "Saldo por pagar", render: (d) => d.left, numeric: true },
      ]}
    />
  );
}

/** Pantalla para timbrar un comprobante. `counter`: la ruta, si se timbra desde la caja. */
export async function StampSheet({
  target,
  counter,
}: {
  target: Target;
  counter?: ComponentProps<typeof Sheet>["trail"];
}) {
  const ctx = await pageContext(counter ? "pos.use" : "sale.stamp");
  const preview = await invoicePreview(ctx, target);
  if (!preview) notFound();
  const { cfdi, missing, error, values, replaced } = preview;
  const { replacesId, kind } = target;
  const { paymentForm } = values;
  return (
    <Sheet
      trail={counter ?? preview.trail}
      title={
        replaced
          ? `Sustituir ${replaced}`
          : kind === "SALE"
            ? "Facturar"
            : `Timbrar ${SALE_INVOICE_KINDS[kind].toLowerCase()}`
      }
    >
      {cfdi && (
        <Facts
          items={[
            ["Cliente", cfdi.Receptor.Nombre],
            ["RFC", cfdi.Receptor.Rfc],
            ["Régimen", TAX_REGIMES[cfdi.Receptor.RegimenFiscalReceptor]],
            ["Código postal", cfdi.Receptor.DomicilioFiscalReceptor],
            [
              "Se factura",
              kind === "SALE" && (preview.owed ? "En parcialidades (PPD)" : "Ya cobrada (PUE)"),
            ],
            [kind === "SALE" ? "Total" : "Importe", preview.total],
          ]}
        />
      )}
      {error ? (
        <p role="alert" className="m-3 alert alert-warning">
          {error}
        </p>
      ) : missing.length > 0 ? (
        <Missing items={missing}>
          {can(ctx.permissions, "contact.read") && (
            <Link href={`/contactos/clientes/${preview.customerId}`} className="link">
              Abrir el cliente
            </Link>
          )}
        </Missing>
      ) : target.kind === "SALE" ? (
        <StampForm
          saleId={target.saleId}
          replacesId={replacesId}
          values={values}
          owed={preview.owed}
          atCounter={!!counter}
        />
      ) : target.kind === "PAYMENT" ? (
        <StampPaymentForm
          paymentId={target.paymentId}
          replacesId={replacesId}
          paymentForm={paymentForm}
        />
      ) : (
        <StampCreditForm
          saleId={target.saleId}
          returnId={target.returnId}
          replacesId={replacesId}
          paymentForm={paymentForm}
        />
      )}
      {preview.documents.length > 0 && <DocumentRows rows={preview.documents} />}
    </Sheet>
  );
}
