"use client";
import { EyeOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Facts, Rows } from "@/ui/document-view";
import { Form, type Option } from "@/ui/form";
import { OutsideSheet, SheetActions } from "@/ui/sheet";
import { viewMonitor } from "../actions";
import type { SalesReport } from "../monitor";
import { monitorSchema } from "../schemas";

/** Lo que dura a la vista si nadie lo oculta. */
const MINUTES = 5;

type Props = { today: string; shifts: Option[] };

/** Cada consulta pide la clave; lo consultado se oculta solo. */
export function SalesMonitor({ today, shifts }: Props) {
  const [asked, setAsked] = useState({ day: today, shiftId: "" });
  const [report, setReport] = useState<SalesReport>();
  const gate = useRef<HTMLDivElement>(null);
  const hide = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!report) {
      // Casi siempre es el día de hoy: se empieza por la clave.
      gate.current?.querySelector<HTMLElement>("input[type=password]")?.focus();
      return;
    }
    hide.current?.focus();
    const timer = setTimeout(() => setReport(undefined), MINUTES * 60_000);
    return () => clearTimeout(timer);
  }, [report]);

  if (!report)
    return (
      <OutsideSheet>
        <div ref={gate} className="w-full max-w-md p-4">
          <Form
            schema={monitorSchema}
            defaultValues={{ ...asked, key: "" }}
            fields={[
              { name: "day", label: "Día", type: "date", when: (f) => !f.watch("shiftId") },
              {
                name: "shiftId",
                label: "Turno",
                type: "search",
                options: shifts,
                help: "Vacío muestra todo el día.",
              },
              { name: "key", label: "Tu clave de supervisor", type: "pin" },
            ]}
            submitLabel="Ver ventas"
            onSubmit={async ({ day, shiftId, key }) => {
              const { report, error } = await viewMonitor({ day, shiftId, key });
              if (report) {
                setAsked({ day, shiftId });
                setReport(report);
              }
              return { error };
            }}
            onSaved={() => {}}
          />
        </div>
      </OutsideSheet>
    );

  const groups = [
    { title: "Por servicio", label: "Servicio", rows: report.services },
    { title: "Por repartidor", label: "Repartidor", rows: report.couriers },
    {
      title: "Pendiente por cobrar, ahora",
      label: "Servicio",
      rows: report.open ? report.open.services : [],
    },
  ].filter((g) => g.rows.length);
  return (
    <>
      <SheetActions>
        <button
          ref={hide}
          type="button"
          className="btn btn-primary btn-sm"
          onClick={() => setReport(undefined)}
        >
          <EyeOff size={15} aria-hidden="true" />
          Ocultar
        </button>
      </SheetActions>
      <Facts
        items={[
          [
            "Total vendido",
            <span key="total" className="text-2xl tabular-nums">
              {report.total}
            </span>,
          ],
          ["Ventas", String(report.count)],
          ["Pendiente por cobrar, aparte", report.open && report.open.total],
          ["Retiros de caja", report.withdrawals.total],
          ["Devuelto, ya descontado", report.returned],
          ["Propinas, aparte", report.tips],
          ["Consulta", `${report.title}, vista ${report.at}`],
        ]}
      />
      <div className="grid items-start gap-3 p-3 lg:grid-cols-3">
        {report.methods.length > 0 && (
          <section className="surface">
            <h2 className="px-4 pt-3 font-semibold">Por forma de pago</h2>
            <Rows
              rows={report.methods}
              columns={[
                { label: "Forma de pago", render: (r) => r.name },
                { label: "Importe", render: (r) => r.amount, numeric: true },
              ]}
            />
          </section>
        )}
        {groups.map((g) => (
          <section key={g.title} className="surface">
            <h2 className="px-4 pt-3 font-semibold">{g.title}</h2>
            <Rows
              rows={g.rows}
              columns={[
                { label: g.label, render: (r) => r.name },
                { label: "Pedidos", render: (r) => r.count, numeric: true },
                { label: "Importe", render: (r) => r.total, numeric: true },
              ]}
            />
          </section>
        ))}
        {report.withdrawals.rows.length > 0 && (
          <section className="surface lg:col-span-2">
            <h2 className="px-4 pt-3 font-semibold">Retiros de caja</h2>
            <Rows
              rows={report.withdrawals.rows}
              columns={[
                { label: "Hora", render: (r) => r.at },
                { label: "Caja", render: (r) => r.register },
                { label: "Motivo", render: (r) => r.reason },
                { label: "Registró", render: (r) => r.by },
                { label: "Importe", render: (r) => r.amount, numeric: true },
              ]}
            />
          </section>
        )}
        {!report.count && <p className="p-3 opacity-70">No hay ventas de caja.</p>}
      </div>
    </>
  );
}
