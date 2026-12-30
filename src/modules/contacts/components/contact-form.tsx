"use client";
import { customDefaults, customFormFields, type CustomFieldDef } from "@/ui/custom-fields";
import { Form, type Option } from "@/ui/form";
import { saveContact } from "../actions";
import { contactSchema, type ContactValues } from "../schemas";

const EMPTY: ContactValues = {
  name: "",
  legalName: "",
  taxId: "",
  email: "",
  phone: "",
  isCustomer: true,
  isSupplier: false,
  salespersonId: "",
  priceListId: "",
  creditLimit: "0.00",
  creditDays: "0",
  active: true,
  addresses: [],
  people: [],
};

type Props = {
  id?: string;
  contact?: ContactValues;
  salespeople: Option[];
  priceLists: Option[];
  customFields: CustomFieldDef[];
  canCredit: boolean;
  readOnly?: boolean;
};

export function ContactForm({ id, contact, salespeople, priceLists, customFields, canCredit, readOnly }: Props) {
  const values = contact ?? EMPTY;
  return (
    <Form
      readOnly={readOnly}
      schema={contactSchema}
      defaultValues={{ ...values, custom: customDefaults(customFields, values.custom) }}
      fields={[
        { name: "name", label: "Nombre", section: "Datos generales" },
        { name: "legalName", label: "Razón social" },
        { name: "taxId", label: "RFC" },
        { name: "email", label: "Correo", type: "email" },
        { name: "phone", label: "Teléfono" },
        { name: "salespersonId", label: "Vendedor", type: "select", options: salespeople },
        { name: "isCustomer", label: "Es cliente", type: "checkbox" },
        { name: "isSupplier", label: "Es proveedor", type: "checkbox" },
        ...(contact
          ? [
              {
                name: "active" as const,
                label: "Activo",
                type: "checkbox" as const,
                help: "Desactívalo para archivar el contacto.",
              },
            ]
          : []),
        {
          name: "priceListId",
          label: "Lista de precios",
          section: "Condiciones de venta",
          type: "select",
          options: priceLists,
          disabled: !canCredit,
          help: "Sin lista no se le podrán confirmar ventas.",
        },
        {
          name: "creditLimit",
          label: "Límite de crédito",
          inputMode: "decimal",
          help: "En cero, el cliente compra de contado.",
          disabled: !canCredit,
        },
        {
          name: "creditDays",
          label: "Días de plazo",
          inputMode: "decimal",
          disabled: !canCredit,
        },
        ...customFormFields<ContactValues>(customFields, values.custom),
        {
          name: "addresses",
          label: "Direcciones",
          type: "lines",
          emptyRow: {
            label: "",
            street: "",
            neighborhood: "",
            city: "",
            state: "",
            zip: "",
            country: "México",
            isPrimary: false,
          },
          columns: [
            { name: "label", label: "Etiqueta" },
            { name: "street", label: "Calle y número", width: "min-w-44" },
            { name: "neighborhood", label: "Colonia" },
            { name: "city", label: "Ciudad" },
            { name: "state", label: "Estado" },
            { name: "zip", label: "CP", width: "min-w-18" },
            { name: "country", label: "País" },
            { name: "isPrimary", label: "Principal", type: "checkbox" },
          ],
        },
        {
          name: "people",
          label: "Personas de contacto",
          type: "lines",
          emptyRow: { name: "", jobTitle: "", phone: "", email: "" },
          columns: [
            { name: "name", label: "Nombre" },
            { name: "jobTitle", label: "Puesto" },
            { name: "phone", label: "Teléfono" },
            { name: "email", label: "Correo", type: "email" },
          ],
        },
      ]}
      onSubmit={(values, confirmed) => saveContact({ id: id ?? null, values, confirmed })}
      successHref="/contactos"
    />
  );
}
