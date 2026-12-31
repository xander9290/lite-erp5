export const MAX_LEVELS = 4;

type Row = { id: string; name: string; parentId: string | null; active: boolean };

/** Agrega a cada categoría su ruta, nivel y descendientes, en el orden en que se muestran. */
export function categoryTree<T extends Row>(rows: T[]) {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const chain = (row: T): T[] => {
    const parent = row.parentId && byId.get(row.parentId);
    return parent ? [...chain(parent), row] : [row];
  };
  const chains = rows.map((row) => ({ row, chain: chain(row) }));
  return chains
    .map(({ row, chain }) => {
      const below = chains.filter((c) => c.row !== row && c.chain.includes(row));
      return {
        ...row,
        path: chain.map((c) => c.name).join(" / "),
        level: chain.length,
        /** Niveles que ocupa, contando el suyo y los de abajo. */
        height: Math.max(chain.length, ...below.map((c) => c.chain.length)) - chain.length + 1,
        below: below.map((c) => c.row.id),
      };
    })
    .sort((a, b) => a.path.localeCompare(b.path, "es"));
}
