import "server-only";
import { audit } from "@/core/audit";
import type { Ctx } from "@/core/context";
import { resolveCustom } from "@/core/custom-fields";
import { db, type Tx } from "@/core/db";
import { ConfirmError, UserError } from "@/core/errors";
import { Decimal } from "@/core/money";
import { can } from "@/core/permissions";
import { nextFolio } from "@/core/sequence";
import { categoryTree, MAX_LEVELS } from "./category-tree";
import type { ShippingType } from "@/core/shipping";
import { CATALOGS, type CatalogInput, type ProductInput } from "./schemas";

/** El tipo decide qué pidió cada venta: no cambia si ya se usó. */
async function checkShipping(tx: Tx, companyId: string, id: string | null, type: ShippingType) {
  const used = id && { shippingMethodId: id, companyId, shippingMethod: { type: { not: type } } };
  if (used && (await tx.sale.count({ where: used })))
    throw new UserError("Ya se usó en ventas: archívala y crea otra con el tipo nuevo.");
}

/** Que quepa en cuatro niveles, sin ciclos y sin activas debajo de archivadas. */
async function checkCategory(
  tx: Tx,
  companyId: string,
  id: string | null,
  { parentId, areaId, active }: { parentId: string | null; areaId: string | null; active: boolean },
) {
  // De una en una: dos cambios simultáneos podrían meter cada categoría dentro de la otra.
  await tx.$queryRaw`SELECT 1 FROM "Company" WHERE "id" = ${companyId} FOR NO KEY UPDATE`;
  const tree = categoryTree(await tx.category.findMany({ where: { companyId } }));
  const current = tree.find((c) => c.id === id);
  const parent = tree.find((c) => c.id === parentId);
  if (areaId && !(await tx.prepArea.count({ where: { id: areaId, companyId, active: true } })))
    throw new UserError("El área no existe o está archivada.");
  if (parentId && !parent) throw new UserError("La categoría superior no existe.");
  if (parent && current && (parent.id === id || current.below.includes(parent.id)))
    throw new UserError("Una categoría no puede quedar dentro de sí misma.");
  if ((parent?.level ?? 0) + (current?.height ?? 1) > MAX_LEVELS)
    throw new UserError(`Las categorías admiten hasta ${MAX_LEVELS} niveles.`);
  if (active && parent && !parent.active)
    throw new UserError("La categoría superior está archivada.");
  if (!active && tree.some((c) => c.active && current?.below.includes(c.id)))
    throw new UserError("Archiva primero sus subcategorías.");
}

/** La última no se archiva, ni una en uso: lo que se vende siempre tiene a dónde ir. */
async function checkArea(tx: Tx, companyId: string, id: string | null, active: boolean) {
  if (!id || active) return;
  const category = await tx.category.findFirst({ where: { companyId, areaId: id } });
  if (category) throw new UserError(`La usa la categoría ${category.name}. Cámbiala primero.`);
  if (await tx.kitchenOrder.count({ where: { companyId, areaId: id, doneAt: null } }))
    throw new UserError("Tiene comandas pendientes. Termínalas primero.");
  if (!(await tx.prepArea.count({ where: { companyId, active: true, id: { not: id } } })))
    throw new UserError("Debe quedar al menos un área activa.");
}

/** Solo bienes activos sin lote ni serie, en cantidades que su unidad admita. */
async function checkIngredients(
  tx: Tx,
  companyId: string,
  rows: { ingredientId: string; quantity: string }[],
) {
  const found = await tx.product.findMany({
    where: { companyId, id: { in: rows.map((r) => r.ingredientId) } },
    include: { unit: true },
  });
  for (const { ingredientId, quantity } of rows) {
    const p = found.find((f) => f.id === ingredientId);
    if (!p) throw new UserError("Un ingrediente no existe.");
    if (!p.active) throw new UserError(`${p.name} está archivado.`);
    if (p.type !== "GOOD") throw new UserError(`${p.name} es un servicio y no lleva existencias.`);
    if (p.tracking !== "NONE")
      throw new UserError(`${p.name} lleva lote o serie: no puede ser un ingrediente.`);
    if (!p.unit.allowsDecimals && !new Decimal(quantity).isInteger())
      throw new UserError(`${p.name}: ${p.unit.name} solo permite cantidades enteras.`);
  }
}

