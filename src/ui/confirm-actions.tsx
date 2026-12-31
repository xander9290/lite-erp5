"use client";
import type { ReactNode } from "react";
import { useEffect, useRef, useState, useTransition } from "react";
import type { ActionResult } from "@/core/action";

type ConfirmAction = {
  label: string;
  /** Texto del botón cuando pide aceptar el aviso. */
  accept: string;
  icon?: ReactNode;
  danger?: boolean;
  run: (confirmed: boolean) => Promise<ActionResult>;
};

type Props = {
  actions: ConfirmAction[];
  disabled?: boolean;
  /** Explica por qué están deshabilitados. */
  title?: string;
  size?: "btn-sm" | "btn-xs";
};

/** Botones que ejecutan una acción; si devuelve un aviso, hay que aceptarlo con un segundo clic. */
export function ConfirmActions({ actions, disabled, title, size = "btn-sm" }: Props) {
  const [result, setResult] = useState<ActionResult & { of?: string }>({});
  const [pending, start] = useTransition();
  const pressed = useRef<HTMLButtonElement>(null);
  // El botón pierde el foco mientras está deshabilitado; se le regresa para poder aceptar.
  useEffect(() => {
    if (!pending && document.activeElement === document.body) pressed.current?.focus();
  }, [pending]);
  const run = (action: ConfirmAction) =>
    start(async () => {
      const confirmed = result.of === action.label && !!result.confirm;
      const next = await action.run(confirmed).catch(() => ({
        error: "No se pudo completar. Recarga la página antes de intentarlo de nuevo.",
      }));
      setResult({ ...next, of: action.label });
    });
  return (
    <>
      {actions.map((action) => {
        const asking = result.of === action.label && !!result.confirm;
        const style = action.danger ? (asking ? "btn-error" : "btn-ghost") : "btn-secondary";
        return (
          <button
            key={action.label}
            type="button"
            className={`btn ${size} ${style}`}
            disabled={pending || disabled}
            title={title}
            onClick={(e) => {
              pressed.current = e.currentTarget;
              run(action);
            }}
            // Dejar Enter presionado no debe aceptar el aviso.
            onKeyDown={(e) => e.repeat && e.preventDefault()}
          >
            {action.icon}
            {asking ? action.accept : action.label}
          </button>
        );
      })}
      {(result.error || result.confirm) && (
        <p
          role="alert"
          className={`mt-2 alert w-full basis-full text-left ${result.error ? "alert-error" : "alert-warning"}`}
        >
          {result.error ?? result.confirm}
        </p>
      )}
    </>
  );
}
