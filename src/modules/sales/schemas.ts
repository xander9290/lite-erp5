import { z } from "zod";
import { paymentMethods } from "@/core/payment-methods";
import { decimal, optionalPhone } from "@/core/fields";
import { CFDI_USES } from "@/core/sat";

export const STATUSES = {
  DRAFT: "Borrador",
  CONFIRMED: "Confirmada",
  CANCELLED: "Cancelada",
} as const;

const quantity = decimal(4, "Escribe una cantidad válida, como 5 o 2.5");
const date = z.iso.date("Escribe una fecha válida");
const optionalDecimal = (places: number, message: string) =>
  z.union([z.literal(""), decimal(places, message)], message);

const lineSchema = z
  .object({
    productId: z.string().min(1, "Elige un producto"),
    /** Solo para mostrar el producto elegido. */
    productLabel: z.string(),
    quantity: quantity.refine((q) => Number(q) !== 0, "Escribe una cantidad mayor que cero"),
    /** "base", "manual" o el id de una lista. */
    source: z.string().min(1, "Elige un precio"),
    /** Solo cuenta si `source` es "manual"; los demás los calcula el servidor. */
    unitPrice: optionalDecimal(4, "Escribe un precio válido"),
    discount: optionalDecimal(2, "Escribe un porcentaje válido")
      .refine((d) => Number(d) <= 100, "No puede pasar de 100")
      .transform((d) => d || "0"),
    lotCode: z.string().trim().toUpperCase().max(60),
    /** Ids de los modificadores elegidos. */
    modifiers: z.array(z.string()).max(50).default([]),
    note: z.string().trim().max(120).default(""),
    /** Si ya se envió a la cocina. El servidor usa su propia copia. */
    sent: z
      .object({
        id: z.string(),
        modifiers: z.array(z.object({ id: z.string(), name: z.string(), price: z.string() })),
        ready: z.boolean(),
      })
      .optional(),
  })
  .refine((l) => l.source !== "manual" || l.unitPrice, {
    message: "Escribe el precio",
    path: ["unitPrice"],
  });

export const saleSchema = z.object({
  customerId: z.string().min(1, "Elige un cliente"),
  customerLabel: z.string(),
  warehouseId: z.string().min(1, "Elige un almacén"),
  salespersonId: z.string().min(1, "Elige quién es el vendedor"),
  attendedById: z.string().min(1, "Elige quién atendió"),
  date,
  cfdiUse: z
    .string()
    .refine((v) => !v || Object.hasOwn(CFDI_USES, v), "Elige un uso de la lista")
    .transform((v) => v || null),
  shippingMethodId: z.string().transform((v) => v || null),
  /** Solo cuenta si la forma de envío es logística. */
  deliveryAddressId: z.string().transform((v) => v || null),
  notes: z.string().trim().max(1000),
  lines: z.array(lineSchema).min(1, "Agrega al menos un producto").max(500),
});

export const paymentSchema = z.object({
  amount: decimal(2, "Escribe un importe válido, como 1500.50").refine(
    (a) => Number(a) !== 0,
    "Escribe un importe mayor que cero",
  ),
  date,
  method: z.enum(paymentMethods, "Elige la forma de pago"),
  reference: z.string().trim().max(120),
});

const money = decimal(2, "Escribe un importe válido, como 1500.50");

/** Cuenta de restaurante. `version` es la que se abrió; cero si es nueva. */
const billSchema = z
  .object({
    type: z.enum(["TABLE", "TAKEOUT", "DELIVERY"]),
    tableId: z.string().nullable(),
    guests: z
      .string()
      .trim()
      .regex(/^([1-9]\d{0,2})?$/, "Escribe cuántas personas son")
      .transform((v) => Number(v) || null),
    name: z.string().trim().max(80),
    phone: optionalPhone,
    address: z.string().trim().max(600),
    version: z.number().int().min(0),
  })
  .refine((b) => b.type !== "TABLE" || b.guests, "Escribe cuántas personas son")
  .refine((b) => b.type === "TABLE" || b.name, "Escribe a nombre de quién")
  .refine((b) => b.type !== "DELIVERY" || b.address, "Escribe la dirección de entrega");

/** Venta capturada en una caja. El id nace con la pantalla: repetir el envío no la duplica. */
export const ticketSchema = saleSchema
  .pick({ customerId: true, lines: true })
  .extend({ id: z.uuid(), bill: billSchema.optional() });

export const billTicketSchema = ticketSchema.required({ bill: true });

/** Con turno no cuenta el día. */
export const monitorSchema = z.object({
  day: date,
  shiftId: z.string(),
  key: z.string().min(1, "Escribe tu clave"),
});

