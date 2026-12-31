import type { Tx } from "@/core/db";

/** Cada empresa nace con plazos de pago y un contacto para vender sin registrar al cliente. */
export async function createContactDefaults(tx: Tx, companyId: string) {
  await tx.paymentTerm.createMany({
    data: [
      { companyId, name: "Contado", days: 0 },
      { companyId, name: "15 días", days: 15 },
      { companyId, name: "30 días", days: 30 },
    ],
  });
  await tx.contact.create({
    data: {
      companyId,
      name: "Público en general",
      taxId: "XAXX010101000",
      isCustomer: true,
      isGeneric: true,
    },
  });
}
