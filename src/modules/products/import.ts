import "server-only";
import type { Ctx } from "@/core/context";
import { getCustomFields } from "@/core/custom-fields";
import { db } from "@/core/db";
import { ConfirmError, UserError } from "@/core/errors";
import { Decimal, decimalText } from "@/core/money";
import { can } from "@/core/permissions";
import { categoryTree } from "./category-tree";
import { getProduct } from "./queries";
import { productSchema, type ProductValues } from "./schemas";
import { writeProduct } from "./service";

/** Una columna del archivo y el campo que llena. */
type Column = {
  label: string;
  field: keyof ProductValues;
  /** En la plantilla va como texto, para no perder los ceros de la izquierda. */
  text?: boolean;
  /** Lo que se puede escribir, para la hoja de opciones. */
  options?: string[];
  /** Solo se llama con una celda que no está vacía. */
  set: (values: ProductValues, text: string) => void;
};

/** Para comparar lo escrito a mano: sin acentos, espacios ni mayúsculas. */
const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f\s]/g, "")
    .toLowerCase();

const TYPES = { Bien: "GOOD", Servicio: "SERVICE" } as const;
const TRACKING = { Ninguno: "NONE", Lote: "LOT", Serie: "SERIAL" } as const;
const YES_NO = { Sí: true, No: false };

function choose<T>(options: Record<string, T>, text: string) {
  const key = Object.keys(options).find((k) => plain(k) === plain(text));
  if (!key) throw new UserError(`escribe ${Object.keys(options).join(", ")}`);
  return options[key];
}

/** "$1,500.5" como lo guarda el formulario; lo que no es un número lo rechaza el esquema. */
function numberText(text: string, min = 0) {
  const clean = text.replace(/[$,\s]/g, "");
  return /^-?\d+(\.\d+)?$/.test(clean) ? decimalText(new Decimal(clean), min) : text;
}

async function importColumns(ctx: Ctx): Promise<Column[]> {
  const { companyId } = ctx;
  // Las activas primero: si una archivada se llama igual, gana la activa.
  const query = {
    where: { companyId },
    orderBy: [{ active: "desc" as const }, { name: "asc" as const }],
  };
  const [units, categories, taxes, custom] = await Promise.all([
    db.unit.findMany(query),
    db.category.findMany({ where: { companyId } }),
    db.tax.findMany(query),
    getCustomFields(ctx, "PRODUCT"),
  ]);
  const tree = categoryTree(categories).sort((a, b) => Number(b.active) - Number(a.active));
  const find = <T>(rows: T[], text: string, ...names: ((row: T) => string)[]) => {
    const row = rows.find((r) => names.some((name) => plain(name(r)) === plain(text)));
    if (!row) throw new UserError(`"${text}" no existe`);
    return row;
  };
  const active = (rows: { active: boolean; name: string }[]) =>
    rows.filter((r) => r.active).map((r) => r.name);
  return [
    { label: "Nombre", field: "name", set: (v, text) => (v.name = text) },
    { label: "SKU", field: "sku", text: true, set: (v, text) => (v.sku = text) },
    {
      label: "Tipo",
      field: "type",
      options: Object.keys(TYPES),
      set: (v, text) => (v.type = choose(TYPES, text)),
    },
    {
      label: "Unidad",
      field: "unitId",
      options: active(units),
      set: (v, text) => {
        v.unitId = find(
          units,
          text,
          (u) => u.name,
          (u) => u.symbol,
        ).id;
      },
    },
    {
      label: "Categoría",
      field: "categoryId",
      options: tree.filter((c) => c.active).map((c) => c.path),
      set: (v, text) => (v.categoryId = find(tree, text, (c) => c.path).id),
    },
    {
      label: "Código de barras",
      field: "barcode",
      text: true,
      set: (v, text) => (v.barcode = text),
    },
    { label: "Clave SAT", field: "satCode", text: true, set: (v, text) => (v.satCode = text) },
    // Sin el permiso la columna no se usa, y la revisión lo dice.
    ...(can(ctx.permissions, "product.price")
      ? [
          {
            label: "Precio",
            field: "price" as const,
            set: (v: ProductValues, text: string) => (v.price = numberText(text, 2)),
          },
        ]
      : []),
    {
      label: "Impuestos",
      field: "taxIds",
      options: ["Ninguno", ...active(taxes)],
      set: (v, text) => {
        const ids =
          plain(text) === "ninguno"
            ? []
            : text.split(",").map((name) => find(taxes, name.trim(), (t) => t.name).id);
        // Los mismos en otro orden no son un cambio.
        if (ids.length !== v.taxIds.length || ids.some((id) => !v.taxIds.includes(id)))
          v.taxIds = ids;
      },
    },
    {
      label: "Se vende",
      field: "isSold",
      options: Object.keys(YES_NO),
      set: (v, text) => (v.isSold = choose(YES_NO, text)),
    },
    {
      label: "Se compra",
      field: "isPurchased",
      options: Object.keys(YES_NO),
      set: (v, text) => (v.isPurchased = choose(YES_NO, text)),
    },
    {
      label: "Seguimiento",
      field: "tracking",
      options: Object.keys(TRACKING),
      set: (v, text) => (v.tracking = choose(TRACKING, text)),
    },
    {
      label: "Peso en kg",
      field: "weightKg",
      set: (v, text) => (v.weightKg = numberText(text)),
    },
    ...custom.map(
      ({ id, label, type, options }): Column => ({
        label,
        field: "custom",
        text: type === "TEXT",
        options: type === "BOOLEAN" ? Object.keys(YES_NO) : options,
        set: (v, text) => {
          const value = {
            TEXT: () => text,
            SELECT: () => options.find((o) => plain(o) === plain(text)) ?? text,
            NUMBER: () => numberText(text),
            BOOLEAN: () => choose(YES_NO, text),
            DATE: () =>
              text.replace(
                /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/,
                (_, d, m, y) => `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`,
              ),
          }[type]();
          v.custom = { ...v.custom, [id]: value };
        },
      }),
    ),
  ];
}

