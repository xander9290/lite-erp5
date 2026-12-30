/**
 * Escritura anidada de Prisma que deja las líneas (o2m) igual que `rows`:
 * actualiza las que traen id, crea las nuevas y borra las que faltan.
 * Prisma limita el update a las líneas del propio registro.
 */
export function syncLines<T extends { id?: string }>(rows: T[]) {
  const numbered = rows.map(({ id, ...data }, position) => ({ id, data: { ...data, position } }));
  const kept = numbered.flatMap((r) => (r.id ? [{ where: { id: r.id }, data: r.data }] : []));
  return {
    deleteMany: { id: { notIn: kept.map((r) => r.where.id) } },
    update: kept,
    create: numbered.filter((r) => !r.id).map((r) => r.data),
  };
}
