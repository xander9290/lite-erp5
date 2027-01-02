"use client";
import { MapPinPlus } from "lucide-react";
import { useEffect, useRef } from "react";
import { useWatch, type UseFormReturn } from "react-hook-form";
import { BILL_TYPES, type BillType } from "@/core/menu";
import { deliverySchema } from "@/core/shipping";
import { Form, type Option } from "@/ui/form";
import { FormWindow } from "@/ui/form-window";
import { NumberField } from "@/ui/number-field";
import { PhoneField } from "@/ui/phone-field";
import { cancelItems, moveBill, saveDelivery, splitBill } from "../actions";
import type { SaleCustomer } from "../queries";
import { cancelItemsSchema, moveSchema, splitSchema, type BillValues } from "../schemas";

type BillFieldsProps = {
  form: UseFormReturn<BillValues>;
  isNew: boolean;
  customer: SaleCustomer | null;
  /** Registrar otro domicilio del cliente. */
  onNewPlace: () => void;
  onEdit: () => void;
  /** Enter en el último campo. */
  onDone: () => void;
};

/** Datos de una cuenta: personas en la mesa, o a quién se entrega. */
export function BillFields({ form, isNew, customer, onNewPlace, onEdit, onDone }: BillFieldsProps) {
  const type = form.getValues("type");
  const fields = useRef<HTMLFieldSetElement>(null);
  const address = useWatch({ control: form.control, name: "address" });
  const places = customer && !customer.isGeneric ? customer.places : [];
  const addressProps = {
    name: "address",
    value: address,
    className: `${places.length ? "select" : "input"} w-full font-normal`,
    onChange: (e: { target: { value: string } }) => form.setValue("address", e.target.value),
  };
  useEffect(() => {
    // A domicilio se empieza por buscar al cliente.
    if (isNew && type === "DELIVERY") document.getElementById("customerId")?.focus();
    else if (isNew) fields.current?.querySelector("input")?.focus();
  }, [isNew, type]);
  return (
    <fieldset
      ref={fields}
      className="flex flex-col gap-3"
      onChange={onEdit}
      onKeyDown={(e) => {
        const field = e.target as HTMLInputElement;
        if (e.key !== "Enter" || !field.matches("input, select")) return;
        e.preventDefault();
        const inputs = [...e.currentTarget.querySelectorAll<HTMLElement>("input, select")];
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
            <div className="flex flex-col gap-1">
              <label className="flex flex-col gap-1 text-sm font-medium">
                Domicilio
                {places.length ? (
                  <select {...addressProps}>
                    <option value="">Elige el domicilio</option>
                    {[...new Set([...places, address])].filter(Boolean).map((place) => (
                      <option key={place}>{place}</option>
                    ))}
                  </select>
                ) : (
                  <input autoComplete="off" {...addressProps} />
                )}
              </label>
              {customer && !customer.isGeneric && (
                <button
                  type="button"
                  className="btn self-start btn-ghost btn-xs"
                  onClick={onNewPlace}
                >
                  <MapPinPlus size={14} aria-hidden="true" />
                  Otro domicilio
                </button>
              )}
            </div>
          )}
        </>
      )}
    </fieldset>
  );
}

type DeliveryDialogProps = {
  /** Nulo para registrar uno nuevo. */
  customer: SaleCustomer | null;
  /** Lo que se buscó sin encontrarlo: un teléfono o un nombre. */
  typed: string;
  onSaved: (customerId: string) => void;
  onClose: () => void;
};

/** Ventana para registrar un cliente con su domicilio, o solo otro domicilio. */
export function DeliveryDialog({ customer, typed, onSaved, onClose }: DeliveryDialogProps) {
  const saved = useRef("");
  const isPhone = /^[\d\s().+-]+$/.test(typed);
  return (
    <FormWindow
      title={customer ? `Domicilio de ${customer.name}` : "Nuevo cliente"}
      onClose={onClose}
    >
      {(close) => (
        <Form
          schema={deliverySchema}
          defaultValues={{
            customerId: customer?.id ?? "",
            name: isPhone ? "" : typed,
            phone: isPhone ? typed : "",
            ...{ street: "", neighborhood: "", reference: "" },
          }}
          fields={[
            { name: "phone", label: "Teléfono", type: "phone", when: () => !customer },
            { name: "name", label: "Nombre", when: () => !customer },
            { name: "street", label: "Calle y número" },
            { name: "neighborhood", label: "Colonia" },
            {
              name: "reference",
              label: "Referencias",
              help: "Como portón verde, junto a la tienda.",
            },
          ]}
          submitLabel="Registrar"
          acceptLabel="Registrar de todos modos"
          onSubmit={async (values, confirmed) => {
            const result = await saveDelivery({ values, confirmed });
            saved.current = result.id ?? "";
            return result;
          }}
          onSaved={() => {
            close();
            onSaved(saved.current);
          }}
        />
      )}
    </FormWindow>
  );
}

type MoveBillFormProps = { id: string; bill: BillValues; tables: Option[] };

/** Cambia la cuenta de mesa o de servicio, con los datos que ese servicio pide. */
export function MoveBillForm({ id, bill, tables }: MoveBillFormProps) {
  const isTable = bill.type === "TABLE";
  return (
    <Form
      schema={moveSchema}
      defaultValues={{
        type: "TABLE" as BillType,
        ...{ tableId: "", guests: bill.guests },
        ...{ name: bill.name, phone: bill.phone, address: bill.address },
      }}
      fields={[
        {
          name: "type",
          label: "Pasa a",
          type: "select",
          options: (Object.keys(BILL_TYPES) as BillType[])
            .filter((type) => type === "TABLE" || type !== bill.type)
            .map((value) => ({
              value,
              label: value === "TABLE" && isTable ? "Otra mesa" : BILL_TYPES[value],
            })),
        },
        {
          name: "tableId",
          label: "Mesa",
          type: "search",
          options: tables,
          when: (form) => form.watch("type") === "TABLE",
        },
        {
          name: "guests",
          label: "Personas",
          type: "integer",
          when: (form) => !isTable && form.watch("type") === "TABLE",
        },
        { name: "name", label: "A nombre de", when: (form) => form.watch("type") !== "TABLE" },
        {
          name: "phone",
          label: "Teléfono",
          type: "phone",
          when: (form) => form.watch("type") !== "TABLE",
        },
        {
          name: "address",
          label: "Domicilio",
          when: (form) => form.watch("type") === "DELIVERY",
        },
      ]}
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