/** Encabezados y opciones con los que se arma la plantilla. */
export const importTemplate = async (ctx: Ctx) =>
  (await importColumns(ctx)).map(({ label, text = false, options = [] }) => ({
    label,
    text,
    options,
  }));

export type ImportColumn = Awaited<ReturnType<typeof importTemplate>>[number];

export type ImportRow = {
  /** Su número de fila en Excel. */
  line: number;
  name: string;
  status: "new" | "update" | "same";
  /** Columnas que cambian en uno que ya existe. */
  changes: string[];
  error?: string;
  warning?: string;
};

export type ImportResult = {
  rows: ImportRow[];
  /** Columnas del archivo que no se reconocen. */
  unused: string[];
  saved: boolean;
};

/** Deshace la transacción de una revisión o de un archivo con errores. */
class Undo extends Error {}

/**
 * Crea o actualiza productos desde un archivo; su SKU dice cuál es cada uno, y una celda vacía no cambia nada.
 * Todo o nada: con un solo error no se guarda ninguno. La revisión, sin `save`, hace lo mismo y lo deshace,
 * así que encuentra los mismos errores que al guardar.
 */
export async function importProducts(
  ctx: Ctx,
  [header, ...lines]: string[][],
  save: boolean,
): Promise<ImportResult> {
  const { companyId } = ctx;
  const columns = await importColumns(ctx);
  const used = header.map((text) => columns.find((c) => plain(c.label) === plain(text)));
  const repeated = used.find((c, i) => c && used.indexOf(c) < i);
  if (repeated) throw new UserError(`La columna ${repeated.label} está dos veces.`);
  if (!used.some((c) => c?.field === "name" || c?.field === "sku"))
    throw new UserError("La primera fila debe llevar los encabezados, con Nombre o SKU.");
  const unused = header.filter((text, i) => text.trim() && !used[i]);
  const cell = (line: string[], field: Column["field"]) =>
    (line[used.findIndex((c) => c?.field === field)] ?? "").trim();

  const skus = lines.map((line) => cell(line, "sku").toUpperCase());
  const [existing, taxes] = await Promise.all([
    db.product.findMany({
      where: { companyId, sku: { in: skus.filter(Boolean) } },
      select: { id: true, sku: true },
    }),
    db.tax.findMany({ where: { companyId, active: true, isDefault: true } }),
  ]);
  const ids = new Map(existing.map((p) => [p.sku, p.id]));
  const empty: ProductValues = {
    ...{ name: "", sku: "", barcode: "", unitId: "", categoryId: "", price: "0.00" },
    // Vacío lo rechaza el esquema: el tipo es obligatorio.
    type: "" as ProductValues["type"],
    ...{ isSold: true, isPurchased: true, active: true },
    taxIds: taxes.map((t) => t.id),
  };

  const rows: ImportRow[] = [];
  try {
    await db.$transaction(
      async (tx) => {
        for (const [i, line] of lines.entries()) {
          if (!line.some((text) => text.trim())) continue;
          const sku = skus[i];
          const id = ids.get(sku) ?? null;
          const current = id ? await getProduct(ctx, id) : null;
          const row: ImportRow = {
            line: i + 2,
            name: cell(line, "name") || current?.name || sku,
            status: id ? "update" : "new",
            changes: [],
          };
          rows.push(row);
          try {
            const first = skus.indexOf(sku);
            if (sku && first < i) throw new UserError(`El SKU ${sku} ya está en la fila ${first + 2}.`);
            const values = { ...(current ?? empty) };
            for (const [n, column] of used.entries()) {
              const text = line[n]?.trim();
              if (!column || !text) continue;
              const before = values[column.field];
              try {
                column.set(values, text);
              } catch (e) {
                if (e instanceof UserError) throw new UserError(`${column.label}: ${e.message}.`);
                throw e;
              }
              // El SKU ya coincidió, aunque se haya escrito en minúsculas.
              if (column.field !== "sku" && JSON.stringify(values[column.field]) !== JSON.stringify(before))
                row.changes.push(column.label);
            }
            if (current && !row.changes.length) {
              row.status = "same";
              continue;
            }
            if (!current) row.changes = [];
            const parsed = productSchema.safeParse(values);
            if (!parsed.success) {
              const { path, message } = parsed.error.issues[0];
              const label = columns.find((c) => c.field === path[0])?.label;
              throw new UserError(label ? `${label}: ${message}.` : `${message}.`);
            }
            try {
              await writeProduct(tx, ctx, id, parsed.data, false);
            } catch (e) {
              if (!(e instanceof ConfirmError)) throw e;
              row.warning = e.message;
              await writeProduct(tx, ctx, id, parsed.data, true);
            }
          } catch (e) {
            if (!(e instanceof UserError)) throw e;
            row.error = e.message;
          }
        }
        if (!save || rows.some((r) => r.error)) throw new Undo();
      },
      { timeout: 60_000 },
    );
  } catch (e) {
    if (!(e instanceof Undo)) throw e;
    return { rows, unused, saved: false };
  }
  return { rows, unused, saved: true };
}
