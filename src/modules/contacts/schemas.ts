import { z } from "zod";
import { customValues, decimal, optionalEmail, optionalText, requiredText } from "@/core/fields";

const lineId = z.string().optional();

const addressSchema = z.object({
  id: lineId,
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
    creditDays: z
      .string()
      .trim()
      .regex(/^\d{1,3}$/, "Escribe los días, de 0 a 999")
      .transform(Number),
    active: z.boolean(),
    custom: customValues,
    addresses: z
      .array(addressSchema)
      .max(50)
      .refine((rows) => rows.filter((r) => r.isPrimary).length <= 1, {
        message: "Marca solo una dirección como principal",
      })
      // Si no se marcó ninguna, la primera es la principal.
      .transform((rows) =>
        rows.some((r) => r.isPrimary)
          ? rows
          : rows.map((r, i) => ({ ...r, isPrimary: i === 0 })),
      ),
    people: z.array(personSchema).max(50),
  })
  .refine((c) => c.isCustomer || c.isSupplier, {
    message: "Marca cliente, proveedor o ambos",
    path: ["isCustomer"],
  });

export type ContactValues = z.input<typeof contactSchema>;
export type ContactInput = z.output<typeof contactSchema>;
