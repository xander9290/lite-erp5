import type { Tx } from "@/core/db";

/** Cada empresa nace con este contacto para vender sin registrar al cliente. */
export const createGenericContact = (tx: Tx, companyId: string) =>
  tx.contact.create({
    data: {
      companyId,
      name: "Público en general",
      taxId: "XAXX010101000",
      isCustomer: true,
      isGeneric: true,
    },
  });