/** Las opciones conservan su id: los borradores de venta lo guardan. */
async function saveModifiers(
  tx: Tx,
  ctx: Ctx,
  id: string | null,
  { modifiers, ...group }: Extract<CatalogInput, { kind: "modificadores" }>["values"],
) {
  const { companyId } = ctx;
  if (id) {
    await tx.$queryRaw`SELECT 1 FROM "ModifierGroup" WHERE "id" = ${id} FOR UPDATE`;
    await tx.modifierGroup.update({ where: { id, companyId }, data: group });
  }
  const { id: groupId } = id
    ? { id }
    : await tx.modifierGroup.create({ data: { ...group, companyId } });
  const current = await tx.modifier.findMany({ where: { groupId, companyId } });
  await checkIngredients(
    tx,
    companyId,
    modifiers.flatMap(({ ingredientId, quantity }) =>
      ingredientId ? { ingredientId, quantity: quantity! } : [],
    ),
  );
  const rows = modifiers.map((m, position) => {
    const before = current.find((c) => c.id === m.id);
    if (!can(ctx.permissions, "product.price") && !new Decimal(m.price).equals(before?.price ?? 0))
      throw new UserError("No tienes permiso para cambiar precios.");
    const { name, price, ingredientId } = m;
    const quantity = ingredientId && m.quantity;
    return { id: before?.id, name, price, position, ingredientId, quantity };
  });
  const kept = rows.flatMap((r) => r.id ?? []);
  await tx.modifier.deleteMany({ where: { groupId, companyId, id: { notIn: kept } } });
  for (const { id, ...data } of rows)
    await (id
      ? tx.modifier.update({ where: { id }, data })
      : tx.modifier.create({ data: { ...data, groupId, companyId } }));
  return { id: groupId };
}

export function saveCatalog({ companyId, ...ctx }: Ctx, id: string | null, input: CatalogInput) {
  const where = { id: id ?? "", companyId };
  return db.$transaction(async (tx) => {
    if (input.kind === "categorias") await checkCategory(tx, companyId, id, input.values);
    if (input.kind === "areas") await checkArea(tx, companyId, id, input.values.active);
    if (input.kind === "envios") await checkShipping(tx, companyId, id, input.values.type);
    const save = () => {
      switch (input.kind) {
        case "unidades":
          return id
            ? tx.unit.update({ where, data: input.values })
            : tx.unit.create({ data: { ...input.values, companyId } });
        case "categorias":
          return id
            ? tx.category.update({ where, data: input.values })
            : tx.category.create({ data: { ...input.values, companyId } });
        case "modificadores":
          return saveModifiers(tx, { ...ctx, companyId }, id, input.values);
        case "areas":
          return id
            ? tx.prepArea.update({ where, data: input.values })
            : tx.prepArea.create({ data: { ...input.values, companyId } });
        case "impuestos":
          return id
            ? tx.tax.update({ where, data: input.values })
            : tx.tax.create({ data: { ...input.values, companyId } });
        case "plazos":
          return id
            ? tx.paymentTerm.update({ where, data: input.values })
            : tx.paymentTerm.create({ data: { ...input.values, companyId } });
        case "envios":
          return id
            ? tx.shippingMethod.update({ where, data: input.values })
            : tx.shippingMethod.create({ data: { ...input.values, companyId } });
      }
    };
    const { entity } = CATALOGS[input.kind];
    const row = await save();
    await audit(tx, { ...ctx, companyId }, id ? "update" : "create", entity, row.id, input.values);
    return row;
  });
}

/** El folio puede coincidir con un SKU escrito a mano; en ese caso toma el siguiente. */
async function nextSku(tx: Tx, companyId: string) {
  for (;;) {
    const sku = await nextFolio(tx, companyId, "product", "PROD-");
    if (!(await tx.product.findFirst({ where: { companyId, sku } }))) return sku;
  }
}

