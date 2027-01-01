import { Decimal } from "./money";

/** El modo de una caja decide su pantalla de venta. */
export const REGISTER_MODES = { STORE: "Miscelánea", RESTAURANT: "Restaurante" } as const;

/** A dónde van las comandas de una categoría. */
export const KITCHEN_AREAS = { KITCHEN: "Cocina", BAR: "Barra", NONE: "Ninguna" } as const;
export type KitchenArea = keyof typeof KITCHEN_AREAS;

export const BILL_TYPES = {
  TABLE: "Mesa",
  TAKEOUT: "Para llevar",
  DELIVERY: "A domicilio",
} as const;
export type BillType = keyof typeof BILL_TYPES;

type Labeled = { type: BillType; name: string; table: { name: string } | null; part: number };

/** Cómo se reconoce una cuenta: su mesa, o a quién se entrega. Las divididas llevan su número. */
export const billLabel = ({ type, name, table, part }: Labeled) =>
  [table?.name ?? `${BILL_TYPES[type]} · ${name}`, part > 1 && `cuenta ${part}`]
    .filter(Boolean)
    .join(" · ");

/** Colores del tema que puede llevar un botón de la caja. */
export const BUTTON_COLORS = {
  primary: "Azul",
  info: "Celeste",
  success: "Verde",
  warning: "Ámbar",
  accent: "Naranja",
  error: "Rojo",
  neutral: "Gris",
} as const;
export type ButtonColor = keyof typeof BUTTON_COLORS;

/** Grupo de modificadores como lo usan la caja y el servidor. */
export type ModifierGroup = {
  id: string;
  name: string;
  minimum: number;
  maximum: number | null;
  /** El precio lleva impuestos. */
  options: { id: string; name: string; price: string }[];
};

/** Cuántos se eligen, como "Elige 1" o "Hasta 3". */
export const groupRule = ({ minimum, maximum }: Pick<ModifierGroup, "minimum" | "maximum">) =>
  minimum
    ? minimum === maximum
      ? `Elige ${minimum}`
      : maximum
        ? `Elige de ${minimum} a ${maximum}`
        : `Elige ${minimum} o más`
    : maximum
      ? `Hasta ${maximum}`
      : "Opcional";

/** Los elegidos, en el orden de sus grupos. */
export const chosenModifiers = (groups: ModifierGroup[], ids: string[]) =>
  groups.flatMap((g) => g.options).filter((o) => ids.includes(o.id));

/** Lo que impide elegir estos modificadores, o nada. */
export function modifierProblem(groups: ModifierGroup[], ids: string[], complete = true) {
  for (const group of groups) {
    const count = group.options.filter((o) => ids.includes(o.id)).length;
    if (group.maximum !== null && count > group.maximum)
      return `${group.name}: ${groupRule(group).toLowerCase()}.`;
    if (complete && count < group.minimum)
      return `${group.name}: ${groupRule(group).toLowerCase()}.`;
  }
}

/** Costo extra sin impuestos, para sumarlo al precio. */
export function extraPrice(
  chosen: { price: string }[],
  taxes: { rate: string; kind: "TRANSFER" | "WITHHOLDING" }[],
) {
  const percent = taxes.reduce(
    (sum, t) => (t.kind === "TRANSFER" ? sum.plus(t.rate) : sum.minus(t.rate)),
    new Decimal(100),
  );
  return chosen
    .reduce((sum, m) => sum.plus(m.price), new Decimal(0))
    .times(100)
    .div(percent)
    .toDecimalPlaces(4);
}
