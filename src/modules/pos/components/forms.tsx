"use client";
import { REGISTER_MODES } from "@/core/menu";
import { ConfirmActions } from "@/ui/confirm-actions";
import { Form, type Option } from "@/ui/form";
import {
  addCashMove,
  cancelCashMove,
  cancelTip,
  closeShift,
  explainDifference,
  openDrawer,
  openShift,
  payTips,
  saveRegister,
  saveTable,
} from "../actions";
import {
  cashMoveSchema,
  closeSchema,
  drawerSchema,
  openSchema,
  reasonSchema,
  registerSchema,
  tableSchema,
  type RegisterValues,
  type TableValues,
} from "../schemas";

type RegisterFormProps = {
  id?: string;
  register?: RegisterValues;
  warehouses: Option[];
  printers: Option[];
  scales: Option[];
};

export function RegisterForm({ id, register, warehouses, printers, scales }: RegisterFormProps) {
  return (
    <Form
      schema={registerSchema}
      defaultValues={
        register ?? {
          name: "",
          warehouseId: warehouses.length === 1 ? warehouses[0].value : "",
          mode: "STORE" as const,
          ...{ printerId: "", hasDrawer: false, scaleId: "" },
          active: true,
        }
      }
      fields={[
        { name: "name", label: "Nombre", help: "Como Caja 1." },
        {
          name: "warehouseId",
          label: "Almacén",
          type: "search",
          options: warehouses,
          help: "De donde sale lo que vende.",
        },
        {
          name: "mode",
          label: "Modo",
          type: "select",
          options: Object.entries(REGISTER_MODES).map(([value, label]) => ({ value, label })),
          help: "Restaurante vende con botones y modificadores. No cambia con un turno abierto.",
        },
        {
          name: "printerId",
          section: "Equipos",
          label: "Impresora de tickets",
          type: "search",
          options: printers,
          help: "Imprime sola al cobrar. Vacía, se imprime desde el navegador.",
        },
        {
          name: "hasDrawer",
          label: "Cajón de dinero",
          type: "checkbox",
          help: "Está conectado a la impresora y se abre al recibir o entregar efectivo.",
          when: (form) => !!form.watch("printerId"),
        },
        {
          name: "scaleId",
          label: "Báscula",
          type: "search",
          options: scales,
          help: "Pesa lo que se vende por kilo.",
        },
        ...(id
          ? [
              {
                name: "active" as const,
                label: "Activa",
                type: "checkbox" as const,
                help: "Desactívala para archivarla.",
              },
            ]
          : []),
      ]}
      onSubmit={(values) => saveRegister({ id: id ?? null, values })}
      successHref={id ? undefined : (savedId) => `/cajas/${savedId}`}
    />
  );
}

export function TableForm({ id, table }: { id?: string; table?: TableValues }) {
  return (
    <Form
      schema={tableSchema}
      defaultValues={table ?? { name: "", zone: "", position: "", active: true }}
      fields={[
        { name: "name", label: "Nombre", help: "Como Mesa 1 o Barra 3." },
        { name: "zone", label: "Zona", help: "Opcional, como Terraza. Agrupa las mesas." },
        {
          name: "position",
          label: "Orden",
          type: "integer",
          help: "Los números menores van primero. Sin él van por nombre.",
        },
        ...(id
          ? [
              {
                name: "active" as const,
                label: "Activa",
                type: "checkbox" as const,
                help: "Desactívala para archivarla.",
              },
            ]
          : []),
      ]}
      onSubmit={(values) => saveTable({ id: id ?? null, values })}
      successHref={id ? undefined : () => "/mesas"}
    />
  );
}

export function OpenShiftForm({ registers }: { registers: Option[] }) {
  return (
    <Form
      schema={openSchema}
      defaultValues={{
        registerId: registers.length === 1 ? registers[0].value : "",
        openingCash: "",
      }}
      fields={[
        { name: "registerId", label: "Caja", type: "search", options: registers },
        {
          name: "openingCash",
          label: "Fondo inicial",
          type: "money",
          help: "Cuenta el efectivo que hay en el cajón. Si no hay, escribe 0.",
        },
      ]}
      submitLabel="Abrir turno"
      onSubmit={openShift}
      successHref="/caja"
    />
  );
}

/** `canWithdraw`: quien supervisa también retira. */
export function CashMoveForm({ shiftId, canWithdraw }: { shiftId: string; canWithdraw: boolean }) {
  return (
    <Form
      schema={cashMoveSchema}
      defaultValues={{
        type: canWithdraw ? ("OUT" as const) : ("IN" as const),
        amount: "",
        reason: "",
      }}
      fields={[
        {
          name: "type",
          label: "Tipo",
          type: "select",
          options: [
            ...(canWithdraw ? [{ value: "OUT", label: "Retiro" }] : []),
            { value: "IN", label: "Entrada" },
          ],
          help: canWithdraw ? undefined : "Un retiro lo registra quien supervisa.",
        },
        { name: "amount", label: "Importe", type: "money" },
        { name: "reason", label: "Motivo" },
      ]}
      submitLabel="Registrar"
      onSubmit={(values) => addCashMove({ shiftId, values })}
      successHref={`/turnos/${shiftId}`}
    />
  );
}

export function DrawerForm({ shiftId }: { shiftId: string }) {
  return (
    <Form
      schema={drawerSchema}
      defaultValues={{ reason: "" }}
      fields={[{ name: "reason", label: "Motivo", help: "Queda en el historial del turno." }]}
      submitLabel="Abrir"
      onSubmit={(values) => openDrawer({ id: shiftId, values })}
      successHref={`/turnos/${shiftId}`}
    />
  );
}

export function CloseShiftForm({ id }: { id: string }) {
  return (
    <Form
      schema={closeSchema}
      defaultValues={{ countedCash: "" }}
      fields={[
        {
          name: "countedCash",
          label: "Efectivo contado",
          type: "money",
          help: "Todo el efectivo del cajón, con el fondo inicial.",
        },
      ]}
      submitLabel="Cerrar turno"
      acceptLabel="Sí, cerrar turno"
      onSubmit={(values, confirmed) => closeShift({ id, values, confirmed })}
      successHref={`/turnos/${id}`}
    />
  );
}

export function DifferenceForm({ id }: { id: string }) {
  return (
    <Form
      schema={reasonSchema}
      defaultValues={{ differenceReason: "" }}
      fields={[{ name: "differenceReason", label: "Motivo de la diferencia" }]}
      submitLabel="Guardar motivo"
      onSubmit={(values) => explainDifference({ id, values })}
      successHref={`/turnos/${id}`}
    />
  );
}

export const AnnulCashMove = ({ id }: { id: string }) => (
  <ConfirmActions
    size="btn-xs"
    actions={[
      {
        label: "Anular",
        accept: "Sí, anular",
        danger: true,
        run: (confirmed) => cancelCashMove({ id, confirmed }),
      },
    ]}
  />
);

export const AnnulTip = ({ id }: { id: string }) => (
  <ConfirmActions
    size="btn-xs"
    actions={[
      {
        label: "Anular",
        accept: "Sí, anular",
        danger: true,
        run: (confirmed) => cancelTip({ id, confirmed }),
      },
    ]}
  />
);

export const PayTips = (ids: { shiftId: string; waiterId: string }) => (
  <ConfirmActions
    size="btn-xs"
    actions={[
      {
        label: "Entregar",
        accept: "Sí, entregar",
        run: (confirmed) => payTips({ ...ids, confirmed }),
      },
    ]}
  />
);
