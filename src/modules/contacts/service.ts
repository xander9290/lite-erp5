import "server-only";
import { audit } from "@/core/audit";
import type { Ctx } from "@/core/context";
import { resolveCustom } from "@/core/custom-fields";
import { db } from "@/core/db";
import { ConfirmError, UserError } from "@/core/errors";
import { syncLines } from "@/core/lines";
import { can } from "@/core/permissions";
import type { DeliveryInput } from "@/core/shipping";
import { GENERIC_TAX_IDS, type ContactInput } from "./schemas";

export function saveContact(ctx: Ctx, id: string | null, input: ContactInput, confirmed = false) {
  const { companyId } = ctx;
  const { addresses, people, creditLimit, paymentTermId, priceListId, ...fields } = input;
  return db.$transaction(async (tx) => {
    const current = id && (await tx.contact.findFirst({ where: { id, companyId } }));
    if (id && !current) throw new UserError("El contacto no existe.");
    if (current && current.isGeneric && !(input.active && input.isCustomer))
      throw new UserError("El contacto de público en general debe seguir activo y como cliente.");

    if (input.salespersonId && input.salespersonId !== (current && current.salespersonId)) {
      const where = { id: input.salespersonId, companyId, active: true };
      if (!(await tx.membership.findFirst({ where })))
        throw new UserError("El vendedor no existe o está inactivo.");
    }

    if (input.taxId && !GENERIC_TAX_IDS.includes(input.taxId)) {
      const owner = await tx.contact.findFirst({
        where: { companyId, taxId: input.taxId, ...(id && { NOT: { id } }) },
      });
      if (owner)
        throw new UserError(
          `Ese RFC ya lo tiene ${owner.name}${owner.active ? "" : ", que está archivado"}.`,
        );
    }

    if (!confirmed && input.name !== (current && current.name)) {
      const repeated = await tx.contact.findFirst({
        where: {
          companyId,
          name: { equals: input.name, mode: "insensitive" },
          ...(id && { NOT: { id } }),
        },
      });
      if (repeated) throw new ConfirmError("Ya hay un contacto con ese nombre.");
    }

    // Sin el permiso, el crédito y la lista de precios se quedan como estaban.
    const canCredit = can(ctx.permissions, "contact.credit");
    if (canCredit && priceListId && priceListId !== (current && current.priceListId)) {
      const where = { id: priceListId, companyId, active: true };
      if (!(await tx.priceList.findFirst({ where })))
        throw new UserError("La lista de precios no existe o está archivada.");
    }
    const { supplierTermId } = fields;
    const terms = [
      canCredit && paymentTermId !== (current && current.paymentTermId) && paymentTermId,
      supplierTermId !== (current && current.supplierTermId) && supplierTermId,
    ];
    for (const term of terms) {
      if (!term) continue;
      const where = { id: term, companyId, active: true };
      if (!(await tx.paymentTerm.findFirst({ where })))
        throw new UserError("El plazo de pago no existe o está archivado.");
    }
    const data = {
      ...fields,
      ...(canCredit && { creditLimit, paymentTermId, priceListId }),
      custom: await resolveCustom(tx, ctx, "CONTACT", input.custom, current ? current.custom : {}),
    };
    const lines = { addresses: syncLines(addresses), people: syncLines(people) };
    const contact = id
      ? await tx.contact.update({ where: { id, companyId }, data: { ...data, ...lines } })
      : await tx.contact.create({
          data: {
            ...data,
            companyId,
            addresses: { create: lines.addresses.create },
            people: { create: lines.people.create },
          },
        });
    await audit(tx, ctx, id ? "update" : "create", "contact", contact.id, {
      ...data,
      addresses,
      people,
    });
    return contact;
  });
}

/**
 * Agrega un domicilio de entrega a un cliente o, si es nuevo, lo registra con lo mínimo. Lo usa
 * quien toma pedidos, sin permiso de Contactos: nace con la lista de precios de público en general.
 */
export function registerDelivery(ctx: Ctx, input: DeliveryInput, confirmed = false) {
  const { companyId } = ctx;
  const { customerId, name, phone, ...address } = input;
  return db.$transaction(async (tx) => {
    const mine = { companyId, active: true, isCustomer: true };
    if (customerId)
      await tx.$queryRaw`SELECT 1 FROM "Contact" WHERE "id" = ${customerId} FOR UPDATE`;
    const current =
      customerId &&
      (await tx.contact.findFirst({
        where: { ...mine, id: customerId, isGeneric: false },
        include: { addresses: true },
      }));
    if (customerId && !current) throw new UserError("El cliente no existe o está archivado.");
    if (!current && !confirmed) {
      const owner = await tx.contact.findFirst({ where: { ...mine, phone } });
      if (owner) throw new ConfirmError(`${owner.name} ya tiene ese teléfono.`);
    }
    const before = current ? current.addresses : [];
    if (before.length >= 50) throw new UserError("Este cliente ya tiene 50 direcciones.");
    const added = {
      ...address,
      kind: "DELIVERY" as const,
      label: before.length ? `Domicilio ${before.length + 1}` : "Domicilio",
      country: "México",
      position: Math.max(-1, ...before.map((a) => a.position)) + 1,
      isPrimary: !before.length,
    };
    if (current) {
      await tx.contactAddress.create({ data: { ...added, contactId: current.id } });
      await audit(tx, ctx, "update", "contact", current.id, {
        addresses: [...before, added],
      });
      return { id: current.id };
    }
    const generic = await tx.contact.findFirstOrThrow({ where: { companyId, isGeneric: true } });
    const data = { name, phone, isCustomer: true, priceListId: generic.priceListId };
    const { id } = await tx.contact.create({
      data: { ...data, companyId, addresses: { create: added } },
    });
    await audit(tx, ctx, "create", "contact", id, { ...data, addresses: [added] });
    return { id };
  });
}
