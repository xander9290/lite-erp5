export const DEVICE_TYPES = { PRINTER: "Impresora", SCALE: "Báscula" } as const;

/** Lo que una impresora saca sin que se lo pida una caja. */
export const PRINT_USES = {
  KITCHEN: "Comandas de cocina",
  BAR: "Comandas de barra",
  BILL: "Cuentas de las mesas",
} as const;
export type PrintUse = keyof typeof PRINT_USES;

export const PAPER = { "48": "80 mm", "32": "58 mm" } as const;

const BYTE = "(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)";
const LOCAL = `(?:127|10|192\\.168|172\\.(?:1[6-9]|2\\d|3[01]))(?:\\.${BYTE}){1,3}`;
const NETWORK = new RegExp(`^${LOCAL}(?::\\d{1,5})?$`);
const SERIAL = /^(?:COM\d{1,3}|\/dev\/(?:tty|cu)[\w.-]+)$/;

/** Solo equipos de la red del local: el puente nunca habla con internet por ellos. */
export const isNetworkAddress = (address: string) =>
  NETWORK.test(address) && address.split(":")[0].split(".").length === 4;
export const isSerialAddress = (address: string) => SERIAL.test(address);

/** "20PPPPPKKKKKC": prefijo, clave del producto (P), su peso en gramos (K) o importe en centavos (I) y control (C). */
export const LABEL_FORMAT = /^(?=.{13}$)2\d{0,2}P{3,6}\d?(?:K{4,6}|I{4,6})C$/;

/** Código EAN-13 correcto: el último dígito comprueba los demás. */
const isEan13 = (code: string) =>
  /^\d{13}$/.test(code) &&
  [...code].reduce((sum, d, i) => sum + Number(d) * (i % 2 ? 3 : 1), 0) % 10 === 0;

/** Peso en kilos o importe en pesos, según el formato. */
type ScaleLabel = { key: string; quantity?: string; amount?: string };

/** Lo que dice una etiqueta de báscula, o nada si el código no lo es. */
export function readLabel(format: string | null, code: string): ScaleLabel | null {
  if (!format || !isEan13(code)) return null;
  const take = (letter: string) => [...code].filter((_, i) => format[i] === letter).join("");
  if ([...format].some((f, i) => /\d/.test(f) && f !== code[i])) return null;
  const grams = take("K");
  const cents = take("I");
  return {
    key: take("P"),
    ...(grams
      ? { quantity: (Number(grams) / 1000).toFixed(3) }
      : { amount: (Number(cents) / 100).toFixed(2) }),
  };
}
