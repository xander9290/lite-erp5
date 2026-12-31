import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { pageContext } from "@/core/context";
import { can } from "@/core/permissions";
import { TAX_REGIMES } from "@/core/sat";
import { Facts } from "@/ui/document-view";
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

/** Pantalla para timbrar un comprobante de una venta. */
export async function StampSheet({ target }: { target: Target }) {
  const ctx = await pageContext("sale.stamp");
  const preview = await invoicePreview(ctx, target);
  if (!preview) notFound();
  const { cfdi, missing, error, values, replaced } = preview;
  const { saleId, replacesId, kind } = target;
  const of = { saleId, replacesId, paymentForm: values.paymentForm };
  return (
    <Sheet
      trail={[
        { href: "/ventas", label: "Ventas" },
        { href: `/ventas/${saleId}`, label: preview.sale },
      ]}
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
        <StampForm saleId={saleId} replacesId={replacesId} values={values} owed={preview.owed} />
      ) : target.kind === "PAYMENT" ? (
        <StampPaymentForm {...of} paymentId={target.paymentId} />
      ) : (
        <StampCreditForm {...of} returnId={target.returnId} />
      )}
    </Sheet>
  );
}
