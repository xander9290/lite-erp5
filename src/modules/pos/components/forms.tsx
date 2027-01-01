"use client";
import { ConfirmActions } from "@/ui/confirm-actions";
import { Form, type Option } from "@/ui/form";
import {
  addCashMove,
  cancelCashMove,
  closeShift,
  explainDifference,
  openShift,
  saveRegister,
} from "../actions";
import {
  cashMoveSchema,
  closeSchema,
  openSchema,
  reasonSchema,
  registerSchema,
  type RegisterValues,
} from "../schemas";

type RegisterFormProps = { id?: string; register?: RegisterValues; warehouses: Option[] };

export function RegisterForm({ id, register, warehouses }: RegisterFormProps) {
  return (
    <Form
      schema={registerSchema}
      defaultValues={
        register ?? {
          name: "",
          warehouseId: warehouses.length === 1 ? warehouses[0].value : "",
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
