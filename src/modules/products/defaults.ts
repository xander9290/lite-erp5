import type { Tx } from "@/core/db";

const units = [
  { name: "Pieza", symbol: "pza", satCode: "H87" },
  { name: "Kilogramo", symbol: "kg", satCode: "KGM", allowsDecimals: true },
  { name: "Servicio", symbol: "serv", satCode: "E48" },
];
const taxes = [
  { name: "IVA 16 %", rate: 16, satTax: "IVA" as const, isDefault: true },
  { name: "IVA 0 %", rate: 0, satTax: "IVA" as const },
];

/** Unidades e impuestos con los que nace cada empresa. */
export async function createProductDefaults(tx: Tx, companyId: string) {
  await tx.unit.createMany({ data: units.map((u) => ({ ...u, companyId })) });
  await tx.tax.createMany({ data: taxes.map((t) => ({ ...t, companyId })) });
}
