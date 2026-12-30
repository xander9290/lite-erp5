import "server-only";
import { audit } from "@/core/audit";
import type { Ctx } from "@/core/context";
import { resolveCustom } from "@/core/custom-fields";
import { db, type Tx } from "@/core/db";
import { ConfirmError, UserError } from "@/core/errors";
import { Decimal } from "@/core/money";
import { can } from "@/core/permissions";
import { nextFolio } from "@/core/sequence";
import type { CatalogInput, ProductInput } from "./schemas";

export function saveCatalog({ companyId, ...ctx }: Ctx, id: string | null, input: CatalogInput) {
  const where = { id: id ?? "", companyId };
  return db.$transaction(async (tx) => {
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
      }
    };
    const entity = { unidades: "unit", categorias: "category", impuestos: "tax" }[input.kind];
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
        })))
    )
      throw new UserError(
        "El producto ya tiene movimientos o compras: su tipo, unidad y seguimiento no pueden cambiar.",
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
        throw new UserError(`"${name}" debe contener un número entero: ${unit.name} no usa decimales.`);
    }
    const newTaxes = [...new Set(taxIds)].filter(
      (taxId) => !before?.taxes.some((t) => t.taxId === taxId),
    );
    const found = await tx.tax.count({ where: { companyId, active: true, id: { in: newTaxes } } });
    if (found !== newTaxes.length) throw new UserError("Un impuesto no existe o está archivado.");

    for (const [field, label] of [["sku", "SKU"], ["barcode", "código de barras"]] as const) {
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
