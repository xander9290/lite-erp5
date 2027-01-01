"use client";
import { Ban, Check } from "lucide-react";
import type { UseFormReturn } from "react-hook-form";
import { PICK_STEPS } from "@/core/shipping";
import { ConfirmActions } from "@/ui/confirm-actions";
import { Form, type Option } from "@/ui/form";
import { LocationCell, type LocationOption } from "@/ui/location-cell";
import {
  cancelDocument,
  confirmDocument,
  findGoods,
  saveDocument,
  saveLocation,
  saveMinimums,
  saveWarehouse,
} from "../actions";
import {
  documentSchema,
  minimumsSchema,
  singleLocationSchema,
  warehouseSchema,
  type DocumentValues,
  type LocationValues,
  type WarehouseValues,
} from "../schemas";

type WarehouseFormProps = {
  id?: string;
  warehouse?: WarehouseValues;
  branches: Option[];
  /** La que se propone al crear. */
  branchId?: string;
  readOnly?: boolean;
};

export function WarehouseForm({
  id,
  warehouse,
  branches,
  branchId = "",
  readOnly,
}: WarehouseFormProps) {
  return (
    <Form
      readOnly={readOnly}
      schema={warehouseSchema}
      defaultValues={
        warehouse ?? {
          name: "",
          branchId,
          pickSteps: "1" as const,
          allowNegative: false,
          usesLocations: false,
          locations: [],
          active: true,
        }
      }
      fields={[
        { name: "name", label: "Nombre" },
        {
          name: "branchId",
          label: "Sucursal",
          type: "search",
          options: branches,
          help: "Al cambiarla, sus documentos pasan a la otra sucursal; los folios no cambian.",
        },
        {
          name: "pickSteps",
          label: "Surtido",
          type: "select",
          options: Object.entries(PICK_STEPS).map(([value, label]) => ({ value, label })),
          help: "Lo que el cliente recoge después lleva al menos 2 etapas, y lo que se envía, 3. Cambiarlo solo afecta a las ventas que se confirmen después.",
        },
        {
          name: "allowNegative",
          label: "Permitir negativos",
          type: "checkbox",
          help: "Deja sacar mercancía aunque el sistema no tenga existencias. No aplica a lotes ni series.",
        },
        {
          name: "usesLocations",
          label: "Usar ubicaciones",
          type: "checkbox",
          help: "Lleva la existencia en cada lugar del almacén, como A-01-03. Lo que ya hay empieza sin ubicación.",
        },
        ...(warehouse
          ? [
              {
                name: "active" as const,
                label: "Activo",
                type: "checkbox" as const,
                help: "Desactívalo para archivarlo. Debe quedar sin existencias.",
              },
            ]
          : []),
        {
          name: "locations",
          label: "Ubicaciones",
          type: "lines",
          when: (form) => form.watch("usesLocations"),
          emptyRow: { id: "", code: "", description: "", active: true },
          columns: [
            { name: "code", label: "Código" },
            { name: "description", label: "Descripción", width: "min-w-64" },
            { name: "active", label: "Activa", type: "checkbox" },
          ],
          help: "Se surte en el orden de los códigos: A-2 va antes que A-10. La que ya se usó no se quita; se desactiva.",
        },
      ]}
      onSubmit={(values) => saveWarehouse({ id: id ?? null, values })}
      successHref={id ? undefined : (savedId) => `/almacenes/${savedId}`}
    />
  );
}

type LocationFormProps = {
  id?: string;
  location?: LocationValues;
  /** Los que usan ubicaciones. */
  warehouses: Option[];
  readOnly?: boolean;
};

