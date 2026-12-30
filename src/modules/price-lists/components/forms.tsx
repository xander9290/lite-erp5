"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Form, type Option } from "@/ui/form";
import { SheetActions } from "@/ui/sheet";
import { adjustPriceList, savePriceList, saveProductTiers } from "../actions";
import {
  priceListSchema,
  productTiersSchema,
  type PriceListValues,
  type ProductTiersValues,
} from "../schemas";

type PriceListFormProps = {
  id?: string;
  list?: PriceListValues;
  customers?: number;
  /** Otras listas activas a las que pueden pasar los clientes. */
  others?: Option[];
  readOnly?: boolean;
};

export function PriceListForm({
  id,
  list,
  customers = 0,
  others = [],
  readOnly,
}: PriceListFormProps) {
  return (
    <Form
      readOnly={readOnly}
      schema={priceListSchema}
      defaultValues={list ?? { name: "", discount: "0", active: true, replacementId: "" }}
      fields={[
        { name: "name", label: "Nombre" },
        {
          name: "discount",
          label: "Descuento general (%)",
          inputMode: "decimal",
          help: "Sobre el precio base, para los productos sin precio fijo.",
        },
        ...(list
          ? [
              {
                name: "active" as const,
                label: "Activa",
                type: "checkbox" as const,
                help: "Desactívala para archivar la lista.",
              },
            ]
          : []),
        ...(list && customers
          ? [
              {
                name: "replacementId" as const,
                label: "Al archivar, pasar sus clientes a",
                type: "select" as const,
                options: others,
                help: `Clientes que la usan: ${customers}.`,
              },
            ]
          : []),
      ]}
      onSubmit={(values) => savePriceList({ id: id ?? null, values })}
      successHref="/listas"
    />
  );
}

type ProductTiersFormProps = {
  priceListId: string;
  tiers?: ProductTiersValues;
  search?: (q: string) => Promise<Option[]>;
  readOnly?: boolean;
};

/** Con `search` y sin `tiers`, agrega un producto a la lista. */
export function ProductTiersForm({ priceListId, tiers, search, readOnly }: ProductTiersFormProps) {
  return (
    <Form
      readOnly={readOnly}
      schema={productTiersSchema}
      defaultValues={tiers ?? { productId: "", tiers: [{ minQuantity: "1", price: "" }] }}
      fields={[
        ...(!search
          ? []
          : [
              {
                name: "productId" as const,
                label: "Producto",
                type: "search" as const,
                search,
              },
            ]),
        {
          name: "tiers",
          label: "Precios sin impuestos",
          type: "lines",
          emptyRow: { minQuantity: "", price: "" },
          columns: [
            { name: "minQuantity", label: "Desde (cantidad)" },
            { name: "price", label: "Precio" },
          ],
          help: tiers && "Quita todas las filas para sacar el producto de la lista.",
        },
      ]}
      onSubmit={(values) => saveProductTiers({ priceListId, values, isNew: !tiers })}
      successHref={`/listas/${priceListId}`}
    />
  );
}

export function ApplyAdjustment({ id, percent }: { id: string; percent: string }) {
  const router = useRouter();
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  return (
    <SheetActions>
      <button
        className="btn btn-primary btn-sm"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const result = await adjustPriceList({ id, percent }).catch(() => ({
              error: "No se pudo aplicar. Revisa la lista antes de intentarlo de nuevo.",
            }));
            if (result.error) setError(result.error);
            else router.push(`/listas/${id}`);
          })
        }
      >
        {pending ? "Aplicando…" : `Aplicar ${percent} % a toda la lista`}
      </button>
      {error && (
        <p role="alert" className="mt-2 alert w-full basis-full alert-error">
          {error}
        </p>
      )}
    </SheetActions>
  );
}
