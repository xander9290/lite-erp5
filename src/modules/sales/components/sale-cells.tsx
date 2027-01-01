"use client";
import { useWatch, type UseFormReturn } from "react-hook-form";
import { showDate } from "@/core/dates";
import { chosenModifiers } from "@/core/menu";
import { Decimal, decimalText, formatMoney } from "@/core/money";
import { NumberField } from "@/ui/number-field";
import { priceLines } from "../pricing";
import type { SaleProduct } from "../queries";
import type { SaleValues } from "../schemas";

export type SaleForm = UseFormReturn<SaleValues>;
export type Products = Map<string, SaleProduct>;
export type CellProps = { form: SaleForm; row: number; products: Products };

/** Las líneas como están escritas, con sus importes. */
export function usePricedLines(form: SaleForm, products: Products) {
  const lines = useWatch({ control: form.control, name: "lines" });
  return { lines, amounts: priceLines(lines, products) };
}

/** Modificadores y nota de una línea, como "Término medio, sin sal". */
export const lineDetail = (
  { modifiers = [], note, sent }: Pick<SaleValues["lines"][number], "modifiers" | "note" | "sent">,
  product?: SaleProduct,
) =>
  [
    ...(sent?.modifiers ?? chosenModifiers(product?.groups ?? [], modifiers)).map((m) => m.name),
    note,
  ]
    .filter(Boolean)
    .join(", ");

export function PriceSourceCell({
  form,
  row,
  products,
  canPrice,
}: CellProps & { canPrice: boolean }) {
  const { lines, amounts } = usePricedLines(form, products);
  const line = lines[row];
  if (!line) return null;
  const product = products.get(line.productId);
  const others = (source: string) => lines.map((l, i) => (i === row ? { ...l, source } : l));
  return (
    <select
      aria-label={`Precio de, fila ${row + 1}`}
      className="select w-full select-sm"
      value={line.source}
      // No espera los precios: con Enter se pasa siempre por las mismas columnas.
      disabled={!line.productId}
      onChange={(e) => {
        const source = e.target.value;
        // El precio libre parte del que ya tenía la línea.
        const current = amounts[row]?.unitPrice.minus(amounts[row].extraPrice);
        form.setValue(
          `lines.${row}.unitPrice`,
          source === "manual" && current ? decimalText(current) : "",
        );
        form.setValue(`lines.${row}.source`, source, { shouldDirty: true });
      }}
    >
      {!product?.prices.some((p) => p.source === line.source) && line.source !== "manual" && (
        <option value={line.source}>{product ? "Lista archivada: elige otra" : ""}</option>
      )}
      {product?.prices.map((p) => {
        const price = priceLines(others(p.source), products)[row]?.unitPrice;
        return (
          <option key={p.source} value={p.source}>
            {p.name} · {price && formatMoney(price)}
          </option>
        );
      })}
      {(canPrice || line.source === "manual") && <option value="manual">Precio libre</option>}
    </select>
  );
}

export function PriceCell({ form, row, products, canPrice }: CellProps & { canPrice: boolean }) {
  const { lines, amounts } = usePricedLines(form, products);
  const price = amounts[row]?.unitPrice;
  if (lines[row]?.source !== "manual")
    return (
      <span className="block px-2 text-right tabular-nums">{price && formatMoney(price)}</span>
    );
  const error = form.formState.errors.lines?.[row]?.unitPrice?.message;
  return (
    <>
      <NumberField
        form={form}
        name={`lines.${row}.unitPrice`}
        kind="money"
        places={4}
        accessibleLabel={`Precio, fila ${row + 1}`}
        invalid={!!error}
        readOnly={!canPrice}
      />
      {error && <p className="px-2 pb-1 text-xs text-error">{error}</p>}
    </>
  );
}

export function DiscountCell({
  form,
  row,
  canPrice,
}: Omit<CellProps, "products"> & { canPrice: boolean }) {
  const error = form.formState.errors.lines?.[row]?.discount?.message;
  return (
    <>
      <NumberField
        form={form}
        name={`lines.${row}.discount`}
        kind="percent"
        accessibleLabel={`Descuento, fila ${row + 1}`}
        invalid={!!error}
        readOnly={!canPrice}
      />
      {error && <p className="px-2 pb-1 text-xs text-error">{error}</p>}
    </>
  );
}

export function AmountCell({ form, row, products }: CellProps) {
  const { amounts } = usePricedLines(form, products);
  const subtotal = amounts[row]?.subtotal;
  return (
    <span className="block px-2 text-right tabular-nums">{subtotal && formatMoney(subtotal)}</span>
  );
}

const sum = (stock: SaleProduct["stock"]) =>
  stock.reduce((total, s) => total.plus(s.quantity), new Decimal(0));

export function AvailableCell({ form, row, products }: CellProps) {
  const [warehouseId, line] = useWatch({
    control: form.control,
    name: ["warehouseId", `lines.${row}`],
  });
  const product = line && products.get(line.productId);
  if (!product?.movesStock) return null;
  const available = sum(
    product.stock.filter(
      (s) => s.warehouseId === warehouseId && (!line.lotCode || s.lotCode === line.lotCode),
    ),
  );
  const short = available.lessThan(Number(line.quantity) || 0);
  return (
    <span
      className={`block px-2 text-right tabular-nums ${short ? "font-semibold text-error" : ""}`}
    >
      {available.toFixed()} {product.symbol}
    </span>
  );
}

export function LotCell({ form, row, products }: CellProps) {
  const [warehouseId, line] = useWatch({
    control: form.control,
    name: ["warehouseId", `lines.${row}`],
  });
  const product = line && products.get(line.productId);
  if (!product?.tracked) return null;
  const lots = product.stock.filter((s) => s.warehouseId === warehouseId && s.lotCode);
  return (
    <select
      aria-label={`Lote o serie, fila ${row + 1}`}
      className="select w-full select-sm"
      value={line.lotCode}
      onChange={(e) =>
        form.setValue(`lines.${row}.lotCode`, e.target.value, {
          shouldDirty: true,
        })
      }
    >
      <option value="">Elige uno</option>
      {line.lotCode && !lots.some((l) => l.lotCode === line.lotCode) && (
        <option value={line.lotCode}>{line.lotCode} · sin existencia aquí</option>
      )}
      {lots.map((l) => (
        <option key={l.lotCode} value={l.lotCode}>
          {l.lotCode} · {l.quantity}
          {l.expiresAt && ` · caduca ${showDate(l.expiresAt)}`}
        </option>
      ))}
    </select>
  );
}
