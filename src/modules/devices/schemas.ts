import { z } from "zod";
import { isNetworkAddress, isSerialAddress } from "@/core/devices";
import { requiredText } from "@/core/fields";

export const bridgeSchema = z.object({
  name: requiredText("Escribe un nombre", 60),
  active: z.boolean(),
});

export const deviceSchema = z
  .object({
    name: requiredText("Escribe un nombre", 60),
    bridgeId: z.string().min(1, "Elige un puente"),
    type: z.enum(["PRINTER", "SCALE"], "Elige el tipo"),
    address: z.string().trim(),
    columns: z.enum(["48", "32"], "Elige el papel").transform(Number),
    kitchen: z.boolean(),
    bar: z.boolean(),
    bill: z.boolean(),
    command: z
      .string()
      .trim()
      .regex(/^[\x21-\x7e]{0,10}$/, "Usa hasta 10 letras o signos, sin espacios"),
    baud: z
      .enum(["2400", "4800", "9600", "19200", "115200"], "Elige la velocidad")
      .transform(Number),
    active: z.boolean(),
  })
  .refine(
    (d) => isNetworkAddress(d.address) || (d.type === "SCALE" && isSerialAddress(d.address)),
    {
      path: ["address"],
      message: "Escribe la dirección en la red del local, como 192.168.1.50",
    },
  );

/** Lo que manda el puente: cómo le fue con lo que tenía. */
export const reportSchema = z.object({
  results: z
    .array(
      z.object({
        id: z.string().max(40),
        error: z.string().max(300).optional(),
        result: z.string().max(40).optional(),
      }),
    )
    .max(50)
    .default([]),
  /** Solo avisa; no espera trabajo. */
  reportOnly: z.boolean().default(false),
});

export type BridgeValues = z.input<typeof bridgeSchema>;
export type BridgeInput = z.output<typeof bridgeSchema>;
export type DeviceValues = z.input<typeof deviceSchema>;
export type DeviceInput = z.output<typeof deviceSchema>;
export type Report = z.output<typeof reportSchema>;
