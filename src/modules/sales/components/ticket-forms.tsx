"use client";
import { paymentMethodOptions } from "@/core/payment-methods";
import { Form, type Option } from "@/ui/form";
import { changeTicketCustomer, findCustomers, findTicket, returnTicket } from "../actions";
import {
  ticketCustomerSchema,
  ticketReturnSchema,
  ticketSearchSchema,
  type TicketReturnValues,
} from "../schemas";

export function FindTicketForm() {
  return (
    <Form
      schema={ticketSearchSchema}
      defaultValues={{ folio: "" }}
      fields={[
        {
          name: "folio",
          label: "Folio del ticket",
          help: "Completo, o solo el número si es de esta sucursal.",
        },
      ]}
      submitLabel="Abrir"
      onSubmit={findTicket}
      successHref={(id) => `/caja/${id}`}
    />
  );
}

/** Al cambiar el cliente se sigue con su factura. */
export function TicketCustomerForm({ id }: { id: string }) {
  return (
    <Form
      schema={ticketCustomerSchema}
      defaultValues={{ customerId: "", customerLabel: "" }}
      fields={[
        {
          name: "customerId",
          label: "Cliente",
          type: "search",
          search: findCustomers,
          labelName: "customerLabel",
          help: "Por nombre o RFC. La venta pasa a su nombre; los precios y el cobro no cambian.",
        },
      ]}
      submitLabel="Cambiar y facturar"
      onSubmit={(values) => changeTicketCustomer({ id, values })}
      successHref={`/caja/${id}/factura`}
    />
  );
}

type TicketReturnFormProps = {
  id: string;
  /** Lo que aún se puede devolver. */
  lines: { id: string; label: string; left: string; decimals: boolean }[];
  /** Turnos abiertos de donde puede salir el reembolso. */
  shifts: Option[];
  shiftId: string;
  method: TicketReturnValues["method"];
};

export function TicketReturnForm({ id, lines, shifts, shiftId, method }: TicketReturnFormProps) {
  return (
    <Form
      schema={ticketReturnSchema}
      defaultValues={{
        quantities: Object.fromEntries(lines.map((l) => [l.id, ""])),
        reason: "",
        shiftId,
        method,
        reference: "",
      }}
      fields={[
        ...lines.map((l, i) => ({
          name: `quantities.${l.id}` as const,
          label: l.label,
          section: i ? undefined : "Cantidad que devuelve",
          type: "quantity" as const,
          places: l.decimals ? 4 : 0,
          help: `Hasta ${l.left}.`,
        })),
        { name: "reason", label: "Motivo", section: "Devolución" },
        {
          name: "shiftId",
          label: "Sale de",
          type: "search",
          options: shifts,
          help: "La mercancía entra al almacén de esa caja.",
        },
        {
          name: "method",
          label: "Forma de pago",
          type: "select",
          options: paymentMethodOptions,
          help: "Se propone con la que pagó.",
        },
        {
          name: "reference",
          label: "Referencia",
          help: "Opcional",
          when: (form) => form.watch("method") !== "CASH",
        },
      ]}
      submitLabel="Devolver"
      acceptLabel="Sí, devolver"
      onSubmit={(values, confirmed) => returnTicket({ id, values, confirmed })}
      successHref={`/caja/${id}`}
    />
  );
}
