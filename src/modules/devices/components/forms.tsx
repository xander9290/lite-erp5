"use client";
import { KeyRound, Trash2, Zap } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { DEVICE_TYPES, PAPER, PRINT_USES } from "@/core/devices";
import { ConfirmActions } from "@/ui/confirm-actions";
import { Form, type Option } from "@/ui/form";
import { discardJob, renewKey, saveBridge, saveDevice, testDevice } from "../actions";
import { bridgeSchema, deviceSchema, type BridgeValues, type DeviceValues } from "../schemas";

const options = (from: Record<string, string>) =>
  Object.entries(from).map(([value, label]) => ({ value, label }));

const active = {
  name: "active" as const,
  label: "Activo",
  type: "checkbox" as const,
  help: "Desactívalo para archivarlo.",
};

export function BridgeForm({ id, bridge }: { id?: string; bridge?: BridgeValues }) {
  return (
    <Form
      schema={bridgeSchema}
      defaultValues={bridge ?? { name: "", active: true }}
      fields={[
        { name: "name", label: "Nombre", help: "Como Computadora de la caja 1." },
        ...(id ? [active] : []),
      ]}
      onSubmit={(values) => saveBridge({ id: id ?? null, values })}
      successHref={id ? undefined : (savedId) => `/puentes/${savedId}`}
    />
  );
}

const FAILED = { error: "No se pudo completar. Revisa tu conexión e inténtalo de nuevo." };

/** Crea la clave con la que entra el puente, y la muestra esta única vez. */
export function BridgeKey({ id, hasKey }: { id: string; hasKey: boolean }) {
  const router = useRouter();
  const [key, setKey] = useState("");
  return (
    <div className="flex flex-col items-start gap-3">
      <ConfirmActions
        actions={[
          {
            label: hasKey ? "Cambiar la clave" : "Crear la clave",
            accept: "Sí, cambiarla",
            icon: <KeyRound size={15} aria-hidden="true" />,
            run: async (confirmed) => {
              if (hasKey && !confirmed)
                return { confirm: "El puente que usa la clave actual dejará de funcionar." };
              const { error, value } = await renewKey(id);
              if (value) setKey(value);
              router.refresh();
              return { error };
            },
          },
        ]}
      />
      {key && (
        <div role="status" className="alert alert-warning">
          <div>
            <p>Cópiala ahora: no se vuelve a mostrar.</p>
            <code className="font-mono text-base break-all select-all">{key}</code>
          </div>
        </div>
      )}
    </div>
  );
}

type DeviceFormProps = { id?: string; device?: DeviceValues; bridges: Option[] };

export function DeviceForm({ id, device, bridges }: DeviceFormProps) {
  const isPrinter = (form: { watch: (name: "type") => string }) => form.watch("type") === "PRINTER";
  return (
    <Form
      schema={deviceSchema}
      defaultValues={
        device ?? {
          ...{ name: "", type: "PRINTER" as const, address: "", columns: "48" as const },
          bridgeId: bridges.length === 1 ? bridges[0].value : "",
          ...{ kitchen: false, bar: false, bill: false },
          ...{ command: "P", baud: "9600" as const, active: true },
        }
      }
      fields={[
        { name: "name", label: "Nombre", help: "Como Impresora de cocina." },
        {
          name: "type",
          label: "Tipo",
          type: "select",
          options: options(DEVICE_TYPES),
          disabled: !!id,
        },
        {
          name: "bridgeId",
          label: "Puente",
          type: "search",
          options: bridges,
          help: "El que está en la misma red o computadora.",
        },
        {
          name: "address",
          label: "Dirección",
          help: (form) =>
            isPrinter(form)
              ? "En la red del local, como 192.168.1.50. Sale en la hoja de autoprueba de la impresora."
              : "Su puerto, como COM3 o /dev/cu.usbserial-10, o su dirección en la red.",
        },
        {
          name: "columns",
          label: "Papel",
          type: "select",
          options: options(PAPER),
          when: isPrinter,
        },
        {
          name: "command",
          label: "Orden para pesar",
          help: "Lo que pide el manual de la báscula. Muchas usan P. Vacío si manda el peso sola.",
          when: (form) => !isPrinter(form),
        },
        {
          name: "baud",
          label: "Velocidad",
          type: "select",
          options: ["2400", "4800", "9600", "19200", "115200"].map((b) => ({ value: b, label: b })),
          help: "Solo cuenta en un puerto serie.",
          when: (form) => !isPrinter(form),
        },
        ...(id ? [active] : []),
        {
          name: "kitchen",
          section: "Imprime sola",
          label: PRINT_USES.KITCHEN,
          type: "checkbox",
          when: isPrinter,
        },
        { name: "bar", label: PRINT_USES.BAR, type: "checkbox", when: isPrinter },
        {
          name: "bill",
          label: PRINT_USES.BILL,
          type: "checkbox",
          help: "Los tickets salen en la impresora de cada caja, que se elige en Cajas.",
          when: isPrinter,
        },
      ]}
      onSubmit={(values) => saveDevice({ id: id ?? null, values })}
      successHref={id ? undefined : (savedId) => `/equipos/${savedId}`}
    />
  );
}

/** Imprime una hoja de prueba o lee el peso. */
export function TestDevice({ id }: { id: string }) {
  const [result, setResult] = useState<{ error?: string; value?: string }>({});
  const [pending, start] = useTransition();
  return (
    <div className="flex items-center gap-2">
      {(result.error || result.value) && (
        <p role="status" className={`text-sm ${result.error ? "text-error" : "text-success"}`}>
          {result.error ?? result.value}
        </p>
      )}
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        disabled={pending}
        onClick={() => start(async () => setResult(await testDevice(id).catch(() => FAILED)))}
      >
        {pending ? (
          <span className="loading loading-xs loading-spinner" />
        ) : (
          <Zap size={15} aria-hidden="true" />
        )}
        Probar
      </button>
    </div>
  );
}

export function DiscardJob({ id }: { id: string }) {
  return (
    <ConfirmActions
      size="btn-xs"
      actions={[
        {
          label: "Descartar",
          accept: "Sí, descartar",
          danger: true,
          icon: <Trash2 size={13} aria-hidden="true" />,
          run: async (confirmed) => (confirmed ? discardJob(id) : { confirm: "No se imprimirá." }),
        },
      ]}
    />
  );
}
