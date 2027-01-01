"use client";
import { cfdiUseOptions, regimeOptions, stateOptions } from "@/core/sat";
import { customDefaults, customFormFields, type CustomFieldDef } from "@/ui/custom-fields";
import { Form, type Option } from "@/ui/form";
import { saveContact } from "../actions";
import {
  ADDRESS_KINDS,
  CONTACT_LISTS,
  contactSchema,
  type ContactList,
  type ContactValues,
} from "../schemas";

const EMPTY: ContactValues = {
  name: "",
  legalName: "",
  taxId: "",
  email: "",
  phone: "",
  isCustomer: false,
  isSupplier: false,
  salespersonId: "",
  priceListId: "",
  creditLimit: "0.00",
  paymentTermId: "",
  supplierTermId: "",
  taxRegime: "",
  cfdiUse: "",
  active: true,
  addresses: [],
  people: [],
};

type Props = {
  /** Lista desde la que se abrió. */
  list: ContactList;
  id?: string;
  contact?: ContactValues;
  salespeople: Option[];
  priceLists: Option[];
  paymentTerms: Option[];
  customFields: CustomFieldDef[];
  canCredit: boolean;
  readOnly?: boolean;
};

export function ContactForm({
  list,
  id,
  contact,
  salespeople,
  priceLists,
  paymentTerms,
  customFields,
  canCredit,
  readOnly,
}: Props) {
  const values = contact ?? { ...EMPTY, [CONTACT_LISTS[list].role]: true };
  return (
    <Form
      readOnly={readOnly}
      schema={contactSchema}
      defaultValues={{
        ...values,
        custom: customDefaults(customFields, values.custom),
      }}
      fields={[
        { name: "name", label: "Nombre", section: "Datos generales" },
        { name: "legalName", label: "Razón social" },
        { name: "taxId", label: "RFC" },
        { name: "email", label: "Correo", type: "email" },
        { name: "phone", label: "Teléfono", type: "phone" },
        {
          name: "salespersonId",
          label: "Vendedor",
          type: "search",
          options: salespeople,
        },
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
          type: "search",
          options: priceLists,
          disabled: !canCredit,
          help: "Sin lista no se le podrán confirmar ventas.",
        },
        {
          name: "creditLimit",
          label: "Límite de crédito",
          type: "money",
          help: "En cero, el cliente compra de contado.",
          disabled: !canCredit,
        },
        {
          name: "paymentTermId",
          label: "Plazo de pago",
          type: "search",
          options: paymentTerms,
          help: "Cuánto tiene para pagar las ventas a crédito.",
          disabled: !canCredit,
        },
        {
          name: "taxRegime",
          label: "Régimen fiscal",
          section: "Datos para facturarle",
          type: "search",
          options: regimeOptions,
          help: "La razón social va como en su constancia, sin S.A. de C.V.",
        },
        {
          name: "cfdiUse",
          label: "Uso de CFDI",
          type: "search",
          options: cfdiUseOptions,
          help: "El código postal se toma de su dirección fiscal.",
        },
        {
          name: "supplierTermId",
          label: "Plazo de pago",
          section: "Condiciones de compra",
          type: "search",
          options: paymentTerms,
          help: "Cuánto da para pagarle sus facturas. Vacío, vencen el mismo día.",
        },
        ...customFormFields<ContactValues>(customFields, values.custom),
        {
          name: "addresses",
          label: "Direcciones",
          type: "lines",
          emptyRow: {
            kind: "",
            label: "",
            street: "",
            neighborhood: "",
            city: "",
            state: "",
            zip: "",
            country: "México",
            reference: "",
            isPrimary: false,
          },
          columns: [
            {
              name: "kind",
              label: "Tipo",
              options: Object.entries(ADDRESS_KINDS).map(([value, label]) => ({ value, label })),
              width: "min-w-36",
            },
            { name: "label", label: "Etiqueta" },
            { name: "street", label: "Calle y número", width: "min-w-44" },
            { name: "neighborhood", label: "Colonia" },
            { name: "city", label: "Ciudad" },
            { name: "state", label: "Estado", options: stateOptions, width: "min-w-40" },
            { name: "zip", label: "CP", width: "min-w-18" },
            { name: "country", label: "País" },
            { name: "reference", label: "Referencias", width: "min-w-44" },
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
            { name: "phone", label: "Teléfono", type: "phone", width: "min-w-40" },
            { name: "email", label: "Correo", type: "email" },
          ],
        },
      ]}
      onSubmit={(values, confirmed) => saveContact({ id: id ?? null, values, confirmed })}
      successHref={id ? undefined : (savedId) => `/contactos/${list}/${savedId}`}
    />
  );
}
