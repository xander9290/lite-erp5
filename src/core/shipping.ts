/** Cómo llega la venta al cliente. Las logísticas piden dirección de entrega. */
export const SHIPPING_TYPES = {
  IN_STORE: { label: "Cliente aquí", logistic: false },
  PICKUP: { label: "Cliente recoge", logistic: false },
  LOCAL: { label: "Local", logistic: true },
  FOREIGN: { label: "Foráneo", logistic: true },
} as const;

export type ShippingType = keyof typeof SHIPPING_TYPES;

export type Address = {
  label: string;
  street: string;
  neighborhood: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  country: string;
};

export const addressText = (a: Address) =>
  [a.label, a.street, a.neighborhood, a.zip, a.city, a.state].filter(Boolean).join(", ");