export function LocationForm({ id, location, warehouses, readOnly }: LocationFormProps) {
  return (
    <Form
      readOnly={readOnly}
      schema={singleLocationSchema}
      defaultValues={
        location ?? {
          warehouseId: warehouses.length === 1 ? warehouses[0].value : "",
          code: "",
          description: "",
          active: true,
        }
      }
      fields={[
        {
          name: "warehouseId",
          label: "Almacén",
          type: "search",
          options: warehouses,
          disabled: !!id,
          help: id
            ? "No se cambia; para llevar piezas a otro almacén, haz un traspaso."
            : "Solo aparecen los que tienen encendido Usar ubicaciones.",
        },
        {
          name: "code",
          label: "Código",
          help: "Como A-01-03. Se surte en el orden de los códigos: A-2 va antes que A-10.",
        },
        { name: "description", label: "Descripción", help: "Opcional" },
        ...(id
          ? [
              {
                name: "active" as const,
                label: "Activa",
                type: "checkbox" as const,
                help: "Desactívala para archivarla. Debe quedar sin existencias.",
              },
            ]
          : []),
      ]}
      onSubmit={(values) => saveLocation({ id: id ?? null, values })}
      successHref={id ? undefined : (savedId) => `/ubicaciones/${savedId}`}
    />
  );
}

type DocumentActionsProps = {
  id: string;
  canConfirm?: boolean;
  canCancel?: boolean;
  /** Con cambios sin guardar se confirmaría algo distinto a lo que se ve. */
  disabled?: boolean;
};

export function DocumentActions({ id, canConfirm, canCancel, disabled }: DocumentActionsProps) {
  return (
    <ConfirmActions
      disabled={disabled}
      title={disabled ? "Guarda o descarta los cambios primero" : undefined}
      actions={[
        ...(canConfirm
          ? [
              {
                label: "Confirmar",
                accept: "Confirmar de todos modos",
                icon: <Check size={15} aria-hidden="true" />,
                run: (confirmed: boolean) => confirmDocument({ id, confirmed }),
              },
            ]
          : []),
        ...(canCancel
          ? [
              {
                label: "Cancelar movimiento",
                accept: "Sí, cancelar movimiento",
                danger: true,
                icon: <Ban size={15} aria-hidden="true" />,
                run: (confirmed: boolean) => cancelDocument({ id, confirmed }),
              },
            ]
          : []),
      ]}
    />
  );
}

type DocumentFormProps = {
  type: DocumentValues["type"];
  warehouses: Option[];
  /** A dónde puede entrar un traspaso: también otras sucursales. */
  destinations?: Option[];
  document?: { id: string; values: DocumentValues };
  /** Muestra las columnas de lote o serie y caducidad. */
  lots: boolean;
  /** Vacío si ningún almacén las usa: no se muestran esas columnas. */
  locations: LocationOption[];
  canCost: boolean;
  canConfirm?: boolean;
  canCancel?: boolean;
};

