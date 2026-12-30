import type { Tx } from "@/core/db";

const units = [
  { name: "Pieza", symbol: "pza" },
  { name: "Kilogramo", symbol: "kg", allowsDecimals: true },
  { name: "Servicio", symbol: "serv" },
];
const taxes = [
  { name: "IVA 16 %", rate: 16, isDefault: true },
  { name: "IVA 0 %", rate: 0 },
];

/** Unidades e impuestos con los que nace cada empresa. */
export async function createProductDefaults(tx: Tx, companyId: string) {
  await tx.unit.createMany({ data: units.map((u) => ({ ...u, companyId })) });
  await tx.tax.createMany({ data: taxes.map((t) => ({ ...t, companyId })) });
}
