"use client";
import { Ban, Check } from "lucide-react";
import { ConfirmActions } from "@/ui/confirm-actions";
import { Form, type Option } from "@/ui/form";
import {
  cancelDocument,
  confirmDocument,
  findGoods,
  saveDocument,
  saveMinimums,
  saveWarehouse,
} from "../actions";
import {
  documentSchema,
  minimumsSchema,
  warehouseSchema,
  type DocumentValues,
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
          allowNegative: false,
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
          name: "allowNegative",
          label: "Permitir negativos",
          type: "checkbox",
          help: "Deja sacar mercancía aunque el sistema no tenga existencias. No aplica a lotes ni series.",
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
      ]}
      onSubmit={(values) => saveWarehouse({ id: id ?? null, values })}
      successHref={id ? undefined : (savedId) => `/almacenes/${savedId}`}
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
  };
  const incoming = type === "IN" || type === "ADJUST";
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
        },
        ...(type === "TRANSFER"
          ? [
              {
                name: "toWarehouseId" as const,
                label: "Entra a",
                type: "search" as const,
                options: destinations,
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
          help:
            type === "ADJUST"
              ? "Escribe lo que contaste, sin lo vendido por surtir. Al confirmar se registra la diferencia; lo que no anotes no cambia."
              : type === "IN" && canCost
                ? "Sin costo, entra con el costo promedio actual."
                : undefined,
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

type MinimumsFormProps = {
  productId: string;
  warehouses: { id: string; name: string; quantity: string; minimum: string; toPick?: string }[];
  readOnly?: boolean;
};

export function MinimumsForm({ productId, warehouses, readOnly }: MinimumsFormProps) {
  return (
    <Form
      readOnly={readOnly}
      schema={minimumsSchema}
      defaultValues={{
        minimums: Object.fromEntries(warehouses.map((w) => [w.id, w.minimum])),
      }}
      fields={warehouses.map((w, i) => ({
        name: `minimums.${w.id}` as const,
        label: w.name,
        section: i ? undefined : "Mínimo por almacén",
        type: "quantity" as const,
        help: `Hay ${w.quantity}${w.toPick ? `, más ${w.toPick} por surtir` : ""}.`,
      }))}
      onSubmit={(values) => saveMinimums({ productId, values })}
    />
  );
}
