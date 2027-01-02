"use client";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { FormWindow } from "@/ui/form-window";
import type { BillCard, KitchenProgress } from "../bills";

const STATES = {
  UNSENT: { label: "Por enviar", badge: "badge-warning" },
  COOKING: { label: "En preparación", badge: "badge-info" },
  READY: { label: "Listo", badge: "badge-success" },
};

/** Avance de la cocina con lo enviado: "2 de 4 listos · 50 %". */
export const KitchenBar = ({
  progress: { ready, total, percent },
}: {
  progress: KitchenProgress;
}) => (
  <span className="flex items-center gap-2 text-xs whitespace-nowrap tabular-nums">
    {ready} de {total} listos · {percent} %
    <progress
      aria-hidden="true"
      className={`progress h-1.5 min-w-10 flex-1 ${percent === 100 ? "progress-success" : "progress-info"}`}
      value={percent}
      max={100}
    />
  </span>
);

type Props = {
  bill: Omit<BillCard, "delivery">;
  className: string;
  label?: string;
  children: ReactNode;
};

/** Lo ya enviado se consulta en una ventana, sin entrar a capturar; lo demás abre la cuenta. */
export function BillPeek({ bill, className, label, children }: Props) {
  const [isOpen, setOpen] = useState(false);
  const href = `/cuentas/${bill.id}`;
  if (!bill.isSent)
    return (
      <Link href={href} className={className} aria-label={label}>
        {children}
      </Link>
    );
  return (
    <>
      <button
        type="button"
        className={`cursor-pointer text-left ${className}`}
        aria-label={label}
        onClick={() => setOpen(true)}
      >
        {children}
      </button>
      {isOpen && (
        <FormWindow title={bill.label} onClose={() => setOpen(false)}>
          {() => (
            <div className="flex flex-col gap-3">
              <p className="text-sm opacity-70">
                {[bill.order, bill.waiter].filter(Boolean).join(" · ")} · {bill.minutes} min
              </p>
              {bill.progress && <KitchenBar progress={bill.progress} />}
              <ul className="divide-y divide-base-300">
                {bill.items.map((i) => (
                  <li key={i.id} className="flex items-start gap-3 py-2">
                    <span className="flex-1">
                      <span className="tabular-nums">{i.quantity} × </span>
                      {i.name}
                      {i.detail.map((d, n) => (
                        <span key={n} className="block pl-4 text-sm opacity-70">
                          {d}
                        </span>
                      ))}
                    </span>
                    {i.state && (
                      <span className={`badge badge-soft badge-sm ${STATES[i.state].badge}`}>
                        {STATES[i.state].label}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
              <p className="flex justify-between font-semibold">
                Total <span className="tabular-nums">{bill.total}</span>
              </p>
              <Link href={href} data-autofocus className="btn btn-primary btn-sm">
                Abrir la cuenta
              </Link>
            </div>
          )}
        </FormWindow>
      )}
    </>
  );
}
