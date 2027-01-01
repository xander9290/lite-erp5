import "server-only";
import type { Ctx } from "@/core/context";
import { db } from "@/core/db";
import { formatPhone, phoneContains } from "@/core/phone";
import type { Prisma } from "@/generated/prisma/client";
import type { CustomValues } from "@/ui/custom-fields";
import { contains, pageArgs, sortBy, type ListParams } from "@/core/list";
import type { ContactValues } from "./schemas";

export async function listContacts({ companyId }: Ctx, params: ListParams) {
  const { q, filters } = params;
  const where = {
    companyId,
    active: filters.estado !== "archivados",
    ...(filters.tipo === "clientes" && { isCustomer: true }),
    ...(filters.tipo === "proveedores" && { isSupplier: true }),
    ...(q && {
      OR: [
        { name: contains(q) },
        { legalName: contains(q) },
        { taxId: contains(q) },
        { email: contains(q) },
        ...phoneContains(q),
      ],
    }),
  };
  const [rows, total] = await Promise.all([
    db.contact.findMany({
      where,
      orderBy: sortBy<Prisma.ContactOrderByWithRelationInput>(
        params,
        {
          nombre: (name) => ({ name }),
          rfc: (sort) => ({ taxId: { sort, nulls: "last" } }),
          correo: (sort) => ({ email: { sort, nulls: "last" } }),
        },
        [{ name: "asc" }, { id: "asc" }],
      ),
      ...pageArgs(params),
    }),
    db.contact.count({ where }),
  ]);
  return { rows, total };
}

/** Clientes o proveedores activos que coinciden, para campos de búsqueda. */
export const searchContacts = async (
  { companyId }: Ctx,
  q: string,
  role: "isCustomer" | "isSupplier",
) =>
  (
    await db.contact.findMany({
      where: {
        companyId,
        active: true,
        [role]: true,
        OR: [
          { name: contains(q) },
          { legalName: contains(q) },
          { taxId: contains(q) },
          ...phoneContains(q),
        ],
      },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      take: 20,
    })
  ).map((c) => ({
    value: c.id,
    label: [c.name, c.taxId ?? (c.phone && formatPhone(c.phone))].filter(Boolean).join(" · "),
  }));

/** Plazos activos para elegir, más `current` aunque esté archivado. */
export const paymentTermOptions = async ({ companyId }: Ctx, current: string[] = []) =>
  (
    await db.paymentTerm.findMany({
      where: { companyId, OR: [{ active: true }, { id: { in: current } }] },
      orderBy: [{ days: "asc" }, { name: "asc" }],
    })
  ).map((t) => ({ value: t.id, label: t.name }));

/** Contacto con la forma que espera el formulario. */
export async function getContact({ companyId }: Ctx, id: string): Promise<ContactValues | null> {
  const contact = await db.contact.findFirst({
    where: { id, companyId },
    include: {
      addresses: { orderBy: { position: "asc" } },
      people: { orderBy: { position: "asc" } },
    },
  });
  if (!contact) return null;
  return {
    name: contact.name,
    legalName: contact.legalName ?? "",
    taxId: contact.taxId ?? "",
    email: contact.email ?? "",
    phone: contact.phone ?? "",
    isCustomer: contact.isCustomer,
    isSupplier: contact.isSupplier,
    salespersonId: contact.salespersonId ?? "",
    priceListId: contact.priceListId ?? "",
    creditLimit: contact.creditLimit.toFixed(2),
    paymentTermId: contact.paymentTermId ?? "",
    taxRegime: contact.taxRegime ?? "",
    cfdiUse: contact.cfdiUse ?? "",
    supplierTermId: contact.supplierTermId ?? "",
    active: contact.active,
    custom: contact.custom as CustomValues,
    addresses: contact.addresses.map((a) => ({
      id: a.id,
      kind: a.kind,
      label: a.label,
      street: a.street,
      neighborhood: a.neighborhood ?? "",
      city: a.city ?? "",
      state: a.state ?? "",
      zip: a.zip ?? "",
      country: a.country,
      reference: a.reference ?? "",
      isPrimary: a.isPrimary,
    })),
    people: contact.people.map((p) => ({
      id: p.id,
      name: p.name,
      jobTitle: p.jobTitle ?? "",
      phone: p.phone ?? "",
      email: p.email ?? "",
    })),
  };
}
