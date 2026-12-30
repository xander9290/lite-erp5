"use client";
import { Ban, Check, PackageX, Printer, RotateCcw } from "lucide-react";
import { useWatch, type UseFormReturn } from "react-hook-form";
import { ConfirmActions } from "@/ui/confirm-actions";
import { Form, type Option } from "@/ui/form";
import {
  cancelPurchase,
  cancelReceipt,
  cancelReturn,
  closePurchase,
  confirmPurchase,
  receivePurchase,
  returnPurchase,
} from "../actions";
import { receiptSchema, returnSchema, type ReceiptValues } from "../schemas";

type PurchaseActionsProps = {
  id: string;
  canConfirm?: boolean;
  canClose?: boolean;
  canReopen?: boolean;
  canCancel?: boolean;
  /** Con cambios sin guardar se confirmaría algo distinto a lo que se ve. */
  disabled?: boolean;
};

export function PurchaseActions({ id, disabled, ...can }: PurchaseActionsProps) {
  const icon = { size: 15, "aria-hidden": true } as const;
  const actions = [
    can.canConfirm && {
      label: "Confirmar compra",
      accept: "Confirmar de todos modos",
      icon: <Check {...icon} />,
      run: (confirmed: boolean) => confirmPurchase({ id, confirmed }),
    },
    can.canClose && {
      label: "Cerrar lo pendiente",
      accept: "Sí, cerrar",
      icon: <PackageX {...icon} />,
      run: (confirmed: boolean) => closePurchase({ id, close: true, confirmed }),
    },
    can.canReopen && {
      label: "Reabrir",
      accept: "Reabrir",
      icon: <RotateCcw {...icon} />,
      run: (confirmed: boolean) => closePurchase({ id, close: false, confirmed }),
    },
    can.canCancel && {
      label: "Cancelar compra",
      accept: "Sí, cancelar compra",
      danger: true,
      icon: <Ban {...icon} />,
      run: (confirmed: boolean) => cancelPurchase({ id, confirmed }),
    },
  ];
  return (
    <>
      <a
        href={`/imprimir/compras/${id}`}
        target="_blank"
        rel="noreferrer"
        className="btn btn-ghost btn-sm"
      >
        <Printer {...icon} />
        Imprimir
      </a>
      <ConfirmActions
        disabled={disabled}
        title={disabled ? "Guarda o descarta los cambios primero" : undefined}
        actions={actions.filter((a) => !!a)}
      />
    </>
  );
}

const ANNUL = { receipt: cancelReceipt, return: cancelReturn };

export function AnnulReceiptButton({ id, kind }: { id: string; kind: keyof typeof ANNUL }) {
  return (
    <ConfirmActions
      size="btn-xs"
      actions={[
        {
          label: "Anular",
          accept: "Sí, anular",
          danger: true,
          run: (confirmed) => ANNUL[kind]({ id, confirmed }),
        },
      ]}
    />
  );
}

type PendingLine = {
  id: string;
  name: string;
  symbol: string;
  unitName: string;
  tracking: "NONE" | "LOT" | "SERIAL";
  left: string;
  netCost: string;
};

type ReceiptFormProps = {
  purchaseId: string;
  warehouseId: string;
  warehouses: Option[];
  members: Option[];
  me: string;
  lines: PendingLine[];
  showCosts: boolean;
};

type CellProps = { form: UseFormReturn<ReceiptValues>; row: number; lines: PendingLine[] };

function ProductCell({ form, row, lines }: CellProps) {
  const error = form.formState.errors.lines?.[row]?.purchaseLineId?.message;
  return (
    <>
      <select
        aria-label={`Producto, fila ${row + 1}`}
        aria-invalid={!!error}
        className="select w-full select-sm"
        {...form.register(`lines.${row}.purchaseLineId`)}
      >
        <option value="">Elige uno</option>
        {lines.map((l) => (
          <option key={l.id} value={l.id}>
            {l.name} · faltan {l.left} {l.symbol}
          </option>
        ))}
      </select>
      {error && <p className="px-2 pb-1 text-xs text-error">{error}</p>}
    </>
  );
}

function LotCell({ form, row, lines }: CellProps) {
  const id = useWatch({ control: form.control, name: `lines.${row}.purchaseLineId` });
  const tracking = lines.find((l) => l.id === id)?.tracking;
  const label = `Lote o series, fila ${row + 1}`;
  if (tracking === "LOT")
    return (
      <input
        aria-label={label}
        className="input input-sm w-full"
        {...form.register(`lines.${row}.lotCode`)}
      />
    );
  if (tracking === "SERIAL")
    return (
      <textarea
        aria-label={label}
        rows={2}
        placeholder="Una por renglón o con comas"
        className="textarea w-full textarea-sm"
        {...form.register(`lines.${row}.lotCode`)}
      />
    );
  return null;
}

