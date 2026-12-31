"use client";
import { useState } from "react";
import { useWatch, type UseFormReturn } from "react-hook-form";
import { formatMoney } from "@/core/money";
import { Form, type Option } from "@/ui/form";
import { Totals } from "@/ui/totals";
import { findPurchaseProducts, findSuppliers, getPurchaseProducts, savePurchase } from "../actions";
import { proposedCost, purchaseAmounts, type PurchasedProduct } from "../pricing";
import { purchaseSchema, type PurchaseValues } from "../schemas";
import { PurchaseActions } from "./purchase-actions";

type PurchaseForm = UseFormReturn<PurchaseValues>;
type Products = Map<string, PurchasedProduct>;
type CellProps = { form: PurchaseForm; row: number; products: Products };

function useAmounts(form: PurchaseForm, products: Products) {
  return useWatch({ control: form.control, name: "lines" }).map((line) => {
    const product = products.get(line.productId);
    return product && purchaseAmounts(line, product);
  });
}

function UnitCell({ form, row, products }: CellProps) {
  const line = useWatch({ control: form.control, name: `lines.${row}` });
  const product = line && products.get(line.productId);
  if (!product) return null;
  return (
    <select
      aria-label={`Unidad, fila ${row + 1}`}
      className="select w-full select-sm"
      value={line.unitName}
      onChange={(e) => {
        const unitName = e.target.value;
        // Un costo escrito a mano no se toca.
        if (!line.unitCost || line.unitCost === proposedCost(product, line.unitName))
          form.setValue(`lines.${row}.unitCost`, proposedCost(product, unitName));
        form.setValue(`lines.${row}.unitName`, unitName, { shouldDirty: true });
      }}
    >
      <option value="">{product.unitName}</option>
      {line.unitName && !product.units.some((u) => u.name === line.unitName) && (
        <option value={line.unitName}>{line.unitName} · ya no existe</option>
      )}
      {product.units.map((u) => (
        <option key={u.name} value={u.name}>
          {u.name} · {u.factor} {product.symbol}
        </option>
      ))}
    </select>
  );
}

function AmountCell({ form, row, products }: CellProps) {
  const subtotal = useAmounts(form, products)[row]?.subtotal;
  return (
    <span className="block px-2 text-right tabular-nums">{subtotal && formatMoney(subtotal)}</span>
  );
}

function PurchaseTotals({ form, products }: Omit<CellProps, "row">) {
  return <Totals lines={useAmounts(form, products)} />;
}

type Props = {
  purchase?: { id: string; folio: string; values: PurchaseValues };
  /** Líneas propuestas para una compra nueva. */
  suggested?: { warehouseId: string; lines: PurchaseValues["lines"] };
  /** Productos ya elegidos en las líneas. */
  products?: PurchasedProduct[];
  warehouses: Option[];
  members: Option[];
  /** Quien usa el sistema. */
  me: string;
  today: string;
  canConfirm: boolean;
};

const emptyRow = {
  productId: "",
  productLabel: "",
  unitName: "",
  quantity: "1",
  unitCost: "",
  discount: "",
};

export function PurchaseForm(props: Props) {
  const { purchase, suggested, warehouses, members } = props;
  const [products, setProducts] = useState<Products>(
    () => new Map(props.products?.map((p) => [p.id, p])),
  );

  /** Trae los costos del proveedor y los propone donde no se haya escrito otro. */
  async function load(ids: string[], form: PurchaseForm) {
    const supplierId = form.getValues("supplierId");
    const found = await getPurchaseProducts(ids, supplierId).catch(() => []);
    if (form.getValues("supplierId") !== supplierId) return;
    setProducts((all) => new Map([...all, ...found.map((p) => [p.id, p] as const)]));
    form.getValues("lines").forEach((line, i) => {
      const product = found.find((p) => p.id === line.productId);
      const before = proposedCost(products.get(line.productId), line.unitName);
      if (product && (!line.unitCost || line.unitCost === before))
        form.setValue(`lines.${i}.unitCost`, proposedCost(product, line.unitName));
    });
  }

  return (
    <Form
      schema={purchaseSchema}
      defaultValues={
        purchase?.values ?? {
          supplierId: "",
          supplierLabel: "",
          buyerId: props.me,
          warehouseId:
            suggested?.warehouseId ?? (warehouses.length === 1 ? warehouses[0].value : ""),
          date: props.today,
          expectedDate: "",
          notes: "",
          lines: suggested?.lines.length ? suggested.lines : [emptyRow],
        }
      }
      fields={[
        {
          name: "supplierId",
          label: "Proveedor",
          section: "Proveedor",
          type: "search",
          search: findSuppliers,
          labelName: "supplierLabel",
          onChoose: (_, form) => {
            const ids = form.getValues("lines").flatMap((l) => l.productId || []);
            if (ids.length) void load(ids, form);
          },
        },
        {
          name: "buyerId",
          label: "Comprador",
          type: "search",
          options: members,
        },
        {
          name: "warehouseId",
          label: "Almacén",
          section: "Compra",
          type: "search",
          options: warehouses,
        },
        { name: "date", label: "Fecha", type: "date" },
        {
          name: "expectedDate",
          label: "Se espera",
          type: "date",
          help: "Opcional",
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
                find: findPurchaseProducts,
                labelName: "productLabel",
                onChoose: (id, row, form) => {
                  form.setValue(`lines.${row}.unitName`, "");
                  form.setValue(`lines.${row}.unitCost`, "");
                  void load([id], form);
                },
              },
            },
            {
              name: "unitName",
              label: "Unidad",
              width: "min-w-36",
              render: (row, form) => <UnitCell form={form} row={row} products={products} />,
            },
            {
              name: "quantity",
              label: "Cantidad",
              type: "quantity",
              places: (row, form) => {
                const { productId, unitName } = form.getValues(`lines.${row}`);
                // Media caja puede ser un número entero de piezas.
                return products.get(productId)?.decimals === false && !unitName ? 0 : 4;
              },
            },
            { name: "unitCost", label: "Costo", type: "money", places: 4 },
            {
              name: "discount",
              label: "Desc.",
              type: "percent",
              width: "min-w-16",
            },
            {
              name: "amount",
              label: "Importe",
              numeric: true,
              render: (row, form) => <AmountCell form={form} row={row} products={products} />,
            },
          ],
          help: (form) => <PurchaseTotals form={form} products={products} />,
        },
        { name: "notes", label: "Notas", type: "textarea", tab: true },
      ]}
      onSubmit={(values) => savePurchase({ id: purchase?.id ?? null, values })}
      successHref={purchase ? undefined : (id) => `/compras/${id}`}
      actions={
        purchase &&
        ((isDirty) => (
          <PurchaseActions
            id={purchase.id}
            folio={purchase.folio}
            canConfirm={props.canConfirm}
            canCancel
            disabled={isDirty}
          />
        ))
      }
    />
  );
}