/** Cuentas que se lleva un repartidor. */
export const sendOutSchema = z.object({
  driverId: z.string().min(1, "Elige al repartidor"),
  ids: z.array(z.string()).min(1, "Marca qué se lleva").max(50),
});

/** `total`, el que vio quien recibe el dinero. */
export const settleSchema = z.object({ driverId: z.string().min(1), total: money });

/** A dónde pasa una cuenta: otra mesa, para llevar o a domicilio. */
export const moveSchema = z
  .object({
    type: z.enum(["TABLE", "TAKEOUT", "DELIVERY"], "Elige un servicio"),
    tableId: z.string(),
    guests: billSchema.shape.guests,
    name: billSchema.shape.name,
    phone: optionalPhone,
    address: billSchema.shape.address,
  })
  .refine((b) => b.type !== "TABLE" || b.tableId, { message: "Elige una mesa", path: ["tableId"] })
  .refine((b) => b.type === "TABLE" || b.name, {
    message: "Escribe a nombre de quién",
    path: ["name"],
  })
  .refine((b) => b.type !== "DELIVERY" || b.address, {
    message: "Escribe la dirección de entrega",
    path: ["address"],
  });

/** Pagos de una venta; también en cuántas partes iguales se divide. */
export const MAX_PAYMENTS = 30;

export const chargeSchema = ticketSchema.extend({
  /** El que vio quien cobra. */
  total: money,
  /** Con su propina incluida. El efectivo puede pasar de lo que falta: se da cambio. */
  payments: z
    .array(
      paymentSchema.pick({ method: true, amount: true, reference: true }).extend({
        tip: z
          .union([z.literal(""), money], "Escribe una propina válida")
          .default("")
          .transform((t) => t || "0"),
      }),
    )
    .max(MAX_PAYMENTS),
});

/** Un cobro repartido entre varias ventas del mismo cliente. */
export const collectSchema = paymentSchema.extend({
  /** Por id de venta. */
  amounts: z.record(
    z.string(),
    z.union([z.literal(""), money], "Escribe un importe válido, como 1500.50"),
  ),
});

export const returnSchema = z.object({
  warehouseId: z.string().min(1, "Elige un almacén"),
  /** Vacía entra a la habitual de cada producto. */
  locationId: z.string().default(""),
  reason: z.string().trim().min(1, "Escribe el motivo").max(300),
  /** Por id de línea; vacío o cero no se devuelve. */
  quantities: z.record(
    z.string(),
    z.union([z.literal(""), quantity], "Escribe una cantidad válida"),
  ),
});

/** Cancelar lo enviado a la cocina; las cantidades, por id de comanda. */
export const cancelItemsSchema = returnSchema.pick({ reason: true, quantities: true }).extend({
  /** Se preparó aunque la cocina no lo marcara listo. */
  prepared: z.boolean().default(false),
});

/** Lo que pasa a otra cuenta; las cantidades, por id de línea. */
export const splitSchema = returnSchema.pick({ quantities: true });

/** Devolución en una caja: lo pagado se reembolsa de un turno abierto. */
export const ticketReturnSchema = returnSchema
  .pick({ reason: true, quantities: true })
  .extend(paymentSchema.pick({ method: true, reference: true }).shape)
  .extend({ shiftId: z.string().min(1, "Elige el turno") });

export const ticketCustomerSchema = saleSchema.pick({ customerId: true, customerLabel: true });

export const ticketSearchSchema = z.object({
  folio: z.string().trim().min(1, "Escribe el folio del ticket").max(40),
});

export type SaleValues = z.input<typeof saleSchema>;
export type SaleInput = z.output<typeof saleSchema>;
export type BillValues = z.input<typeof billSchema>;
export type BillTicketInput = z.output<typeof billTicketSchema>;
export type CancelItemsInput = z.output<typeof cancelItemsSchema>;
export type MoveInput = z.output<typeof moveSchema>;
export type SplitInput = z.output<typeof splitSchema>;
export type TicketInput = z.output<typeof ticketSchema>;
export type ChargeValues = z.input<typeof chargeSchema>;
export type TicketReturnValues = z.input<typeof ticketReturnSchema>;
export type TicketReturnInput = z.output<typeof ticketReturnSchema>;
export type ChargeInput = z.output<typeof chargeSchema>;
export type PaymentValues = z.input<typeof paymentSchema>;
export type PaymentInput = z.output<typeof paymentSchema>;
export type CollectValues = z.input<typeof collectSchema>;
export type CollectInput = z.output<typeof collectSchema>;
export type ReturnValues = z.input<typeof returnSchema>;