function CostCell({ form, row, lines }: CellProps) {
  const id = useWatch({ control: form.control, name: `lines.${row}.purchaseLineId` });
  const error = form.formState.errors.lines?.[row]?.unitCost?.message;
  return (
    <>
      <label className="input input-sm w-full">
        <input
          aria-label={`Costo, fila ${row + 1}`}
          aria-invalid={!!error}
          inputMode="decimal"
          {...form.register(`lines.${row}.unitCost`)}
        />
        <span className="text-xs opacity-70">por {lines.find((l) => l.id === id)?.unitName}</span>
      </label>
      {error && <p className="px-2 pb-1 text-xs text-error">{error}</p>}
    </>
  );
}

export function ReceiptForm(props: ReceiptFormProps) {
  const { purchaseId, lines, showCosts } = props;
  const tracked = lines.some((l) => l.tracking !== "NONE");
  type Row = { row: number; form: UseFormReturn<ReceiptValues> };
  const cell = (Cell: typeof LotCell) =>
    function render(row: Row["row"], form: Row["form"]) {
      return <Cell form={form} row={row} lines={lines} />;
    };
  return (
    <Form
      schema={receiptSchema}
      submitLabel="Recibir"
      // Lo normal es que llegue todo: se puede guardar sin cambiar nada.
      submitClean
      defaultValues={{
        receivedById: props.me,
        warehouseId: props.warehouseId,
        reference: "",
        lines: lines.map((l) => ({
          purchaseLineId: l.id,
          quantity: l.left,
          lotCode: "",
          expiresAt: "",
          unitCost: l.netCost,
        })),
      }}
      fields={[
        { name: "receivedById", label: "Recibió", type: "select", options: props.members },
        { name: "warehouseId", label: "Entra a", type: "select", options: props.warehouses },
        {
          name: "reference",
          label: "Factura",
          section: "Documento del proveedor",
          help: "Número de factura o remisión. Opcional.",
        },
        {
          name: "lines",
          label: "Lo que llegó",
          type: "lines",
          emptyRow: { purchaseLineId: "", quantity: "", lotCode: "", expiresAt: "", unitCost: "" },
          columns: [
            {
              name: "purchaseLineId",
              label: "Producto",
              width: "min-w-56",
              render: cell(ProductCell),
            },
            { name: "quantity", label: "Cantidad" },
            ...(tracked
              ? [
                  {
                    name: "lotCode",
                    label: "Lote o series",
                    width: "min-w-48",
                    render: cell(LotCell),
                  },
                  { name: "expiresAt", label: "Caducidad", type: "date" as const },
                ]
              : []),
            ...(showCosts
              ? [
                  {
                    name: "unitCost",
                    label: "Costo con descuento",
                    width: "min-w-40",
                    render: cell(CostCell),
                  },
                ]
              : []),
          ],
          help: tracked
            ? "Quita lo que no llegó. Si un producto trae varios lotes, agrega una línea por lote."
            : "Quita lo que no llegó o corrige la cantidad.",
        },
      ]}
      onSubmit={(values) => receivePurchase({ purchaseId, values })}
      successHref={`/compras/${purchaseId}`}
    />
  );
}

type ReturnFormProps = {
  purchaseId: string;
  warehouseId: string;
  warehouses: Option[];
  /** Lo recibido que aún se puede devolver. */
  lines: { id: string; label: string; left: string }[];
};

export function PurchaseReturnForm({
  purchaseId,
  warehouseId,
  warehouses,
  lines,
}: ReturnFormProps) {
  return (
    <Form
      schema={returnSchema}
      defaultValues={{
        warehouseId,
        reason: "",
        quantities: Object.fromEntries(lines.map((l) => [l.id, ""])),
      }}
      fields={[
        { name: "reason", label: "Motivo" },
        { name: "warehouseId", label: "Sale de", type: "select", options: warehouses },
        ...lines.map((l, i) => ({
          name: `quantities.${l.id}` as const,
          label: l.label,
          section: i ? undefined : "Cantidad que se devuelve",
          inputMode: "decimal" as const,
          help: `Hasta ${l.left}.`,
        })),
      ]}
      onSubmit={(values) => returnPurchase({ purchaseId, values })}
      successHref={`/compras/${purchaseId}`}
    />
  );
}
