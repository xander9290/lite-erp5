"use client";
import { useWatch, type UseFormReturn } from "react-hook-form";
import { formatMoney } from "@/core/money";
import { customDefaults, customFormFields, type CustomFieldDef } from "@/ui/custom-fields";
import { Form } from "@/ui/form";
import { saveProduct } from "../actions";
import { priceWithTaxes } from "../pricing";
import type { ProductOptions } from "../queries";
import { productSchema, type ProductValues } from "../schemas";

const isGood = (form: UseFormReturn<ProductValues>) => form.watch("type") === "GOOD";

type Props = {
  id?: string;
  product?: ProductValues;
  options: ProductOptions;
  customFields: CustomFieldDef[];
  canPrice: boolean;
  readOnly?: boolean;
};

function PriceWithTaxes({
  form,
  taxes,
}: {
  form: UseFormReturn<ProductValues>;
  taxes: ProductOptions["taxes"];
}) {
  const [price, taxIds] = useWatch({
    control: form.control,
    name: ["price", "taxIds"],
  });
  if (!productSchema.shape.price.safeParse(price).success) return "Sin impuestos.";
  const chosen = taxes.filter((t) => taxIds.includes(t.value));
  return `Sin impuestos. Con impuestos: ${formatMoney(priceWithTaxes(price.trim(), chosen))}`;
}

export function ProductForm({ id, product, options, customFields, canPrice, readOnly }: Props) {
  const empty: ProductValues = {
    name: "",
    type: "GOOD",
    sku: "",
    barcode: "",
    satCode: "",
    tracking: "NONE",
    weightKg: "",
    specialCargo: false,
    maybeHazardous: false,
    unitId: "",
    categoryId: "",
    isSold: true,
    isPurchased: true,
    price: "0.00",
    units: [],
    taxIds: options.taxes.filter((t) => t.isDefault).map((t) => t.value),
    active: true,
  };
  const values = product ?? empty;
  return (
    <Form
      readOnly={readOnly}
      schema={productSchema}
      defaultValues={{
        ...values,
        custom: customDefaults(customFields, values.custom),
      }}
      fields={[
        { name: "name", label: "Nombre", section: "Datos generales" },
        {
          name: "type",
          label: "Tipo",
          type: "select",
          options: [
            { value: "GOOD", label: "Bien (lleva existencias)" },
            { value: "SERVICE", label: "Servicio" },
          ],
        },
        {
          name: "sku",
          label: "SKU",
          help: "Si lo dejas vacío, se asigna un folio.",
        },
        { name: "barcode", label: "Código de barras" },
        {
          name: "satCode",
          label: "Clave SAT",
          help: "8 dígitos del catálogo de productos y servicios. Necesaria para facturar.",
        },
        {
          name: "unitId",
          label: "Unidad",
          type: "search",
          options: options.units,
        },
        {
          name: "tracking",
          label: "Seguimiento",
          type: "select",
          options: [
            { value: "NONE", label: "Ninguno" },
            { value: "LOT", label: "Por lote y caducidad" },
            { value: "SERIAL", label: "Por número de serie" },
          ],
          help: "Tipo, unidad y seguimiento no cambian cuando ya tiene movimientos o compras.",
        },
        {
          name: "categoryId",
          label: "Categoría",
          type: "search",
          options: options.categories,
        },
        { name: "isSold", label: "Se vende", type: "checkbox" },
        { name: "isPurchased", label: "Se compra", type: "checkbox" },
        ...(product
          ? [
              {
                name: "active" as const,
                label: "Activo",
                type: "checkbox" as const,
                help: "Desactívalo para archivar el producto.",
              },
            ]
          : []),
        {
          name: "price",
          label: "Precio base",
          section: "Precio e impuestos",
          type: "money",
          places: 4,
          disabled: !canPrice,
          help: (form) => <PriceWithTaxes form={form} taxes={options.taxes} />,
        },
        {
          name: "taxIds",
          label: "Impuestos",
          type: "tags",
          options: options.taxes,
        },
        {
          name: "weightKg",
          label: "Peso en kg",
          section: "Carta Porte",
          type: "quantity",
          places: 4,
          when: isGood,
          help: "De una unidad, con su empaque.",
        },
        {
          name: "specialCargo",
          label: "Peligroso o medicamento",
          type: "checkbox",
          when: isGood,
          help: "Su Carta Porte pide más datos y todavía no se timbra.",
        },
        {
          name: "maybeHazardous",
          label: "Clave que puede ser peligrosa",
          type: "checkbox",
          when: (form) => isGood(form) && !form.watch("specialCargo"),
          help: "Su clave SAT dice “0,1” en material peligroso: la Carta Porte declara que no lo es.",
        },
        {
          name: "units",
          label: "Unidades de compra",
          type: "lines",
          emptyRow: { name: "", factor: "" },
          columns: [
            { name: "name", label: "Nombre, como Caja" },
            {
              name: "factor",
              label: "Cuántas unidades contiene",
              type: "quantity",
            },
          ],
          help: "Opcional. Para comprar en cajas o bultos y que entre en la unidad del producto.",
        },
        ...customFormFields<ProductValues>(customFields, values.custom),
      ]}
      onSubmit={(values, confirmed) => saveProduct({ id: id ?? null, values, confirmed })}
      successHref={id ? undefined : (savedId) => `/productos/${savedId}`}
    />
  );
}