export function saveProduct(ctx: Ctx, id: string | null, input: ProductInput, confirmed = false) {
  const { companyId } = ctx;
  const { taxIds, modifierGroupIds, price, units, ingredients, ...fields } = input;
  return db.$transaction(async (tx) => {
    // Inventario bloquea la misma fila al registrar movimientos.
    if (id) await tx.$queryRaw`SELECT 1 FROM "Product" WHERE "id" = ${id} FOR UPDATE`;
    const current =
      id &&
      (await tx.product.findFirst({
        where: { id, companyId },
        include: { taxes: true, modifierGroups: true },
      }));
    if (id && !current) throw new UserError("El producto no existe.");
    const before = current || null;

    if (
      before &&
      (before.type !== input.type ||
        before.unitId !== input.unitId ||
        before.tracking !== input.tracking) &&
      ((await tx.stockMove.findFirst({ where: { companyId, productId: before.id } })) ||
        (await tx.purchaseLine.findFirst({
          where: { companyId, productId: before.id, purchase: { status: "CONFIRMED" } },
        })) ||
        (await tx.saleLine.findFirst({
          where: { companyId, productId: before.id, sale: { stage: "TO_PICK" } },
        })))
    )
      throw new UserError(
        "El producto ya tiene movimientos, compras o ventas por surtir: su tipo, unidad y seguimiento no pueden cambiar.",
      );
    if (
      before &&
      (before.type !== input.type ||
        before.unitId !== input.unitId ||
        before.tracking !== input.tracking ||
        (before.active && !input.active))
    ) {
      const uses = { companyId, ingredientId: before.id };
      const dish = await tx.recipeLine.findFirst({ where: uses, include: { product: true } });
      const extra = await tx.modifier.findFirst({ where: uses });
      if (dish || extra)
        throw new UserError(
          `Es ingrediente de ${dish?.product.name ?? extra!.name}. Quítalo de ahí para archivarlo o cambiar su tipo, unidad o seguimiento.`,
        );
    }

    // Solo se pueden elegir catálogos activos de la empresa, o conservar los que ya tenía.
    const usable = (value: string) => ({ id: value, companyId, active: true });
    if (input.unitId !== before?.unitId && !(await tx.unit.count({ where: usable(input.unitId) })))
      throw new UserError("La unidad no existe o está archivada.");
    if (
      input.categoryId &&
      input.categoryId !== before?.categoryId &&
      !(await tx.category.count({ where: usable(input.categoryId) }))
    )
      throw new UserError("La categoría no existe o está archivada.");
    const unit = await tx.unit.findUniqueOrThrow({ where: { id: input.unitId } });
    for (const { name, factor } of units) {
      if (name.toLowerCase() === unit.name.toLowerCase())
        throw new UserError(`"${name}" ya es la unidad del producto.`);
      if (!unit.allowsDecimals && !new Decimal(factor).isInteger())
        throw new UserError(
          `"${name}" debe contener un número entero: ${unit.name} no usa decimales.`,
        );
    }
    const newTaxes = [...new Set(taxIds)].filter(
      (taxId) => !before?.taxes.some((t) => t.taxId === taxId),
    );
    const found = await tx.tax.count({ where: { companyId, active: true, id: { in: newTaxes } } });
    if (found !== newTaxes.length) throw new UserError("Un impuesto no existe o está archivado.");

    const groupIds = [...new Set(modifierGroupIds)];
    const newGroups = groupIds.filter(
      (groupId) => !before?.modifierGroups.some((g) => g.groupId === groupId),
    );
    if (
      (await tx.modifierGroup.count({
        where: { companyId, active: true, id: { in: newGroups } },
      })) !== newGroups.length
    )
      throw new UserError("Un grupo de modificadores no existe o está archivado.");

    await checkIngredients(tx, companyId, ingredients);
    if (ingredients.some((i) => i.ingredientId === id))
      throw new UserError(`${input.name} no puede ser su propio ingrediente.`);
    if (
      input.type === "GOOD" &&
      !unit.allowsDecimals &&
      !new Decimal(input.recipeYield).isInteger()
    )
      throw new UserError(`La receta debe rendir un número entero: ${unit.name} no usa decimales.`);

    for (const [field, label] of [
      ["sku", "SKU"],
      ["barcode", "código de barras"],
    ] as const) {
      if (!input[field]) continue;
      const owner = await tx.product.findFirst({
        where: { companyId, [field]: input[field], NOT: { id: id ?? "" } },
      });
      if (owner)
        throw new UserError(
          `Ese ${label} ya lo tiene ${owner.name}${owner.active ? "" : ", que está archivado"}.`,
        );
    }

    // Sin el permiso, el precio se queda como estaba.
    const canPrice = can(ctx.permissions, "product.price");
    const newPrice = canPrice ? new Decimal(price) : (before?.price ?? new Decimal(0));
    const priceChanged = !!before && !newPrice.equals(before.price);

    if (!confirmed) {
      const warnings: string[] = [];
      if (input.name !== before?.name) {
        const repeated = await tx.product.findFirst({
          where: {
            companyId,
            name: { equals: input.name, mode: "insensitive" },
            NOT: { id: id ?? "" },
          },
        });
        if (repeated) warnings.push(`Ya hay un producto con ese nombre: ${repeated.sku}.`);
      }
      if (canPrice && input.isSold && newPrice.isZero() && (!before || priceChanged))
        warnings.push("El precio está en cero.");
      if (warnings.length) throw new ConfirmError(warnings.join(" "));
    }

    const data = {
      ...fields,
      ...(input.type === "SERVICE" && {
        weightKg: null,
        specialCargo: false,
        maybeHazardous: false,
      }),
      sku: input.sku || before?.sku || (await nextSku(tx, companyId)),
      price: newPrice,
      custom: await resolveCustom(tx, ctx, "PRODUCT", input.custom, before?.custom),
    };
    const taxes = [...new Set(taxIds)].map((taxId) => ({ taxId, companyId }));
    if (id) await tx.productTax.deleteMany({ where: { productId: id, companyId } });
    const product = id
      ? await tx.product.update({ where: { id, companyId }, data })
      : await tx.product.create({ data: { ...data, companyId } });
    await tx.productUnit.deleteMany({ where: { productId: product.id, companyId } });
    await tx.productUnit.createMany({
      data: units.map((u) => ({ ...u, companyId, productId: product.id })),
    });
    await tx.productTax.createMany({ data: taxes.map((t) => ({ ...t, productId: product.id })) });
    await tx.recipeLine.deleteMany({ where: { productId: product.id, companyId } });
    await tx.recipeLine.createMany({
      data: ingredients.map(({ ingredientId, quantity }, position) => ({
        ...{ companyId, productId: product.id, ingredientId, quantity, position },
      })),
    });
    await tx.productModifierGroup.deleteMany({ where: { productId: product.id, companyId } });
    await tx.productModifierGroup.createMany({
      data: groupIds.map((groupId, position) => ({
        companyId,
        productId: product.id,
        groupId,
        position,
      })),
    });
    await audit(tx, ctx, id ? "update" : "create", "product", product.id, {
      ...data,
      price: newPrice.toFixed(),
      ...(priceChanged && { previousPrice: before.price.toFixed() }),
      taxIds,
      modifierGroupIds: groupIds,
      ingredients,
      units,
    });
    return product;
  });
}

/** Marca un producto como agotado en la sucursal de su caja, o lo reactiva. */
export function setSoldOut(ctx: Ctx, productId: string, branchId: string, soldOut: boolean) {
  const { companyId } = ctx;
  if (!ctx.branchIds.includes(branchId)) throw new UserError("No trabajas en esa sucursal.");
  return db.$transaction(async (tx) => {
    const product = await tx.product.findFirst({ where: { id: productId, companyId } });
    if (!product) throw new UserError("El producto no existe.");
    const key = { branchId, productId };
    await tx.soldOut.deleteMany({ where: { ...key, companyId } });
    if (soldOut) await tx.soldOut.create({ data: { ...key, companyId } });
    await audit(tx, ctx, "update", "product", productId, { soldOut });
    return { id: productId };
  });
}
