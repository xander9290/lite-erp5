"use client";
import { Search, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useId, useRef, useState, useTransition } from "react";
import { listHref, type ListParams } from "@/core/list";
import { DateRange } from "./date-range";
import { ExportButton } from "./export-button";
import { rememberList } from "./list-memory";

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
  const { q, tags: kept = [], filters: active } = params;
  const current = JSON.stringify([q, kept]);
  const router = useRouter();
  const [pending, start] = useTransition();
  const [text, setText] = useState(q);
  const [tags, setTags] = useState(kept);
  // Lo último que se pidió, para distinguirlo de un cambio hecho desde otro enlace.
  const [sent, setSent] = useState(current);
  const [seen, setSeen] = useState(current);
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  /** Se pulsó Enter antes de que llegara el resultado de lo escrito. */
  const waiting = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => rememberList(path, listHref(path, params)), [path, params]);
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
  if (seen !== current) {
    setSeen(current);
    if (current !== sent) {
      setText(q);
      setTags(kept);
      setSent(current);
    }
  }

  function apply(next: Partial<ListParams>) {
    clearTimeout(timer.current);
    const values = { ...params, q: text.trim(), tags, ...next, page: 1 };
    setSent(JSON.stringify([values.q, values.tags]));
    start(() => router.replace(listHref(path, values), { scroll: false }));
  }

  function keep(next: string[]) {
    setTags(next);
    setText("");
    apply({ q: "", tags: next });
  }

  /** Fija lo escrito, si encontró algo, y deja el campo libre para la siguiente búsqueda. */
  function enter() {
    const value = text.trim();
    waiting.current = !!value && value !== q;
    if (waiting.current) apply({});
    else if (value && total) keep([...new Set([...tags, value])]);
  }
  const arrived = useEffectEvent(() => {
    if (waiting.current && text.trim() === q) enter();
  });
  useEffect(() => arrived(), [q]);

  // Filtros que llegaron en un enlace y no tienen selector, como las ventas de un cliente.
  const linked = Object.entries(active).some(
    ([name, value]) => value && !filters.some((f) => f.name === name),
  );
  return (
    <search className="flex flex-wrap items-center gap-2 border-b border-base-300 px-4 py-2">
      <label
        htmlFor={id}
        className="input h-auto min-h-8 w-auto max-w-full min-w-[min(28rem,100%)] flex-wrap gap-1.5 py-1 input-sm"
      >
        <Search size={15} className="opacity-50" aria-hidden="true" />
        {tags.map((tag) => (
          <span
            key={tag}
            // Mientras se escribe, la lista muestra solo lo que se está buscando.
            className={`badge max-w-48 gap-1 badge-soft badge-sm badge-primary ${text.trim() ? "opacity-50" : ""}`}
          >
            <span className="truncate">{tag}</span>
            <button
              type="button"
              className="cursor-pointer"
              aria-label={`Quitar ${tag}`}
              onClick={() => {
                keep(tags.filter((t) => t !== tag));
                input.current?.focus();
              }}
            >
              <X size={12} aria-hidden="true" />
            </button>
          </span>
        ))}
        <input
          ref={input}
          id={id}
          type="search"
          className="w-32 flex-1"
          placeholder={tags.length ? "Buscar otro" : "Buscar"}
          title="Enter fija la búsqueda para sumarle otra"
          aria-label="Buscar"
          autoComplete="off"
          value={text}
          onChange={(e) => {
            const { value } = e.target;
            setText(value);
            waiting.current = false;
            clearTimeout(timer.current);
            timer.current = setTimeout(() => apply({ q: value.trim() }), 300);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") enter();
            if (e.key === "Backspace" && !text && tags.length) keep(tags.slice(0, -1));
          }}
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
