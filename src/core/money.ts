import { Prisma } from "@/generated/prisma/browser";

/** Aritmética exacta para dinero y cantidades, en servidor y navegador. */
export const Decimal = Prisma.Decimal;
export type Decimal = InstanceType<typeof Prisma.Decimal>;

const format = new Intl.NumberFormat("es-MX", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 4,
});

export const formatMoney = (amount: Decimal | string) => {
  const value = new Decimal(amount);
  return `${value.lessThan(0) ? "−" : ""}$${format.format(value.abs().toFixed() as `${number}`)}`;
};

/** Para campos de formulario: al menos 2 decimales, sin ceros de más. */
export const decimalText = (value: Decimal, min = 2) =>
  value.toFixed(Math.max(min, value.decimalPlaces()));
