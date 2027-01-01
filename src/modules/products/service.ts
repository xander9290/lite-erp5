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
  { parentId, active }: { parentId: string | null; active: boolean },
) {
  // De una en una: dos cambios simultáneos podrían meter cada categoría dentro de la otra.
  await tx.$queryRaw`SELECT 1 FROM "Company" WHERE "id" = ${companyId} FOR NO KEY UPDATE`;
  const tree = categoryTree(await tx.category.findMany({ where: { companyId } }));
  const current = tree.find((c) => c.id === id);
  const parent = tree.find((c) => c.id === parentId);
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

export function saveCatalog({ companyId, ...ctx }: Ctx, id: string | null, input: CatalogInput) {
  const where = { id: id ?? "", companyId };
  return db.$transaction(async (tx) => {
    if (input.kind === "categorias") await checkCategory(tx, companyId, id, input.values);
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
  const { taxIds, price, units, ...fields } = input;
  return db.$transaction(async (tx) => {
    // Inventario bloquea la misma fila al registrar movimientos.
    if (id) await tx.$queryRaw`SELECT 1 FROM "Product" WHERE "id" = ${id} FOR UPDATE`;
    const current =
      id && (await tx.product.findFirst({ where: { id, companyId }, include: { taxes: true } }));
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
    await audit(tx, ctx, id ? "update" : "create", "product", product.id, {
      ...data,
      price: newPrice.toFixed(),
      ...(priceChanged && { previousPrice: before.price.toFixed() }),
      taxIds,
      units,
    });
    return product;
  });
}
