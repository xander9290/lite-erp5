import { z } from "zod";
import { CFDI_USES, TAX_REGIMES } from "@/core/sat";
import {
  customValues,
  decimal,
  optionalEmail,
  optionalText,
  requiredText,
  satKey,
} from "@/core/fields";

const oneOf = (keys: object) => new RegExp(`^(${Object.keys(keys).join("|")})$`);
const lineId = z.string().optional();

export const ADDRESS_KINDS = {
  FISCAL: "Fiscal",
  DELIVERY: "Entrega",
  BOTH: "Fiscal y entrega",
} as const;

export type AddressKind = keyof typeof ADDRESS_KINDS;

/** Listas en que se dividen los contactos. */
export const CONTACT_LISTS = {
  clientes: { title: "Clientes", create: "Nuevo cliente", role: "isCustomer" },
  proveedores: { title: "Proveedores", create: "Nuevo proveedor", role: "isSupplier" },
} as const;

export type ContactList = keyof typeof CONTACT_LISTS;

export const isContactList = (list: string): list is ContactList =>
  Object.hasOwn(CONTACT_LISTS, list);

const addressSchema = z.object({
  id: lineId,
  kind: z
    .string()
    .refine((v): v is AddressKind => Object.hasOwn(ADDRESS_KINDS, v), "Elige el tipo"),
  label: requiredText("Escribe una etiqueta", 60),
  street: requiredText("Escribe la calle", 200),
  neighborhood: optionalText(),
  city: optionalText(),
  state: optionalText(),
  zip: optionalText(10),
  country: requiredText("Escribe el país", 60),
  isPrimary: z.boolean(),
});

const personSchema = z.object({
  id: lineId,
  name: requiredText("Escribe un nombre"),
  jobTitle: optionalText(),
  phone: optionalText(30),
  email: optionalEmail,
});

/** Nacional y extranjero: los únicos RFC que se pueden repetir. */
export const GENERIC_TAX_IDS = ["XAXX010101000", "XEXX010101000"];

const RFC = /^[A-ZÑ&]{3,4}\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])[A-Z\d]{3}$/;

export const contactSchema = z
  .object({
    name: requiredText("Escribe un nombre"),
    legalName: optionalText(250),
    taxId: z
      .string()
      .trim()
      .toUpperCase()
      .refine((v) => !v || RFC.test(v), "El RFC no tiene un formato válido")
      .transform((v) => v || null),
    email: optionalEmail,
    phone: optionalText(30),
    isCustomer: z.boolean(),
    isSupplier: z.boolean(),
    salespersonId: z.string().transform((v) => v || null),
    priceListId: z.string().transform((v) => v || null),
    creditLimit: decimal(2, "Escribe un importe válido, como 1500.50"),
    paymentTermId: z.string().transform((v) => v || null),
    taxRegime: satKey(oneOf(TAX_REGIMES), "Elige un régimen de la lista"),
    cfdiUse: satKey(oneOf(CFDI_USES), "Elige un uso de la lista"),
    supplierTermId: z.string().transform((v) => v || null),
    active: z.boolean(),
    custom: customValues,
    addresses: z
      .array(addressSchema)
      .max(50)
      .refine((rows) => rows.filter((r) => r.isPrimary).length <= 1, {
        message: "Marca solo una dirección como principal",
      })
      .refine((rows) => rows.filter((r) => r.kind !== "DELIVERY").length <= 1, {
        message: "Solo una dirección puede ser fiscal",
      })
      // Si no se marcó ninguna, la primera es la principal.
      .transform((rows) =>
        rows.some((r) => r.isPrimary) ? rows : rows.map((r, i) => ({ ...r, isPrimary: i === 0 })),
      ),
    people: z.array(personSchema).max(50),
  })
  .refine((c) => c.isCustomer || c.isSupplier, {
    message: "Marca cliente, proveedor o ambos",
    path: ["isCustomer"],
  });

export type ContactValues = z.input<typeof contactSchema>;
export type ContactInput = z.output<typeof contactSchema>;
