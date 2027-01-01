import { z } from "zod";
import { decimal, optionalText, requiredText } from "@/core/fields";

export const deliverySchema = z.object({
  receivedBy: requiredText("Escribe quién recibió"),
  deliveryNotes: optionalText(500),
});
export type DeliveryInput = z.output<typeof deliverySchema>;

/** De dónde se tomó cada producto; sin ubicación, `locationId` va vacío. */
const places = z
  .array(
    z.object({
      saleLineId: z.string().min(1, "Elige un producto"),
      locationId: z.string(),
      quantity: decimal(4, "Escribe una cantidad válida").refine(
        (v) => Number(v) > 0,
        "Escribe una cantidad mayor que cero",
      ),
    }),
  )
  .min(1, "Agrega al menos un producto")
  .max(1000);
export const pickSchema = z
  .object({
    /** Surtir y entregar es un solo paso: se anota quién recibió. */
    deliver: z.boolean(),
    receivedBy: z.string().trim().max(120),
    deliveryNotes: optionalText(500),
    places,
  })
  .refine((v) => !v.deliver || v.receivedBy, {
    path: ["receivedBy"],
    message: "Escribe quién recibió",
  });
export type Places = z.output<typeof places>;

export const tripSchema = z
  .object({
    vehicleId: z.string().min(1, "Elige un vehículo"),
    driverId: z.string().min(1, "Elige un chofer"),
    date: z.iso.date("Escribe una fecha válida"),
    notes: z.string().trim().max(500),
    /** En orden de entrega. */
    stops: z
      .array(
        z.object({
          saleId: z.string().min(1, "Elige un pedido"),
          /** Solo para mostrar el pedido elegido. */
          saleLabel: z.string(),
        }),
      )
      .min(1, "Agrega al menos un pedido")
      .max(100, "Un viaje lleva hasta 100 pedidos"),
  })
  .superRefine(({ stops }, ctx) =>
    stops.forEach(({ saleId }, i) => {
      if (saleId && stops.findIndex((s) => s.saleId === saleId) < i)
        ctx.addIssue({
          code: "custom",
          path: ["stops", i, "saleId"],
          message: "Ya está en otra línea",
        });
    }),
  );
export type TripValues = z.input<typeof tripSchema>;
export type TripInput = z.output<typeof tripSchema>;

export const odometerSchema = z.object({
  odometer: z
    .string()
    .trim()
    .regex(/^\d{1,7}$/, "Escribe los kilómetros, sin decimales")
    .transform(Number),
});

/** Imagen capturada en el celular, como "data:image/…"; vacía si no hay. */
const image = (type: "jpeg" | "png", max: number) =>
  z
    .string()
    .max(max, "La imagen es muy grande")
    .regex(new RegExp(`^(data:image/${type};base64,[A-Za-z0-9+/]+=*)?$`), "La imagen no es válida")
    .default("");

/** Qué pasó al llegar con el cliente. */
export const visitSchema = z
  .object({
    result: z.enum(["DELIVERED", "FAILED"], "Elige qué pasó"),
    receivedBy: z.string().trim().max(120),
    reason: z.string().trim().max(300),
    deliveryNotes: optionalText(500),
    // Juntas caben en 1 MB, el límite de una acción de Next.
    photo: image("jpeg", 700_000),
    signature: image("png", 200_000),
    location: z
      .object({
        lat: z.number().min(-90).max(90),
        lng: z.number().min(-180).max(180),
        /** Margen de error, en metros. */
        accuracy: z.number().min(0),
      })
      .nullable()
      .default(null),
  })
  .superRefine((v, ctx) => {
    const issue = (path: string, message: string) =>
      ctx.addIssue({ code: "custom", path: [path], message });
    if (v.result === "DELIVERED" && !v.receivedBy) issue("receivedBy", "Escribe quién recibió");
    if (v.result === "FAILED" && !v.reason) issue("reason", "Escribe por qué no se entregó");
  });
export type VisitValues = z.input<typeof visitSchema>;
export type VisitInput = z.output<typeof visitSchema>;
