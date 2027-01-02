"use client";
import { Check, Undo2 } from "lucide-react";
import { useEffect, useRef, useState, useTransition } from "react";
import type { ActionResult } from "@/core/action";
import { setItemReady, setOrderDone } from "../actions";
import type { KitchenOrder } from "../kitchen";

/** Minutos desde los que una comanda se ve atrasada. */
const SLOW = 10;
const LATE = 20;

type Props = { pending: KitchenOrder[]; done: KitchenOrder[] };

/** Comandas de un área: se toca cada platillo al terminarlo, o la comanda completa. */
export function KitchenBoard({ pending, done }: Props) {
  const [busy, start] = useTransition();
  const [error, setError] = useState<string>();
  const board = useRef<HTMLDivElement>(null);
  const pressed = useRef(false);
  // Al salir la comanda que se tocó, el foco sigue en la siguiente.
  useEffect(() => {
    if (busy || !pressed.current) return;
    pressed.current = false;
    if (document.activeElement === document.body)
      board.current?.querySelector<HTMLElement>("button")?.focus();
  }, [busy]);
  const run = (action: () => Promise<ActionResult>) => {
    pressed.current = true;
    start(async () => {
      const result = await action().catch(() => ({
        error: "No se pudo guardar. Revisa tu conexión e inténtalo de nuevo.",
      }));
      setError(result.error);
    });
  };
  return (
    <div ref={board} className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto p-4">
      {error && (
        <p role="alert" className="alert alert-error">
          {error}
        </p>
      )}
      {!pending.length && <p className="p-8 text-center text-lg opacity-70">Nada pendiente.</p>}
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(17rem,1fr))] items-start gap-4">
        {pending.map((o) => {
          const allCancelled = o.items.every((i) => i.cancelled);
          return (
            <li
              key={o.id}
              className={`flex flex-col gap-2 rounded-box border-2 bg-base-100 p-3 ${
                o.minutes >= LATE
                  ? "border-error"
                  : o.minutes >= SLOW
                    ? "border-warning"
                    : "border-base-300"
              }`}
            >
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="text-lg font-semibold">
                  {[o.order, o.label].filter(Boolean).join(" · ")}
                </h2>
                <span className="font-semibold whitespace-nowrap tabular-nums">
                  {o.minutes} min
                </span>
              </div>
              <p className="text-sm opacity-70">{o.waiter}</p>
              <ul className="flex flex-col gap-1">
                {o.items.map((i) => (
                  <li key={i.id}>
                    {i.cancelled ? (
                      <p className="px-3 py-2 text-error">
                        <s>
                          {i.quantity} × {i.name}
                        </s>{" "}
                        Cancelado
                      </p>
                    ) : (
                      <button
                        type="button"
                        aria-pressed={i.ready}
                        className={`btn h-auto min-h-12 w-full justify-start py-2 text-left whitespace-normal ${i.ready ? "btn-soft btn-success" : "btn-ghost"}`}
                        onClick={() => run(() => setItemReady({ id: i.id, ready: !i.ready }))}
                      >
                        <span className="flex-1 text-base">
                          <span className="tabular-nums">{i.quantity} × </span>
                          {i.name}
                          {i.detail.map((d, n) => (
                            <span key={n} className="block pl-4 text-sm font-normal">
                              {d}
                            </span>
                          ))}
                        </span>
                        {i.ready && <Check size={18} aria-label="Listo" />}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => run(() => setOrderDone({ id: o.id, done: true }))}
              >
                {allCancelled ? "Enterado" : "Todo listo"}
              </button>
            </li>
          );
        })}
      </ul>
      {done.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="font-semibold">Últimas terminadas</h2>
          <ul className="flex flex-wrap gap-2">
            {done.map((o) => (
              <li key={o.id}>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  title={o.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")}
                  aria-label={`Regresar la comanda de ${o.label}`}
                  onClick={() => run(() => setOrderDone({ id: o.id, done: false }))}
                >
                  <Undo2 size={14} aria-hidden="true" />
                  {[o.order, o.label].filter(Boolean).join(" · ")}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
