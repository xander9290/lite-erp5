import { ChevronLeft, ChevronRight, Inbox, Search } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { PAGE_SIZE, type ListParams } from "@/core/list";

type Filter = { name: string; label: string; options: { value: string; label: string }[] };

type Column<T> = { label: string; render: (row: T) => ReactNode; numeric?: boolean };

type Props<T> = {
  path: string;
  params: ListParams;
  /** Sus nombres deben coincidir con los que recibe `listParams`. */
  filters?: Filter[];
  rows: T[];
  total: number;
  columns: Column<T>[];
  /** Si se indica, la primera columna y la flecha enlazan al registro. */
  rowHref?: (row: T) => string;
};

/** Tabla común, dentro de una `Sheet` con `fill`: búsqueda y paginación viven en la URL. */
export function DataTable<T extends { id: string }>({
  path,
  params: { q, page, filters: active },
  filters = [],
  rows,
  total,
  columns,
  rowHref,
}: Props<T>) {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const href = (n: number) => `${path}?${new URLSearchParams({ ...active, q, page: String(n) })}`;
  const first = (page - 1) * PAGE_SIZE + 1;
  const filtered = !!q || filters.some((f) => active[f.name]);
  // Hasta cinco páginas alrededor de la actual.
  const start = Math.max(1, Math.min(page - 2, pages - 4));
  const nearby = Array.from({ length: Math.min(5, pages) }, (_, i) => start + i);
  const arrow = (n: number, label: string, icon: ReactNode) =>
    n >= 1 && n <= pages ? (
      <Link href={href(n)} aria-label={label} className="btn btn-square btn-ghost btn-sm">
        {icon}
      </Link>
    ) : (
      <span aria-hidden="true" className="btn btn-square btn-disabled btn-ghost btn-sm">
        {icon}
      </span>
    );
  return (
    <>
      <form action={path} className="flex flex-wrap gap-2 border-b border-base-300 px-4 py-2">
        {/* Conserva en la URL los parámetros que no tienen selector. */}
        {Object.entries(active)
          .filter(([name]) => !filters.some((f) => f.name === name))
          .map(([name, value]) => (
            <input key={name} type="hidden" name={name} value={value} />
          ))}
        <label className="input input-sm w-64">
          <Search size={15} className="opacity-50" aria-hidden="true" />
          <input
            key={q}
            type="search"
            name="q"
            defaultValue={q}
            placeholder="Buscar"
            aria-label="Buscar"
          />
        </label>
        {filters.map((f) => (
          <select
            key={`${f.name}-${active[f.name]}`}
            name={f.name}
            defaultValue={active[f.name]}
            aria-label={f.label}
            className="select w-auto select-sm"
          >
            {f.options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        ))}
        <button className="btn btn-secondary btn-sm">Buscar</button>
      </form>
      <div
        role="region"
        aria-label="Resultados"
        tabIndex={0}
        className="min-h-0 flex-1 overflow-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
      >
        <table className="table table-pin-rows table-sm">
          <thead>
            <tr>
              {columns.map((c) => (
                <th key={c.label} className={`px-4 py-3 ${c.numeric ? "text-right" : ""}`}>
                  {c.label}
                </th>
              ))}
              {rowHref && <th className="w-12" aria-label="Abrir" />}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                {columns.map((c, i) => (
                  <td
                    key={c.label}
                    className={`px-4 py-2 ${c.numeric ? "text-right tabular-nums" : ""}`}
                  >
                    {i === 0 && rowHref ? (
                      <Link href={rowHref(row)} className="hover:text-primary hover:underline">
                        {c.render(row)}
                      </Link>
                    ) : (
                      c.render(row)
                    )}
                  </td>
                ))}
                {rowHref && (
                  <td className="py-1">
                    {/* Repite el enlace de la primera columna, solo para el ratón. */}
                    <Link
                      href={rowHref(row)}
                      tabIndex={-1}
                      aria-hidden="true"
                      className="btn btn-circle btn-ghost btn-xs"
                    >
                      <ChevronRight size={17} />
                    </Link>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && (
          <div className="flex flex-col items-center gap-2 p-10 text-center">
            <span className="flex size-12 items-center justify-center rounded-box bg-base-200 opacity-60">
              {filtered ? (
                <Search size={24} aria-hidden="true" />
              ) : (
                <Inbox size={24} aria-hidden="true" />
              )}
            </span>
            <p className="font-semibold">{filtered ? "Sin coincidencias" : "Aún no hay registros"}</p>
            {filtered && (
              <Link href={path} className="btn btn-ghost btn-sm">
                Quitar filtros
              </Link>
            )}
          </div>
        )}
      </div>
      <footer className="flex flex-wrap items-center justify-between gap-3 rounded-b-box border-t border-base-300 bg-base-200 px-4 py-2 text-xs">
        <p role="status" className="tabular-nums">
          {rows.length ? `${first}–${first + rows.length - 1} de ${total}` : total}{" "}
          {total === 1 ? "registro" : "registros"}
        </p>
        <nav aria-label="Paginación" className="flex items-center gap-1">
          {arrow(Math.min(page - 1, pages), "Página anterior", <ChevronLeft size={17} />)}
          {nearby.map((n) => (
            <Link
              key={n}
              href={href(n)}
              aria-label={`Página ${n}`}
              aria-current={n === page ? "page" : undefined}
              className={`btn btn-sm ${n === page ? "btn-soft btn-primary" : "btn-ghost"}`}
            >
              {n}
            </Link>
          ))}
          {arrow(page + 1, "Página siguiente", <ChevronRight size={17} />)}
        </nav>
      </footer>
    </>
  );
}
