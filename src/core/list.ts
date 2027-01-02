import { isIsoDate } from "./dates";

export const PAGE_SIZE = 25;
/** Lo más que se exporta de una vez. */
export const EXPORT_LIMIT = 5000;

export type ListParams = {
  /** Lo que se está escribiendo en el buscador. */
  q: string;
  /** Búsquedas fijadas con Enter: la lista junta lo que encuentra cada una. */
  tags?: string[];
  page: number;
  filters: Record<string, string>;
  /** Columna por la que se ordena; con "-" delante, de mayor a menor. */
  sort?: string;
  /** Rango de fechas, como "2026-12-31". */
  from?: string;
  to?: string;
  /** Todo lo filtrado en vez de una página, para exportarlo. */
  all?: boolean;
};

/** Lee búsqueda, página, orden, fechas y los filtros indicados de la URL. */
export async function listParams(
  searchParams: Promise<Record<string, string | string[] | undefined>>,
  filterNames: string[] = [],
): Promise<ListParams> {
  const params = await searchParams;
  const text = (name: string) => {
    const value = params[name];
    return typeof value === "string" ? value.trim() : "";
  };
  const date = (name: string) => (isIsoDate(text(name)) ? text(name) : "");
  return {
    q: text("q"),
    tags: [params.fija ?? []].flat().flatMap((tag) => tag.trim() || []),
    page: Math.min(Math.max(1, Math.trunc(Number(text("page"))) || 1), 100_000),
    filters: Object.fromEntries(filterNames.map((name) => [name, text(name)])),
    sort: text("orden"),
    from: date("desde"),
    to: date("hasta"),
    all: text("exportar") === "1",
  };
}

/** Lo contrario de `listParams`: la dirección de la lista, solo con lo que tiene valor. */
export function listHref(
  path: string,
  { q, tags = [], page, filters, sort, from, to, all: full }: ListParams,
) {
  const all = {
    ...filters,
    q,
    desde: from,
    hasta: to,
    orden: sort,
    page: page > 1 ? String(page) : "",
    exportar: full ? "1" : "",
  };
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(all)) if (value) query.set(name, value);
  for (const tag of tags) query.append("fija", tag);
  return query.size ? `${path}?${query}` : path;
}

export const pageArgs = ({ page, all }: ListParams) =>
  all ? { skip: 0, take: EXPORT_LIMIT } : { skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE };

/** Condición de Prisma para buscar sin distinguir mayúsculas. */
export const contains = (q: string) => ({ contains: q, mode: "insensitive" as const });

/** Lo mismo que `contains`, para `ILIKE` en SQL. */
export const likePattern = (q: string) => `%${q.replace(/[\\%_]/g, "\\$&")}%`;

/** Lo que se busca: lo que se escribe o, sin nada escrito, cada búsqueda fijada. */
export const searches = ({ q, tags = [] }: ListParams) => (q ? [q] : tags);

/** Condición de Prisma para lo que coincida con cualquiera de las búsquedas. */
export function matching<T>(params: ListParams, conditions: (q: string) => T[]): { OR?: T[] } {
  const all = searches(params);
  return all.length ? { OR: all.flatMap(conditions) } : {};
}

/** El orden que se eligió, si está entre `options`, seguido del orden normal de la lista. */
export function sortBy<T>(
  { sort = "" }: ListParams,
  options: Record<string, (dir: "asc" | "desc") => T>,
  normal: T[],
): T[] {
  const name = sort.replace(/^-/, "");
  if (!Object.hasOwn(options, name)) return normal;
  return [options[name](sort.startsWith("-") ? "desc" : "asc"), ...normal];
}

/** Condición de Prisma con el rango elegido, para columnas `@db.Date`. */
export const inDates = ({ from, to }: ListParams) =>
  from || to
    ? { ...(from && { gte: new Date(from) }), ...(to && { lte: new Date(to) }) }
    : undefined;

/** Igual que `inDates`, para columnas con hora: días completos en México. */
export const inDays = ({ from, to }: ListParams) =>
  from || to
    ? {
        ...(from && { gte: new Date(`${from}T00:00:00-06:00`) }),
        ...(to && { lte: new Date(`${to}T23:59:59.999-06:00`) }),
      }
    : undefined;
