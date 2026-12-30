export const PAGE_SIZE = 25;

export type ListParams = { q: string; page: number; filters: Record<string, string> };

/** Lee búsqueda, página y los filtros indicados de la URL. */
export async function listParams(
  searchParams: Promise<Record<string, string | string[] | undefined>>,
  filterNames: string[] = [],
): Promise<ListParams> {
  const params = await searchParams;
  const text = (name: string) => {
    const value = params[name];
    return typeof value === "string" ? value.trim() : "";
  };
  return {
    q: text("q"),
    page: Math.min(Math.max(1, Math.trunc(Number(text("page"))) || 1), 100_000),
    filters: Object.fromEntries(filterNames.map((name) => [name, text(name)])),
  };
}

export const pageArgs = ({ page }: ListParams) => ({
  skip: (page - 1) * PAGE_SIZE,
  take: PAGE_SIZE,
});

/** Condición de Prisma para buscar sin distinguir mayúsculas. */
export const contains = (q: string) => ({ contains: q, mode: "insensitive" as const });
