"use client";
import { Ban, Check, Printer } from "lucide-react";
import { ConfirmActions } from "@/ui/confirm-actions";
import { Form, type Option } from "@/ui/form";
import {
  addPayment,
  addReturn,
  cancelPayment,
  cancelReturn,
  cancelSale,
  confirmSale,
} from "../actions";
import { PAYMENT_METHODS, paymentSchema, returnSchema } from "../schemas";

type SaleActionsProps = {
  id: string;
  canConfirm?: boolean;
  canCancel?: boolean;
  /** Con cambios sin guardar se confirmaría algo distinto a lo que se ve. */
  disabled?: boolean;
};

export function SaleActions({ id, canConfirm, canCancel, disabled }: SaleActionsProps) {
  return (
    <>
      <a
        href={`/imprimir/ventas/${id}`}
        target="_blank"
        rel="noreferrer"
        className="btn btn-ghost btn-sm"
      >
        <Printer size={15} aria-hidden="true" />
        Imprimir
      </a>
      <ConfirmActions
        disabled={disabled}
        title={disabled ? "Guarda o descarta los cambios primero" : undefined}
        actions={[
          ...(canConfirm
            ? [
                {
                  label: "Confirmar venta",
                  accept: "Confirmar de todos modos",
                  icon: <Check size={15} aria-hidden="true" />,
                  run: (confirmed: boolean) => confirmSale({ id, confirmed }),
                },
              ]
            : []),
          ...(canCancel
            ? [
                {
                  label: "Cancelar venta",
                  accept: "Sí, cancelar venta",
                  danger: true,
                  icon: <Ban size={15} aria-hidden="true" />,
                  run: (confirmed: boolean) => cancelSale({ id, confirmed }),
                },
              ]
            : []),
        ]}
      />
    </>
  );
}

const ANNUL = { payment: cancelPayment, return: cancelReturn };

export function AnnulButton({ id, kind }: { id: string; kind: keyof typeof ANNUL }) {
  return (
    <ConfirmActions
      size="btn-xs"
      actions={[
        {
          label: "Anular",
          accept: "Sí, anular",
          danger: true,
          run: (confirmed) => ANNUL[kind]({ id, confirmed }),
        },
      ]}
    />
  );
}

type PaymentFormProps = {
  saleId: string;
  /** Saldo por cobrar, o a favor si es reembolso. */
  balance: string;
  refund: boolean;
  today: string;
};

export function PaymentForm({ saleId, balance, refund, today }: PaymentFormProps) {
  return (
    <Form
      schema={paymentSchema}
      defaultValues={{ amount: "", date: today, method: "CASH" as const, reference: "" }}
      fields={[
        {
          name: "amount",
          label: "Importe",
          inputMode: "decimal",
          help: `${refund ? "A favor del cliente" : "Pendiente"}: $${balance}.`,
        },
        { name: "date", label: "Fecha", type: "date" },
        {
          name: "method",
          label: "Forma de pago",
          type: "select",
          options: Object.entries(PAYMENT_METHODS).map(([value, label]) => ({ value, label })),
        },
        { name: "reference", label: "Referencia", help: "Opcional" },
      ]}
      onSubmit={(values) => addPayment({ saleId, values, refund })}
      successHref={`/ventas/${saleId}`}
    />
  );
}

type ReturnFormProps = {
  saleId: string;
  warehouseId: string;
  warehouses: Option[];
  /** Lo que aún se puede devolver. */
  lines: { id: string; label: string; left: string }[];
};

export function ReturnForm({ saleId, warehouseId, warehouses, lines }: ReturnFormProps) {
  return (
    <Form
      schema={returnSchema}
      defaultValues={{
        warehouseId,
        reason: "",
        quantities: Object.fromEntries(lines.map((l) => [l.id, ""])),
      }}
      fields={[
        { name: "reason", label: "Motivo" },
        { name: "warehouseId", label: "Entra a", type: "select", options: warehouses },
        ...lines.map((l, i) => ({
          name: `quantities.${l.id}` as const,
          label: l.label,
          section: i ? undefined : "Cantidad que devuelve",
          inputMode: "decimal" as const,
          help: `Hasta ${l.left}.`,
        })),
      ]}
      onSubmit={(values) => addReturn({ saleId, values })}
      successHref={`/ventas/${saleId}`}
    />
  );
}
