"use client";
import { Ban, Check } from "lucide-react";
import { typedNumber } from "@/core/amounts";
import { Decimal, formatMoney } from "@/core/money";
import { ConfirmActions } from "@/ui/confirm-actions";
import { Form } from "@/ui/form";
import { addCredit, cancelCredit, cancelInvoice, confirmInvoice, saveInvoice } from "../actions";
import { creditSchema, invoiceSchema, type InvoiceValues } from "../schemas";

type InvoiceActionsProps = {
  id: string;
  canConfirm?: boolean;
  canCancel?: boolean;
  /** Con cambios sin guardar se confirmaría algo distinto a lo que se ve. */
  disabled?: boolean;
};

export function InvoiceActions({ id, canConfirm, canCancel, disabled }: InvoiceActionsProps) {
  return (
    <ConfirmActions
      disabled={disabled}
      title={disabled ? "Guarda o descarta los cambios primero" : undefined}
      actions={[
        ...(canConfirm
          ? [
              {
                label: "Confirmar factura",
                accept: "Confirmar",
                icon: <Check size={15} aria-hidden="true" />,
                run: () => confirmInvoice(id),
              },
            ]
          : []),
        ...(canCancel
          ? [
              {
                label: "Cancelar factura",
                accept: "Sí, cancelar factura",
                danger: true,
                icon: <Ban size={15} aria-hidden="true" />,
                run: (confirmed: boolean) => cancelInvoice({ id, confirmed }),
              },
            ]
          : []),
      ]}
    />
  );
}

type InvoiceFormProps = {
  id?: string;
  purchaseId: string;
  values: InvoiceValues;
  /** Las que se pueden facturar, con lo que vale cada una. */
  receipts: { value: string; label: string; total: string }[];
  canConfirm: boolean;
};

export function InvoiceForm({ id, purchaseId, values, receipts, canConfirm }: InvoiceFormProps) {
  return (
    <Form
      schema={invoiceSchema}
      defaultValues={values}
      fields={[
        {
          name: "receiptIds",
          label: "Recepciones",
          section: "Lo que factura",
          type: "tags",
          options: receipts,
        },
        {
          name: "total",
          label: "Total de la factura",
          type: "money",
          help: (form) => {
            const [ids, total] = form.watch(["receiptIds", "total"]);
            const expected = receipts
              .filter((r) => ids.includes(r.value))
              .reduce((sum, r) => sum.plus(r.total), new Decimal(0));
            const difference = typedNumber(total).minus(expected);
            return `Lo recibido vale ${formatMoney(expected)} con impuestos.${
              total && !difference.isZero() ? ` Diferencia: ${formatMoney(difference)}.` : ""
            }`;
          },
        },
        {
          name: "differenceReason",
          label: "Motivo de la diferencia",
          help: "Obligatorio para confirmar si el total no coincide.",
        },
        { name: "reference", label: "Folio", section: "Datos de la factura" },
        { name: "date", label: "Fecha", type: "date" },
        { name: "uuid", label: "Folio fiscal", help: "Opcional" },
        { name: "notes", label: "Notas", type: "textarea", tab: true },
      ]}
      submitClean={!id}
      onSubmit={(values) => saveInvoice({ id: id ?? null, purchaseId, values })}
      successHref={(savedId) => (id ? undefined : `/facturas-proveedor/${savedId}`)}
      actions={(isDirty) =>
        id && <InvoiceActions id={id} canConfirm={canConfirm} canCancel disabled={isDirty} />
      }
    />
  );
}

type CreditFormProps = {
  invoiceId: string;
  /** Lo que vale lo devuelto sin nota. */
  amount: string;
  /** Lo que aún admite la factura. */
  limit: string;
  today: string;
};

export function CreditForm({ invoiceId, amount, limit, today }: CreditFormProps) {
  return (
    <Form
      schema={creditSchema}
      defaultValues={{
        amount,
        reason: amount && "Devolución de mercancía",
        date: today,
        reference: "",
      }}
      fields={[
        { name: "amount", label: "Importe", type: "money", help: `Con impuestos. Hasta ${limit}.` },
        { name: "reason", label: "Motivo" },
        { name: "date", label: "Fecha", type: "date" },
        { name: "reference", label: "Folio", help: "El del proveedor. Opcional." },
      ]}
      submitClean
      onSubmit={(values) => addCredit({ invoiceId, values })}
      successHref={`/facturas-proveedor/${invoiceId}`}
    />
  );
}

export function AnnulCreditButton({ id }: { id: string }) {
  return (
    <ConfirmActions
      size="btn-xs"
      actions={[
        {
          label: "Anular",
          accept: "Sí, anular",
          danger: true,
          run: (confirmed) => cancelCredit({ id, confirmed }),
        },
      ]}
    />
  );
}
