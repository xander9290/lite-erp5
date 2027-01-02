"use client";
import { Search, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { listHref, type ListParams } from "@/core/list";
import { DateRange } from "./date-range";
import { ExportButton } from "./export-button";

export type Filter = {
  name: string;
  label: string;
  options: { value: string; label: string }[];
};

type Props = {
  path: string;
  params: ListParams;
  filters: Filter[];
  dates?: boolean;
  total: number;
};

/** Búsqueda y filtros de una lista: se aplican al escribir, sin recargar la página. */
export function ListFilters({ path, params, filters, dates, total }: Props) {
  const { q, filters: active } = params;
  const router = useRouter();
  const [pending, start] = useTransition();
  const [text, setText] = useState(q);
  // Lo último que se pidió, para distinguirlo de un cambio hecho desde otro enlace.
  const [sent, setSent] = useState(q);
  const [seen, setSeen] = useState(q);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  // Al volver a la lista, con Atrás o desde otra pestaña, trae lo que se haya guardado.
  useEffect(() => {
    const refresh = () => document.visibilityState === "visible" && router.refresh();
    refresh();
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [router]);
  if (seen !== q) {
    setSeen(q);
    if (q !== sent) {
      setText(q);
      setSent(q);
    }
  }

  function apply(next: Partial<ListParams>) {
    clearTimeout(timer.current);
    const values = { ...params, q: text.trim(), ...next, page: 1 };
    setSent(values.q);
    start(() => router.replace(listHref(path, values), { scroll: false }));
  }

  // Filtros que llegaron en un enlace y no tienen selector, como las ventas de un cliente.
  const linked = Object.entries(active).some(
    ([name, value]) => value && !filters.some((f) => f.name === name),
  );
  return (
    <search className="flex flex-wrap items-center gap-2 border-b border-base-300 px-4 py-2">
      <label className="input input-sm w-64">
        <Search size={15} className="opacity-50" aria-hidden="true" />
        <input
          type="search"
          placeholder="Buscar"
          aria-label="Buscar"
          autoComplete="off"
          value={text}
          onChange={(e) => {
            const { value } = e.target;
            setText(value);
            clearTimeout(timer.current);
            timer.current = setTimeout(() => apply({ q: value.trim() }), 300);
          }}
          onKeyDown={(e) => e.key === "Enter" && apply({})}
        />
      </label>
      {filters.map((f) => (
        <select
          key={f.name}
          value={active[f.name]}
          aria-label={f.label}
          className="select w-auto select-sm"
          onChange={(e) => apply({ filters: { ...active, [f.name]: e.target.value } })}
        >
          {f.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      ))}
      {dates && <DateRange from={params.from} to={params.to} onChange={apply} />}
      {linked && (
        <Link href={path} className="btn btn-soft btn-primary btn-sm">
          Solo los relacionados
          <X size={14} aria-label="Quitar filtro" />
        </Link>
      )}
      {pending && (
        <span role="status" aria-label="Buscando" className="loading loading-xs loading-spinner" />
      )}
      <ExportButton path={path} params={params} total={total} />
    </search>
  );
}