export function DocumentForm({
  type,
  warehouses,
  destinations = [],
  document,
  lots,
  locations,
  canCost,
  canConfirm,
  canCancel,
}: DocumentFormProps) {
  const emptyRow = {
    productId: "",
    productLabel: "",
    quantity: "",
    lotCode: "",
    expiresAt: "",
    unitCost: "",
    locationId: "",
    toLocationId: "",
  };
  const incoming = type === "IN" || type === "ADJUST";
  const locationColumn = (name: "locationId" | "toLocationId", label: string) => ({
    name,
    label,
    width: "min-w-40",
    render: (row: number, form: UseFormReturn<DocumentValues>) => (
      <LocationCell
        form={form}
        name={`lines.${row}.${name}`}
        warehouse={name === "locationId" ? "warehouseId" : "toWarehouseId"}
        locations={locations}
        accessibleLabel={`${label}, fila ${row + 1}`}
      />
    ),
  });
  /** Las del almacén anterior ya no sirven. */
  const clear =
    (name: "locationId" | "toLocationId") => (_: string, form: UseFormReturn<DocumentValues>) =>
      form.getValues("lines").forEach((_, i) => form.setValue(`lines.${i}.${name}`, ""));
  return (
    <Form
      schema={documentSchema}
      defaultValues={
        document?.values ?? {
          type,
          warehouseId: warehouses.length === 1 ? warehouses[0].value : "",
          toWarehouseId: "",
          reason: "",
          lines: [emptyRow],
        }
      }
      fields={[
        {
          name: "warehouseId",
          label: type === "TRANSFER" ? "Sale de" : "Almacén",
          type: "search",
          options: warehouses,
          onChoose: clear("locationId"),
        },
        ...(type === "TRANSFER"
          ? [
              {
                name: "toWarehouseId" as const,
                label: "Entra a",
                type: "search" as const,
                options: destinations,
                onChoose: clear("toLocationId"),
              },
            ]
          : []),
        { name: "reason", label: type === "TRANSFER" ? "Notas" : "Motivo" },
        {
          name: "lines",
          label: "Productos",
          type: "lines",
          emptyRow,
          columns: [
            {
              name: "productId",
              label: "Producto",
              width: "min-w-64",
              search: { find: findGoods, labelName: "productLabel" },
            },
            {
              name: "quantity",
              label: type === "ADJUST" ? "Contado" : "Cantidad",
              type: "quantity",
            },
            ...(locations.length
              ? [locationColumn("locationId", type === "TRANSFER" ? "De ubicación" : "Ubicación")]
              : []),
            ...(locations.length && type === "TRANSFER"
              ? [locationColumn("toLocationId", "A ubicación")]
              : []),
            ...(lots ? [{ name: "lotCode", label: "Lote o serie" }] : []),
            ...(lots && incoming
              ? [
                  {
                    name: "expiresAt",
                    label: "Caducidad",
                    type: "date" as const,
                  },
                ]
              : []),
            ...(type === "IN" && canCost
              ? [
                  {
                    name: "unitCost",
                    label: "Costo unitario",
                    type: "money" as const,
                    places: 6,
                  },
                ]
              : []),
          ],
          help: [
            type === "ADJUST" &&
              "Escribe lo que contaste, sin lo vendido por surtir. Al confirmar se registra la diferencia; lo que no anotes no cambia.",
            type === "IN" && canCost && "Sin costo, entra con el costo promedio actual.",
            locations.length > 0 && LOCATION_HELP[type],
          ]
            .filter(Boolean)
            .join(" "),
        },
      ]}
      onSubmit={(values) => saveDocument({ id: document?.id ?? null, values })}
      successHref={document ? undefined : (id) => `/movimientos/${id}`}
      actions={
        document &&
        ((isDirty) => (
          <DocumentActions
            id={document.id}
            canConfirm={canConfirm}
            canCancel={canCancel}
            disabled={isDirty}
          />
        ))
      }
    />
  );
}

const LOCATION_HELP = {
  IN: "Sin ubicación, entra a la habitual del producto.",
  OUT: "Sin ubicación, se toma en el orden del almacén.",
  TRANSFER: "Para cambiar de ubicación, elige el mismo almacén en los dos campos.",
  ADJUST: "Cuenta cada ubicación en su propia línea.",
};

type MinimumsFormProps = {
  productId: string;
  warehouses: {
    id: string;
    name: string;
    quantity: string;
    minimum: string;
    reserved: string;
    usesLocations: boolean;
    locationId: string;
  }[];
  locations: LocationOption[];
  readOnly?: boolean;
};

export function MinimumsForm({ productId, warehouses, locations, readOnly }: MinimumsFormProps) {
  return (
    <Form
      readOnly={readOnly}
      schema={minimumsSchema}
      defaultValues={{
        minimums: Object.fromEntries(warehouses.map((w) => [w.id, w.minimum])),
        locations: Object.fromEntries(warehouses.map((w) => [w.id, w.locationId])),
      }}
      fields={[
        ...warehouses.map((w, i) => ({
          name: `minimums.${w.id}` as const,
          label: w.name,
          section: i ? undefined : "Mínimo por almacén",
          type: "quantity" as const,
          help: `Hay ${w.quantity}${w.reserved && `; apartado: ${w.reserved}`}.`,
        })),
        ...warehouses
          .filter((w) => w.usesLocations)
          .map((w, i) => ({
            name: `locations.${w.id}` as const,
            label: w.name,
            section: i ? undefined : "Ubicación habitual",
            type: "search" as const,
            options: locations.filter((l) => l.warehouseId === w.id),
            help: i ? undefined : "A donde entra el producto si no se indica otra.",
          })),
      ]}
      onSubmit={(values) => saveMinimums({ productId, values })}
    />
  );
}
