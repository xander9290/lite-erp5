"use client";
import { useEffect, useRef } from "react";
import type { UseFormReturn } from "react-hook-form";
import { Form, type Option } from "@/ui/form";
import { NumberField } from "@/ui/number-field";
import { PhoneField } from "@/ui/phone-field";
import { cancelItems, moveBill, splitBill } from "../actions";
import { cancelItemsSchema, moveSchema, splitSchema, type BillValues } from "../schemas";

type BillFieldsProps = {
  form: UseFormReturn<BillValues>;
  isNew: boolean;
  onEdit: () => void;
  /** Enter en el último campo. */
  onDone: () => void;
};

/** Datos de una cuenta: personas en la mesa, o a quién se entrega. */
export function BillFields({ form, isNew, onEdit, onDone }: BillFieldsProps) {
  const type = form.getValues("type");
  const fields = useRef<HTMLFieldSetElement>(null);
  useEffect(() => {
    if (isNew) fields.current?.querySelector("input")?.focus();
  }, [isNew]);
  return (
    <fieldset
      ref={fields}
      className="flex flex-col gap-3"
      onChange={onEdit}
      onKeyDown={(e) => {
        const field = e.target as HTMLInputElement;
        if (e.key !== "Enter" || !field.matches("input")) return;
        e.preventDefault();
        const inputs = [...e.currentTarget.querySelectorAll("input")];
        const next = inputs[inputs.indexOf(field) + 1];
        if (next) next.focus();
        else onDone();
      }}
    >
      {type === "TABLE" ? (
        <label className="flex items-center justify-between gap-2 text-sm font-medium">
          Personas
          <span className="w-20">
            <NumberField form={form} name="guests" kind="integer" accessibleLabel="Personas" />
          </span>
        </label>
      ) : (
        <>
          <label className="flex flex-col gap-1 text-sm font-medium">
            A nombre de
            <input autoComplete="off" className="input w-full" {...form.register("name")} />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            Teléfono
            <PhoneField form={form} name="phone" />
          </label>
          {type === "DELIVERY" && (
            <label className="flex flex-col gap-1 text-sm font-medium">
              Dirección
              <input autoComplete="off" className="input w-full" {...form.register("address")} />
            </label>
          )}
        </>
      )}
    </fieldset>
  );
}

export function MoveBillForm({ id, tables }: { id: string; tables: Option[] }) {
  return (
    <Form
      schema={moveSchema}
      defaultValues={{ tableId: "" }}
      fields={[{ name: "tableId", label: "Mesa", type: "search", options: tables }]}
      submitLabel="Cambiar"
      acceptLabel="Sí, juntar"
      onSubmit={(values, confirmed) => moveBill({ id, values, confirmed })}
      successHref={(id) => `/cuentas/${id}`}
    />
  );
}

type ItemsFormProps = {
  id: string;
  items: { id: string; label: string; quantity: string; decimals: boolean }[];
};

const noQuantities = (items: ItemsFormProps["items"]) =>
  Object.fromEntries(items.map((i) => [i.id, ""]));

/** Cuánto de cada producto, hasta lo que hay. */
const quantityFields = (items: ItemsFormProps["items"], section: string) =>
  items.map((item, i) => ({
    name: `quantities.${item.id}` as const,
    label: item.label,
    section: i ? undefined : section,
    type: "quantity" as const,
    places: item.decimals ? 4 : 0,
    help: `Hasta ${item.quantity}.`,
  }));

/** Separa lo de una persona en una cuenta nueva; se repite por cada una. */
export const SplitBillForm = ({ id, items }: ItemsFormProps) => (
  <Form
    schema={splitSchema}
    defaultValues={{ quantities: noQuantities(items) }}
    fields={quantityFields(items, "Cantidad que pasa a otra cuenta")}
    submitLabel="Separar"
    onSubmit={(values) => splitBill({ id, values })}
    successHref={() => "/cuentas"}
  />
);

export function CancelItemsForm({ id, items }: ItemsFormProps) {
  return (
    <Form
      schema={cancelItemsSchema}
      defaultValues={{ quantities: noQuantities(items), reason: "", prepared: false }}
      fields={[
        ...quantityFields(items, "Cantidad que se cancela"),
        { name: "reason", label: "Motivo", section: "Cancelación" },
        {
          name: "prepared",
          label: "Ya se preparó",
          type: "checkbox",
          help: "Sus ingredientes salen como merma. Lo que la cocina marcó listo siempre cuenta.",
        },
      ]}
      submitLabel="Cancelar lo enviado"
      acceptLabel="Sí, cancelar la cuenta"
      onSubmit={(values, confirmed) => cancelItems({ id, values, confirmed })}
      successHref={() => "/cuentas"}
    />
  );
}
