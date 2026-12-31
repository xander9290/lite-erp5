"use client";
import { Ban } from "lucide-react";
import { formatMoney } from "@/core/money";
import { paymentMethodOptions } from "@/core/payment-methods";
import { ConfirmActions } from "@/ui/confirm-actions";
import { Form } from "@/ui/form";
import { addPayment, cancelPayment } from "../actions";
import { paymentTotal } from "../amounts";
import { paymentSchema } from "../schemas";

type PaymentFormProps = {
  supplierId: string;
  invoices: {
    id: string;
    label: string;
    dueDate: string;
    /** Con saldo a favor. */
    credit: boolean;
    balance: string;
    balanceLabel: string;
  }[];
  /** Factura desde la que se abrió: nace con su saldo completo. */
  invoiceId?: string;
  today: string;
};

export function PaymentForm({ supplierId, invoices, invoiceId, today }: PaymentFormProps) {
  const rows = [...invoices.filter((i) => !i.credit), ...invoices.filter((i) => i.credit)];
  const firstCredit = rows.findIndex((i) => i.credit);
  return (
    <Form
      schema={paymentSchema}
      defaultValues={{
        date: today,
        method: "TRANSFER" as const,
        reference: "",
        amounts: Object.fromEntries(
          rows.map((i) => [i.id, i.id === invoiceId ? i.balance : ""]),
        ) as Record<string, string>,
      }}
      fields={[
        {
          name: "date",
          label: "Fecha",
          section: "Pago",
          type: "date",
        },
        {
          name: "method",
          label: "Forma de pago",
          type: "select",
          options: paymentMethodOptions,
          help: (form) => {
            const total = paymentTotal(invoices, form.watch("amounts"));
            return total.isNegative()
              ? `Reembolso del proveedor: ${formatMoney(total.negated())}`
              : `Total a pagar: ${formatMoney(total)}`;
          },
        },
        { name: "reference", label: "Referencia", help: "Opcional" },
        ...rows.map((i, n) => ({
          name: `amounts.${i.id}` as const,
          label: i.label,
          section: n === firstCredit ? "Saldo a favor que usa" : n ? undefined : "Cuánto paga",
          type: "money" as const,
          help: i.credit
            ? `A favor: ${i.balanceLabel}.`
            : `Debe ${i.balanceLabel}, vence el ${i.dueDate}.`,
        })),
      ]}
      submitLabel="Registrar pago"
      submitClean
      onSubmit={(values) =>
        addPayment({
          supplierId,
          values,
          expected: paymentTotal(invoices, values.amounts).toFixed(2),
        })
      }
      successHref={(id) => `/pagos/${id}`}
    />
  );
}

export function PaymentActions({ id }: { id: string }) {
  return (
    <ConfirmActions
      actions={[
        {
          label: "Anular pago",
          accept: "Sí, anular pago",
          danger: true,
          icon: <Ban size={15} aria-hidden="true" />,
          run: (confirmed) => cancelPayment({ id, confirmed }),
        },
      ]}
    />
  );
}
