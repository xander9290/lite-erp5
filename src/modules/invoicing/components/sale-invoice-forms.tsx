"use client";
import { RefreshCw, Trash2 } from "lucide-react";
import type { ActionResult } from "@/core/action";
import { CANCEL_REASONS, cfdiUseOptions, paymentFormOptions, PERIODICITIES } from "@/core/sat";
import { ConfirmActions } from "@/ui/confirm-actions";
import type { z } from "zod";
import { Form } from "@/ui/form";
import {
  cancelSaleInvoice,
  discardInvoice,
  resendInvoice,
  stampCredit,
  stampGlobal,
  stampPayment,
  stampSale,
  stampTicket,
  syncCancellation,
} from "../actions";
import { cancelSchema, paymentFormSchema, periodSchema, stampSchema } from "../schemas";

type StampFormProps = {
  saleId: string;
  /** Factura con errores a la que sustituye. */
  replacesId: string | null;
  values: { cfdiUse: string; paymentForm: string };
  /** Aún se debe algo: no lleva forma de pago. */
  owed: boolean;
  atCounter?: boolean;
};

export function StampForm({ saleId, replacesId, values, owed, atCounter }: StampFormProps) {
  return (
    <Form
      schema={stampSchema}
      defaultValues={values}
      fields={[
        {
          name: "cfdiUse",
          label: "Uso de CFDI",
          type: "search",
          options: cfdiUseOptions,
          help: "Se propone el que pidió en la venta o, si no hay, el habitual del cliente.",
        },
        ...(owed
          ? []
          : [
              {
                name: "paymentForm" as const,
                label: "Forma de pago",
                type: "search" as const,
                options: paymentFormOptions,
                help: "Con la que se cobró la mayor parte.",
              },
            ]),
      ]}
      submitClean
      submitLabel="Timbrar"
      onSubmit={(values) =>
        atCounter ? stampTicket({ saleId, values }) : stampSale({ saleId, replacesId, values })
      }
      successHref={(id) => (atCounter ? `/caja/${saleId}` : `/facturas/${id}`)}
    />
  );
}

type PaymentFormFormProps = {
  paymentForm: string;
  help: string;
  submit: (values: { paymentForm: string }) => Promise<ActionResult>;
};

/** Lo único que se elige en los demás comprobantes. */
function PaymentFormForm({ paymentForm, help, submit }: PaymentFormFormProps) {
  return (
    <Form
      schema={paymentFormSchema}
      defaultValues={{ paymentForm }}
      fields={[
        {
          name: "paymentForm",
          label: "Forma de pago",
          type: "search",
          options: paymentFormOptions,
          help,
        },
      ]}
      submitClean
      submitLabel="Timbrar"
      onSubmit={submit}
      successHref={(id) => `/facturas/${id}`}
    />
  );
}

type RelatedFormProps = { replacesId: string | null; paymentForm: string };

export function StampPaymentForm({
  paymentId,
  paymentForm,
  ...of
}: RelatedFormProps & { paymentId: string }) {
  return (
    <PaymentFormForm
      paymentForm={paymentForm}
      help="Con la que se recibió este cobro."
      submit={(values) => stampPayment({ ...of, paymentId, values })}
    />
  );
}

export function StampCreditForm({
  returnId,
  paymentForm,
  ...of
}: RelatedFormProps & { saleId: string; returnId: string }) {
  return (
    <PaymentFormForm
      paymentForm={paymentForm}
      help="Con la que se reembolsa. Si solo baja lo que se debía, 15 · Condonación."
      submit={(values) => stampCredit({ ...of, returnId, values })}
    />
  );
}

type Period = z.input<typeof periodSchema>;

export function PeriodForm(period: Period) {
  return (
    <Form
      schema={periodSchema}
      defaultValues={period}
      fields={[
        {
          name: "periodicity",
          label: "Periodo",
          type: "select",
          options: Object.entries(PERIODICITIES).map(([value, label]) => ({ value, label })),
        },
        {
          name: "day",
          label: "Desde",
          type: "date",
          help: "La semana termina a los 7 días o con el mes; la mensual toma el mes entero.",
        },
      ]}
      submitLabel="Ver ventas"
      onSubmit={async () => ({})}
      successHref={(_, v) => `/facturas/global?periodo=${v.periodicity}&desde=${v.day}`}
    />
  );
}

export function StampGlobalForm({
  paymentForm,
  ...rest
}: Period & { expected: string; paymentForm: string }) {
  return (
    <PaymentFormForm
      paymentForm={paymentForm}
      help="La de la venta de mayor importe."
      submit={(values) => stampGlobal({ ...rest, ...values })}
    />
  );
}

type CancelFormProps = {
  id: string;
  replacement?: string;
  isGlobal: boolean;
  successHref: string;
};

export function CancelForm({ id, replacement, isGlobal, successHref }: CancelFormProps) {
  return (
    <Form
      schema={cancelSchema}
      defaultValues={{ cancelReason: replacement ? "01" : "", cancelNote: "" }}
      fields={[
        {
          name: "cancelReason",
          label: "Motivo",
          type: "select",
          options: Object.entries(CANCEL_REASONS)
            .filter(([key]) => (key === "01") === !!replacement && (key !== "04" || isGlobal))
            .map(([key, label]) => ({ value: key, label: `${key} · ${label}` })),
          help: replacement
            ? `Lo sustituye ${replacement}.`
            : isGlobal
              ? "Al confirmarlo el SAT, sus ventas quedan libres para facturarse otra vez."
              : "Si vas a corregirlo, usa Sustituir en lugar de cancelar.",
        },
        { name: "cancelNote", label: "Qué pasó", help: "Solo se guarda aquí." },
      ]}
      submitLabel="Pedir cancelación"
      onSubmit={(values) => cancelSaleInvoice({ id, values })}
      successHref={successHref}
    />
  );
}

type SaleInvoiceActionsProps = {
  id: string;
  canResend: boolean;
  canDiscard: boolean;
  canSync: boolean;
};

export function SaleInvoiceActions(props: SaleInvoiceActionsProps) {
  const { id, canResend, canDiscard, canSync } = props;
  const refresh = <RefreshCw size={15} aria-hidden="true" />;
  return (
    <ConfirmActions
      actions={[
        ...(canResend
          ? [
              {
                label: "Consultar timbrado",
                accept: "Consultar",
                icon: refresh,
                run: () => resendInvoice(id),
              },
            ]
          : []),
        ...(canSync
          ? [
              {
                label: "Consultar al SAT",
                accept: "Consultar",
                icon: refresh,
                run: () => syncCancellation(id),
              },
            ]
          : []),
        ...(canDiscard
          ? [
              {
                label: "Descartar envío",
                accept: "Sí, descartar envío",
                danger: true,
                icon: <Trash2 size={15} aria-hidden="true" />,
                run: (confirmed: boolean) => discardInvoice({ id, confirmed }),
              },
            ]
          : []),
      ]}
    />
  );
}
