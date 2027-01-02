import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Inbox, Search } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { listHref, PAGE_SIZE, type ListParams } from "@/core/list";
import { ListFilters, type Filter } from "./list-filters";

type Column<T> = {
  label: string;
  render: (row: T) => ReactNode;
  numeric?: boolean;
  /** Texto que se lee completo, en varias líneas; lo demás va en una y se recorta. */
  wrap?: boolean;
  /** Nombre con el que la consulta sabe ordenar por esta columna. */
  sort?: string;
};

type Props<T> = {
  path: string;
  params: ListParams;
  /** Sus nombres deben coincidir con los que recibe `listParams`. */
  filters?: Filter[];
  /** Agrega el filtro de fechas; la consulta lo aplica con `inDates` o `inDays`. */
  dates?: boolean;
  rows: T[];
  total: number;
  columns: Column<T>[];
  /** La primera columna y la flecha enlazan al registro; en `false`, esa fila no. */
  rowHref?: (row: T) => string | false;
};

/** Tabla común, dentro de una `Sheet` con `fill`: búsqueda y paginación viven en la URL. */
export function DataTable<T extends { id: string }>({
  path,
  params,
  filters = [],
  dates,
  rows,
  total,
  columns,
  rowHref,
}: Props<T>) {
  const { q, tags, page, filters: active, sort, from, to } = params;
  // Solo los datos: `ExportButton` los lee de aquí.
  if (params.all)
    return (
      <table data-export={total}>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.label} data-numeric={c.numeric}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              {columns.map((c) => (
                <td key={c.label}>{c.render(row)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    );
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const href = (n: number) => listHref(path, { ...params, page: n });
  const first = (page - 1) * PAGE_SIZE + 1;
  const filtered = !!(q || tags?.length || from || to) || filters.some((f) => active[f.name]);
  // Hasta cinco páginas alrededor de la actual.
  const start = Math.max(1, Math.min(page - 2, pages - 4));
  const nearby = Array.from({ length: Math.min(5, pages) }, (_, i) => start + i);
  /** Primer clic, el orden natural de la columna; segundo, el contrario; tercero, el de siempre. */
  const header = ({ label, numeric, sort: name }: Column<T>) => {
    if (!name) return label;
    const [first, second] = numeric ? [`-${name}`, name] : [name, `-${name}`];
    const next = sort === first ? second : sort === second ? "" : first;
    const Icon = sort === `-${name}` ? ArrowDown : ArrowUp;
    return (
      <Link
        href={listHref(path, { ...params, sort: next, page: 1 })}
        replace
        scroll={false}
        title={`Ordenar por ${label.toLowerCase()}`}
        className="group inline-flex items-center gap-1 hover:text-primary"
      >
        {label}
        <Icon
          size={13}
          aria-hidden="true"
          className={
            sort === first || sort === second ? "text-primary" : "opacity-0 group-hover:opacity-50"
          }
        />
      </Link>
    );
  };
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
      <ListFilters path={path} params={params} filters={filters} dates={dates} total={total} />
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
                <th
                  key={c.label}
                  aria-sort={
                    c.sort && sort === c.sort
                      ? "ascending"
                      : c.sort && sort === `-${c.sort}`
                        ? "descending"
                        : undefined
                  }
                  className={`px-4 py-3 whitespace-nowrap ${c.numeric ? "text-right" : ""}`}
                >
                  {header(c)}
                </th>
              ))}
              {rowHref && <th className="w-12" aria-label="Abrir" />}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const link = rowHref?.(row);
              return (
                <tr key={row.id}>
                  {columns.map((c, i) => {
                    const content = c.render(row);
                    const text = typeof content === "string" && !c.numeric && !c.wrap;
                    return (
                      <td
                        key={c.label}
                        // Lo recortado se lee al pasar el ratón, y completo en el registro.
                        title={text ? content : undefined}
                        className={`px-4 py-2 ${c.wrap ? "" : "whitespace-nowrap"} ${text ? "max-w-60 truncate" : ""} ${c.numeric ? "text-right tabular-nums" : ""}`}
                      >
                        {i === 0 && link ? (
                          <Link href={link} className="hover:text-primary hover:underline">
                            {content}
                          </Link>
                        ) : (
                          content
                        )}
                      </td>
                    );
                  })}
                  {rowHref && (
                    <td className="py-1">
                      {/* Repite el enlace de la primera columna, solo para el ratón. */}
                      {link && (
                        <Link
                          href={link}
                          tabIndex={-1}
                          aria-hidden="true"
                          className="btn btn-circle btn-ghost btn-xs"
                        >
                          <ChevronRight size={17} />
                        </Link>
                      )}
                    </td>
                  )}
                </tr>
              );
            })}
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
            <p className="font-semibold">
              {filtered ? "Sin coincidencias" : "Aún no hay registros"}
            </p>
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
