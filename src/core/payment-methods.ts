export const PAYMENT_METHODS = {
  CASH: "Efectivo",
  TRANSFER: "Transferencia",
  CARD: "Tarjeta",
  CHECK: "Cheque",
  OTHER: "Otro",
} as const;

export const paymentMethodOptions = Object.entries(PAYMENT_METHODS).map(([value, label]) => ({
  value,
  label,
}));
