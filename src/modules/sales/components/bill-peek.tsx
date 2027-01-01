"use client";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { FormWindow } from "@/ui/form-window";
import type { BillCard } from "../bills";

const STATES = {
  UNSENT: { label: "Por enviar", badge: "badge-warning" },
  COOKING: { label: "En preparación", badge: "badge-info" },
  READY: { label: "Listo", badge: "badge-success" },
};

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
                {bill.waiter} · {bill.minutes} min
              </p>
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
