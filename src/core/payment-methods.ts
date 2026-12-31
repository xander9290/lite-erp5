export const PAYMENT_METHODS = {
  CASH: "Efectivo",
  TRANSFER: "Transferencia",
  CREDIT_CARD: "Tarjeta de crédito",
  DEBIT_CARD: "Tarjeta de débito",
  CHECK: "Cheque",
  OTHER: "Otro",
  /** Solo en cobros y pagos anteriores a separar crédito y débito. */
  CARD: "Tarjeta",
} as const;

/** Las que se pueden elegir. */
export const paymentMethods = [
  "CASH",
  "TRANSFER",
  "CREDIT_CARD",
  "DEBIT_CARD",
  "CHECK",
  "OTHER",
] as const;

export const paymentMethodOptions = paymentMethods.map((value) => ({
  value,
  label: PAYMENT_METHODS[value],
}));
