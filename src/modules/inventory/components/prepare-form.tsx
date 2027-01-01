"use client";
import { Decimal } from "@/core/money";
import { Form, type Option } from "@/ui/form";
import { prepare } from "../actions";
import type { preparable } from "../queries";
import { prepareSchema } from "../schemas";

type Props = {
  products: Awaited<ReturnType<typeof preparable>>;
  productId: string;
  warehouses: Option[];
};

/** Hacer un bien con su receta. */
export function PrepareForm({ products, productId, warehouses }: Props) {
  /** Una cantidad de la receta por las tandas capturadas. */
  const times = (quantity: string, batches: string) =>
    new Decimal(quantity)
      .times(Number(batches) || 0)
      .toDecimalPlaces(4)
      .toFixed();
  return (
    <Form
      schema={prepareSchema}
      defaultValues={{
        ...{ productId, warehouseId: warehouses.length === 1 ? warehouses[0].value : "" },
        ...{ batches: "1", quantity: "", notes: "" },
      }}
      fields={[
        { name: "productId", label: "Producto", type: "search", options: products },
        { name: "warehouseId", label: "Almacén", type: "search", options: warehouses },
        {
          name: "batches",
          label: "Tandas",
          section: "Cantidades",
          type: "quantity",
          help: (form) => {
            const p = products.find((p) => p.value === form.watch("productId"));
            const batches = form.watch("batches");
            return p
              ? `Se usará: ${p.ingredients.map((i) => `${times(i.quantity, batches)} ${i.symbol} de ${i.name}`).join(", ")}.`
              : "Cuántas veces se hizo la receta. Media tanda es 0.5.";
          },
        },
        {
          name: "quantity",
          label: "Salieron",
          type: "quantity",
          help: (form) => {
            const p = products.find((p) => p.value === form.watch("productId"));
            return p
              ? `Vacío toma lo que rinde la receta: ${times(p.yields, form.watch("batches"))} ${p.symbol}. Si salió menos, el costo de cada uno sube.`
              : "Vacío toma lo que rinde la receta.";
          },
        },
        { name: "notes", label: "Notas" },
      ]}
      submitLabel="Preparar"
      submitClean
      onSubmit={prepare}
      successHref={(id) => `/movimientos/${id}`}
    />
  );
}
