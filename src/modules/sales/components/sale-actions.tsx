"use client";
import { Ban, Check } from "lucide-react";
import { ConfirmActions } from "@/ui/confirm-actions";
import { Form, type Option } from "@/ui/form";
import type { LocationOption } from "@/ui/location-cell";
import { PrintLink } from "@/ui/print-link";
import {
  addPayment,
  addReturn,
  cancelPayment,
  cancelReturn,
  cancelSale,
  collectPayment,
  confirmSale,
} from "../actions";
import { paymentMethodOptions } from "@/core/payment-methods";
import { formatMoney } from "@/core/money";
import { typedNumber } from "@/core/amounts";
import type { UseFormReturn } from "react-hook-form";
import { collectSchema, paymentSchema, returnSchema, type CollectValues } from "../schemas";

type SaleActionsProps = {
  id: string;
  folio: string;
  canConfirm?: boolean;
  canCancel?: boolean;
  /** Con cambios sin guardar se confirmaría algo distinto a lo que se ve. */
  disabled?: boolean;
};

export function SaleActions({ id, folio, canConfirm, canCancel, disabled }: SaleActionsProps) {
  return (
    <>
      <PrintLink href={`/imprimir/ventas/${id}`} name={folio} />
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
      submitClean
      defaultValues={{
        amount: balance,
        date: today,
        method: "CASH" as const,
        reference: "",
      }}
      fields={[
        {
          name: "amount",
          label: "Importe",
          type: "money",
          help: `${refund ? "A favor del cliente" : "Pendiente"}: $${balance}.`,
        },
        { name: "date", label: "Fecha", type: "date" },
        {
          name: "method",
          label: "Forma de pago",
          type: "select",
          options: paymentMethodOptions,
        },
        { name: "reference", label: "Referencia", help: "Opcional" },
      ]}
      onSubmit={(values) => addPayment({ saleId, values, refund })}
      successHref={`/ventas/${saleId}`}
    />
  );
}

type CollectFormProps = {
  customerId: string;
  /** Primero la que vence antes. */
  sales: { id: string; folio: string; dueDate: string; balance: string; balanceLabel: string }[];
  today: string;
};

/** Un cobro repartido entre varias ventas. */
export function CollectForm({ customerId, sales, today }: CollectFormProps) {
  const share = (form: UseFormReturn<CollectValues>) => {
    let left = typedNumber(form.getValues("amount"));
    for (const { id, balance } of sales) {
      const part = left.lessThan(balance) ? left : typedNumber(balance);
      form.setValue(`amounts.${id}`, part.isZero() ? "" : part.toFixed(2), {
        shouldDirty: true,
        shouldValidate: true,
      });
      left = left.minus(part);
    }
  };
  return (
    <Form
      schema={collectSchema}
      defaultValues={{
        amount: "",
        date: today,
        method: "TRANSFER" as const,
        reference: "",
        amounts: Object.fromEntries(sales.map((s) => [s.id, ""])) as Record<string, string>,
      }}
      fields={[
        {
          name: "amount",
          label: "Importe recibido",
          section: "Cobro",
          type: "money",
          help: (form) => {
            const amounts = Object.values(form.watch("amounts"));
            const shared = amounts.reduce((sum, a) => sum.plus(typedNumber(a)), typedNumber("0"));
            const left = typedNumber(form.watch("amount")).minus(shared);
            return (
              <span className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className="btn btn-secondary btn-xs"
                  onClick={() => share(form)}
                >
                  Repartir por vencimiento
                </button>
                {left.isZero()
                  ? `Repartido: ${formatMoney(shared)}`
                  : left.isPositive()
                    ? `Falta repartir ${formatMoney(left)}`
                    : `Repartiste ${formatMoney(left.negated())} de más`}
              </span>
            );
          },
        },
        { name: "date", label: "Fecha", type: "date" },
        { name: "method", label: "Forma de pago", type: "select", options: paymentMethodOptions },
        { name: "reference", label: "Referencia", help: "Opcional" },
        ...sales.map((s, n) => ({
          name: `amounts.${s.id}` as const,
          label: s.folio,
          section: n ? undefined : "Cuánto cubre de cada venta",
          type: "money" as const,
          help: `Debe ${s.balanceLabel}, vence el ${s.dueDate}.`,
        })),
      ]}
      submitLabel="Registrar cobro"
      onSubmit={(values) => collectPayment({ customerId, values })}
      successHref={(id) => `/cobros/${id}`}
    />
  );
}

type ReturnFormProps = {
  saleId: string;
  warehouseId: string;
  warehouses: Option[];
  /** Sin surtir no entra a ningún almacén: solo deja de estar apartada. */
  reserved: boolean;
  /** Lo que aún se puede devolver. */
  lines: { id: string; label: string; left: string; decimals: boolean }[];
  locations: LocationOption[];
};

export function ReturnForm({
  saleId,
  warehouseId,
  warehouses,
  reserved,
  lines,
  locations,
}: ReturnFormProps) {
  return (
    <Form
      schema={returnSchema}
      defaultValues={{
        warehouseId,
        locationId: "",
        reason: "",
        quantities: Object.fromEntries(lines.map((l) => [l.id, ""])),
      }}
      fields={[
        { name: "reason", label: "Motivo" },
        {
          name: "warehouseId",
          label: "Entra a",
          type: "search",
          options: warehouses,
          when: () => !reserved,
          onChoose: (_, form) => form.setValue("locationId", ""),
        },
        {
          name: "locationId",
          label: "A ubicación",
          type: "search",
          options: (form) => locations.filter((l) => l.warehouseId === form.watch("warehouseId")),
          when: (form) =>
            !reserved && locations.some((l) => l.warehouseId === form.watch("warehouseId")),
          help: "Opcional. Vacía, cada producto entra a su ubicación habitual.",
        },
        ...lines.map((l, i) => ({
          name: `quantities.${l.id}` as const,
          label: l.label,
          section: i ? undefined : "Cantidad que devuelve",
          type: "quantity" as const,
          places: l.decimals ? 4 : 0,
          help: `Hasta ${l.left}.`,
        })),
      ]}
      onSubmit={(values) => addReturn({ saleId, values })}
      successHref={`/ventas/${saleId}`}
    />
  );
}
