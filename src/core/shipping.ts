import { z } from "zod";
import { optionalPhone, optionalText, requiredText } from "./fields";

/**
 * Cómo llega la venta al cliente. Las logísticas piden dirección de entrega.
 * `minSteps`: lo que no se lleva en el momento nunca se da por entregado al confirmar,
 * y lo que se envía se surte antes de salir.
 */
export const SHIPPING_TYPES = {
  IN_STORE: { label: "Cliente aquí", logistic: false, minSteps: 1 },
  PICKUP: { label: "Cliente recoge", logistic: false, minSteps: 2 },
  LOCAL: { label: "Local", logistic: true, minSteps: 3 },
  FOREIGN: { label: "Foráneo", logistic: true, minSteps: 3 },
} as const;

export type ShippingType = keyof typeof SHIPPING_TYPES;

/** En qué va la entrega de una venta confirmada. */
export const STAGES = {
  TO_PICK: "Por surtir",
  PICKED: "Surtido",
  CHECKED: "Revisado",
  ON_ROUTE: "En ruta",
  DELIVERED: "Entregado",
} as const;

/** Formas de surtir de un almacén. */
export const PICK_STEPS = {
  1: "1 etapa: se entrega al confirmar",
  2: "2 etapas: vender; surtir y entregar",
  3: "3 etapas: vender; surtir; entregar",
  4: "4 etapas: vender; surtir; revisar; entregar",
} as const;

/** Etapa desde la que se entrega o sale a ruta un pedido, según las etapas que sigue. */
export const readyStage = (pickSteps: number | null) =>
  pickSteps === 2 ? "TO_PICK" : pickSteps === 4 ? "CHECKED" : "PICKED";

export const TRIP_STATUSES = {
  DRAFT: "Borrador",
  ON_ROUTE: "En ruta",
  DONE: "Terminado",
  CANCELLED: "Cancelado",
} as const;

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

/** Domicilio de entrega registrado desde la caja; sin `customerId`, también su cliente. */
export const deliverySchema = z
  .object({
    customerId: z.string(),
    name: z.string().trim().max(80),
    phone: optionalPhone,
    street: requiredText("Escribe la calle y el número", 200),
    neighborhood: optionalText(),
    reference: optionalText(),
  })
  .refine((d) => d.customerId || d.name, { message: "Escribe un nombre", path: ["name"] })
  .refine((d) => d.customerId || d.phone, { message: "Escribe el teléfono", path: ["phone"] });

export type DeliveryInput = z.output<typeof deliverySchema>;
