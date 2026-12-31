"use client";
import { useState } from "react";
import { useWatch, type UseFormReturn } from "react-hook-form";
import { showDate } from "@/core/dates";
import { Decimal, decimalText, formatMoney } from "@/core/money";
import { cfdiUseOptions } from "@/core/sat";
import { Form, type Option } from "@/ui/form";
import { NumberField } from "@/ui/number-field";
import { Totals } from "@/ui/totals";
import {
  findCustomers,
  findSaleProducts,
  getSaleCustomer,
  getSaleProduct,
  saveSale,
} from "../actions";
import { priceLines } from "../pricing";
import type { SaleCustomer, SaleProduct, ShippingOption } from "../queries";
import { saleSchema, type SaleValues } from "../schemas";
import { SaleActions } from "./sale-actions";

type SaleForm = UseFormReturn<SaleValues>;
type Products = Map<string, SaleProduct>;
type CellProps = { form: SaleForm; row: number; products: Products };

/** Las líneas como están escritas, con sus importes. */
function usePricedLines(form: SaleForm, products: Products) {
  const lines = useWatch({ control: form.control, name: "lines" });
  return { lines, amounts: priceLines(lines, products) };
}

function PriceSourceCell({ form, row, products, canPrice }: CellProps & { canPrice: boolean }) {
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
        const current = amounts[row]?.unitPrice;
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

function PriceCell({ form, row, products, canPrice }: CellProps & { canPrice: boolean }) {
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

function DiscountCell({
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

function AmountCell({ form, row, products }: CellProps) {
  const { amounts } = usePricedLines(form, products);
  const subtotal = amounts[row]?.subtotal;
  return (
    <span className="block px-2 text-right tabular-nums">{subtotal && formatMoney(subtotal)}</span>
  );
}

const sum = (stock: SaleProduct["stock"]) =>
  stock.reduce((total, s) => total.plus(s.quantity), new Decimal(0));

function AvailableCell({ form, row, products }: CellProps) {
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

function LotCell({ form, row, products }: CellProps) {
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

function SaleTotals({ form, products }: Omit<CellProps, "row">) {
  return <Totals lines={usePricedLines(form, products).amounts} />;
}

function customerHelp(c: SaleCustomer | null) {
  if (!c) return undefined;
  return [
    c.priceListName ? `Lista: ${c.priceListName}` : "Sin lista de precios: no se podrá confirmar",
    c.credit ? `Crédito: ${c.credit}` : "De contado",
    `Debe ${c.owed}`,
  ].join(" · ");
}

type Props = {
  sale?: { id: string; folio: string; values: SaleValues };
  /** Cliente y productos ya elegidos en `sale`. */
  customer?: SaleCustomer | null;
  products?: SaleProduct[];
  warehouses: Option[];
  members: Option[];
  shipping: ShippingOption[];
  /** Quien usa el sistema. */
  me: string;
  today: string;
  /** Muestra la columna de lote o serie. */
  lots: boolean;
  canPrice: boolean;
  canConfirm: boolean;
};

export function SaleForm(props: Props) {
  const { sale, warehouses, members, me, lots, canPrice } = props;
  const [customer, setCustomer] = useState(props.customer ?? null);
  const [products, setProducts] = useState<Products>(
    () => new Map(props.products?.map((p) => [p.id, p])),
  );
  const defaultSource = customer?.priceListId ?? "base";
  const emptyRow = {
    productId: "",
    productLabel: "",
    quantity: "1",
    source: defaultSource,
    unitPrice: "",
    discount: "",
    lotCode: "",
  };

  async function chooseCustomer(id: string, form: SaleForm) {
    const next = await getSaleCustomer(id).catch(() => null);
    if (!next || form.getValues("customerId") !== id) return;
    setCustomer(next);
    form.setValue("salespersonId", next.salespersonId ?? me, {
      shouldDirty: true,
    });
    form.setValue("cfdiUse", next.getsInvoice ? next.cfdiUse : "", { shouldDirty: true });
    form.setValue("deliveryAddressId", next.addressId, { shouldDirty: true });
    // Las líneas que seguían la lista del cliente anterior toman la del nuevo.
    form.getValues("lines").forEach((l, i) => {
      if (l.source === defaultSource)
        form.setValue(`lines.${i}.source`, next.priceListId ?? "base", {
          shouldDirty: true,
        });
    });
  }

  async function chooseProduct(id: string, row: number, form: SaleForm) {
    const product = await getSaleProduct(id).catch(() => undefined);
    if (!product || form.getValues(`lines.${row}.productId`) !== id) return;
    setProducts((all) => new Map(all).set(id, product));
    const first = product.stock.find((s) => s.warehouseId === form.getValues("warehouseId"));
    form.setValue(`lines.${row}.lotCode`, (product.tracked && first?.lotCode) || "");
  }

  return (
    <Form
      schema={saleSchema}
      defaultValues={
        sale?.values ?? {
          customerId: "",
          customerLabel: "",
          warehouseId: warehouses.length === 1 ? warehouses[0].value : "",
          salespersonId: me,
          attendedById: me,
          date: props.today,
          cfdiUse: "",
          shippingMethodId: "",
          deliveryAddressId: "",
          notes: "",
          lines: [emptyRow],
        }
      }
      fields={[
        {
          name: "customerId",
          label: "Cliente",
          section: "Cliente",
          type: "search",
          search: findCustomers,
          labelName: "customerLabel",
          onChoose: chooseCustomer,
          help: customerHelp(customer),
        },
        {
          name: "salespersonId",
          label: "Vendedor",
          type: "search",
          options: members,
          help: "El asignado al cliente.",
        },
        {
          name: "attendedById",
          label: "Atendió",
          type: "search",
          options: members,
          help: "Quien atendió esta venta.",
        },
        { name: "warehouseId", label: "Almacén", type: "search", options: warehouses },
        {
          name: "cfdiUse",
          label: "Uso de CFDI",
          section: "Venta",
          type: "search",
          options: cfdiUseOptions,
          when: () => !!customer?.getsInvoice,
          help: "Nace con el habitual del cliente. Cámbialo si pidió otro para esta venta.",
        },
        { name: "date", label: "Fecha", type: "date" },
        {
          name: "shippingMethodId",
          label: "Distribución",
          type: "search",
          options: props.shipping,
          help: props.shipping.length
            ? undefined
            : "Las formas de envío se crean en Ventas › Configuración.",
        },
        {
          name: "deliveryAddressId",
          label: "Entregar en",
          type: "search",
          options: customer?.addresses ?? [],
          when: (form) =>
            !!props.shipping.find((s) => s.value === form.watch("shippingMethodId"))?.logistic,
          help:
            customer && !customer.addresses.length
              ? "No tiene direcciones de entrega. Agrégale una en Contactos."
              : undefined,
        },
        {
          name: "lines",
          label: "Productos",
          type: "lines",
          emptyRow,
          columns: [
            {
              name: "productId",
              label: "Producto",
              width: "min-w-56",
              search: {
                find: findSaleProducts,
                labelName: "productLabel",
                onChoose: chooseProduct,
              },
            },
            ...(lots
              ? [
                  {
                    name: "lotCode",
                    label: "Lote o serie",
                    width: "min-w-56",
                    render: (row: number, form: SaleForm) => (
                      <LotCell form={form} row={row} products={products} />
                    ),
                  },
                ]
              : []),
            {
              name: "quantity",
              label: "Cantidad",
              type: "quantity",
              places: (row, form) =>
                products.get(form.getValues(`lines.${row}.productId`))?.decimals === false ? 0 : 4,
              width: "min-w-20",
            },
            {
              name: "available",
              label: "Disponible",
              numeric: true,
              render: (row, form) => <AvailableCell form={form} row={row} products={products} />,
            },
            {
              name: "source",
              label: "Precio de",
              width: "min-w-48",
              render: (row, form) => (
                <PriceSourceCell form={form} row={row} products={products} canPrice={canPrice} />
              ),
            },
            {
              name: "unitPrice",
              label: "Precio",
              numeric: true,
              render: (row, form) => (
                <PriceCell form={form} row={row} products={products} canPrice={canPrice} />
              ),
            },
            {
              name: "discount",
              label: "Desc.",
              numeric: true,
              width: "min-w-16",
              render: (row, form) => <DiscountCell form={form} row={row} canPrice={canPrice} />,
            },
            {
              name: "amount",
              label: "Importe",
              numeric: true,
              render: (row, form) => <AmountCell form={form} row={row} products={products} />,
            },
          ],
          help: (form) => <SaleTotals form={form} products={products} />,
        },
        { name: "notes", label: "Notas", type: "textarea", tab: true },
      ]}
      onSubmit={(values) => saveSale({ id: sale?.id ?? null, values })}
      successHref={sale ? undefined : (id) => `/ventas/${id}`}
      actions={
        sale &&
        ((isDirty) => (
          <SaleActions
            id={sale.id}
            folio={sale.folio}
            canConfirm={props.canConfirm}
            canCancel
            disabled={isDirty}
          />
        ))
      }
    />
  );
}
