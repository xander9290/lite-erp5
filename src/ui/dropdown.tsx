"use client";
import { ChevronDown } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";

type Props = {
  label: ReactNode;
  accessibleLabel?: string;
  active?: boolean;
  /** Alinea el menú a la derecha del botón. */
  end?: boolean;
  /** Estilo del botón; por defecto "btn-ghost". */
  variant?: string;
  children: ReactNode;
};

/** Menú desplegable: se cierra al elegir, al salir o con Escape. */
export function Dropdown({
  label,
  accessibleLabel,
  active,
  end,
  variant = "btn-ghost",
  children,
}: Props) {
  const root = useRef<HTMLDetailsElement>(null);
  const close = () => root.current?.removeAttribute("open");
  useEffect(() => {
    const outside = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) close();
    };
    // Al cerrar una ventana abierta desde el menú, el foco vuelve a su botón.
    const details = root.current;
    const closed = () => {
      close();
      details?.querySelector("summary")?.focus();
    };
    document.addEventListener("pointerdown", outside);
    details?.addEventListener("close", closed, true);
    return () => {
      document.removeEventListener("pointerdown", outside);
      details?.removeEventListener("close", closed, true);
    };
  }, []);
  return (
    <details
      ref={root}
      className={`dropdown ${end ? "dropdown-end" : ""}`}
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) close();
      }}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        close();
        root.current?.querySelector("summary")?.focus();
      }}
    >
      <summary
        aria-label={accessibleLabel}
        className={`btn btn-sm gap-1.5 ${variant} ${active ? "active" : ""}`}
      >
        {label}
        <ChevronDown size={14} aria-hidden="true" />
      </summary>
      <div
        className="dropdown-content surface z-50 mt-2 max-h-[65dvh] w-60 overflow-y-auto p-2"
        onClick={(e) => {
          if ((e.target as Element).closest("a")) close();
        }}
      >
        {children}
      </div>
    </details>
  );
}
