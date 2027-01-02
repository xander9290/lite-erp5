import "server-only";
import type { Ctx } from "@/core/context";
import { db, type Tx } from "@/core/db";
import type { Prisma } from "@/generated/prisma/client";
import { contains, matching, pageArgs, searches, sortBy, type ListParams } from "@/core/list";
import { hasRestaurant } from "@/core/restaurant";
import { Decimal, decimalText, formatMoney } from "@/core/money";
import { can } from "@/core/permissions";
import type { CustomValues } from "@/ui/custom-fields";
import { categoryTree, MAX_LEVELS } from "./category-tree";
import { priceWithTaxes } from "./pricing";
import { SHIPPING_TYPES } from "@/core/shipping";
import { groupRule, type ButtonColor, type ModifierGroup } from "@/core/menu";
import type { CatalogKind, CatalogValues, ProductValues } from "./schemas";

export async function listProducts({ companyId }: Ctx, params: ListParams) {
  const { filters } = params;
  const tree = categoryTree(await db.category.findMany({ where: { companyId } }));
  const chosen = tree.find((c) => c.id === filters.categoria);
  const where = {
    companyId,
    active: filters.estado !== "archivados",
    // Incluye los productos de sus subcategorías.
    ...(filters.categoria && {
      categoryId: { in: [filters.categoria, ...(chosen?.below ?? [])] },
    }),
    ...matching(params, (q) => [
      { name: contains(q) },
      { sku: contains(q) },
      { barcode: contains(q) },
    ]),
  };
  const [rows, total] = await Promise.all([
    db.product.findMany({
      where,
      include: { unit: true, taxes: { include: { tax: true } } },
      orderBy: sortBy<Prisma.ProductOrderByWithRelationInput>(
        params,
        {
          nombre: (name) => ({ name }),
          sku: (sku) => ({ sku }),
          categoria: (name) => ({ category: { name } }),
          precio: (price) => ({ price }),
        },
        [{ name: "asc" }, { id: "asc" }],
      ),
      ...pageArgs(params),
    }),
    db.product.count({ where }),
  ]);
  return {
    rows: rows.map(({ taxes, price, ...p }) => ({
      ...p,
      category: tree.find((c) => c.id === p.categoryId)?.path,
      price: formatMoney(price),
      priceWithTaxes: formatMoney(
        priceWithTaxes(
          price,
          taxes.map((t) => t.tax),
        ),
      ),
    })),
    total,
  };
}

export const searchProducts = async (
  { companyId }: Ctx,
  q: string,
  use?: "isSold" | "isPurchased",
) =>
  (
    await db.product.findMany({
      where: {
        companyId,
        active: true,
        ...(use && { [use]: true }),
        OR: [{ name: contains(q) }, { sku: contains(q) }, { barcode: contains(q) }],
      },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      take: 20,
    })
  ).map((p) => ({
    value: p.id,
    // En una venta o compra el precio base confunde: ahí es otro.
    label: `${p.name} · ${p.sku}${use ? "" : ` · ${formatMoney(p.price)}`}`,
  }));

/** Lleva la unidad, que es en la que se escribe la cantidad. */
const ingredientLabel = (p: { name: string; sku: string; unit: { symbol: string } }) =>
  `${p.name} · ${p.sku} · ${p.unit.symbol}`;

export const searchIngredients = async ({ companyId }: Ctx, q: string) =>
  (
    await db.product.findMany({
      where: {
        ...{ companyId, active: true, type: "GOOD", tracking: "NONE" },
        OR: [{ name: contains(q) }, { sku: contains(q) }, { barcode: contains(q) }],
      },
      include: { unit: true },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      take: 20,
    })
  ).map((p) => ({ value: p.id, label: ingredientLabel(p) }));

/**
 * Lo que gasta preparar unas líneas: las recetas de sus platillos y los extras que llevan ingrediente. `costs` es
 * el costo de una unidad de cada línea, y `goods`, todo lo que sale de las existencias.
 */
export async function recipesOf(
  companyId: string,
  lines: { productId: string; quantity: Decimal; modifierIds: string[] }[],
  client: Tx = db,
) {
  const include = { ingredient: true };
  const [recipes, extras] = await Promise.all([
    client.recipeLine.findMany({
      // Un bien con receta ya gastó lo suyo al prepararse.
      where: {
        companyId,
        productId: { in: lines.map((l) => l.productId) },
        product: { type: "SERVICE" },
      },
      include,
    }),
    client.modifier.findMany({
      where: {
        ...{ companyId, ingredientId: { not: null } },
        id: { in: lines.flatMap((l) => l.modifierIds) },
      },
      include,
    }),
  ]);
  const goods = new Map<string, Decimal>();
  const costs = lines.map(({ productId, quantity, modifierIds }) => {
    const used = [
      ...recipes.filter((r) => r.productId === productId),
      ...extras.filter((m) => modifierIds.includes(m.id)),
    ];
    return used.reduce((cost, { ingredient, quantity: each }) => {
      const { id } = ingredient!;
      goods.set(id, quantity.times(each!).plus(goods.get(id) ?? 0));
      return cost.plus(ingredient!.cost.times(each!));
    }, new Decimal(0));
  });
  return {
    costs,
    goods: [...goods]
      .map(([productId, q]) => ({ productId, quantity: q.toDecimalPlaces(4), lotCode: null }))
      .filter((g) => !g.quantity.isZero()),
  };
}

/** Producto con la forma que espera el formulario. */
export async function getProduct({ companyId }: Ctx, id: string): Promise<ProductValues | null> {
  const p = await db.product.findFirst({
    where: { id, companyId },
    include: {
      taxes: true,
      units: { orderBy: { factor: "asc" } },
      ingredients: {
        orderBy: { position: "asc" },
        include: { ingredient: { include: { unit: true } } },
      },
      modifierGroups: { orderBy: { position: "asc" } },
    },
  });
  return (
    p && {
      name: p.name,
      type: p.type,
      sku: p.sku,
      barcode: p.barcode ?? "",
      satCode: p.satCode ?? "",
      tracking: p.tracking,
      weightKg: p.weightKg?.toString() ?? "",
      specialCargo: p.specialCargo,
      maybeHazardous: p.maybeHazardous,
      unitId: p.unitId,
      categoryId: p.categoryId ?? "",
      isSold: p.isSold,
      isPurchased: p.isPurchased,
      price: decimalText(p.price),
      units: p.units.map((u) => ({ name: u.name, factor: u.factor.toFixed() })),
      taxIds: p.taxes.map((t) => t.taxId),
      ingredients: p.ingredients.map((r) => ({
        ingredientId: r.ingredientId,
        ingredientLabel: ingredientLabel(r.ingredient),
        quantity: r.quantity.toFixed(),
      })),
      recipeYield: p.recipeYield.toFixed(),
      position: String(p.position),
      hasButton: p.hasButton,
      modifierGroupIds: p.modifierGroups.map((g) => g.groupId),
      active: p.active,
      custom: p.custom as CustomValues,
    }
  );
}

/** Opciones activas para el formulario, más las que `product` ya usa aunque estén archivadas. */
export async function productOptions(
  { companyId, permissions }: Ctx,
  product?: ProductValues,
  id?: string,
) {
  const query = (ids: string[] = []) => ({
    where: { companyId, OR: [{ active: true }, { id: { in: ids } }] },
    orderBy: { name: "asc" as const },
  });
  const [units, categories, taxes, groups, restaurant, recipe] = await Promise.all([
    db.unit.findMany(query(product && [product.unitId])),
    db.category.findMany({ where: { companyId } }),
    db.tax.findMany(query(product?.taxIds)),
    db.modifierGroup.findMany(query(product?.modifierGroupIds)),
    hasRestaurant(companyId),
    id && product?.ingredients?.length && can(permissions, "stock.cost")
      ? db.recipeLine.findMany({
          where: { companyId, productId: id },
          include: { ingredient: true, product: true },
        })
      : null,
  ]);
  return {
    units: units.map((u) => ({ value: u.id, label: `${u.name} (${u.symbol})` })),
    categories: categoryTree(categories)
      .filter((c) => c.active || c.id === product?.categoryId)
      .map((c) => ({ value: c.id, label: c.path })),
    taxes: taxes.map((t) => ({
      value: t.id,
      label: t.name,
      rate: t.rate.toFixed(),
      kind: t.kind,
      isDefault: t.isDefault,
    })),
    modifierGroups: groups.map((g) => ({ value: g.id, label: g.name })),
    /** Muestra lo que solo usan las cajas de restaurante. */
    restaurant,
    /** De una unidad con la receta guardada y los costos de hoy. */
    recipeCost:
      recipe &&
      formatMoney(
        recipe
          .reduce((sum, r) => sum.plus(r.ingredient.cost.times(r.quantity)), new Decimal(0))
          .div(product!.type === "GOOD" ? recipe[0].product.recipeYield : 1)
          .toDecimalPlaces(2),
      ),
  };
}

export type ProductOptions = Awaited<ReturnType<typeof productOptions>>;

/** Categorías que pueden contener a `id`, o a una nueva. */
export async function parentCategories({ companyId }: Ctx, id?: string) {
  const tree = categoryTree(await db.category.findMany({ where: { companyId } }));
  const current = tree.find((c) => c.id === id);
  return tree
    .filter(
      (c) =>
        c.id === current?.parentId ||
        (c.active &&
          c.id !== id &&
          !current?.below.includes(c.id) &&
          c.level + (current?.height ?? 1) <= MAX_LEVELS),
    )
    .map((c) => ({ value: c.id, label: c.path }));
}

const matches = (text: string, q: string) => text.toLowerCase().includes(q.toLowerCase());

/** Filas de un catálogo con un resumen de sus datos. */
export async function listCatalog({ companyId }: Ctx, kind: CatalogKind, params: ListParams) {
  const where = {
    companyId,
    active: params.filters.estado !== "archivados",
    ...matching(params, (q) => [{ name: contains(q) }]),
  };
  const args = { where, orderBy: { name: "asc" as const }, ...pageArgs(params) };
  switch (kind) {
    case "unidades": {
      const [rows, total] = await Promise.all([db.unit.findMany(args), db.unit.count({ where })]);
      const detail = (u: (typeof rows)[number]) =>
        `${u.symbol} · ${u.allowsDecimals ? "con decimales" : "solo enteros"}`;
      return { rows: rows.map((u) => ({ id: u.id, name: u.name, detail: detail(u) })), total };
    }
    case "categorias": {
      const texts = searches(params);
      // Se ordenan y buscan por su ruta completa, que no está en la base.
      const found = categoryTree(
        await db.category.findMany({
          where: { companyId },
          include: { _count: { select: { products: true } } },
        }),
      ).filter(
        (c) =>
          c.active === where.active && (!texts.length || texts.some((q) => matches(c.path, q))),
      );
      const { skip, take } = pageArgs(params);
      const detail = (n: number) => `${n} ${n === 1 ? "producto" : "productos"}`;
      return {
        rows: found
          .slice(skip, skip + take)
          .map((c) => ({ id: c.id, name: c.path, detail: detail(c._count.products) })),
        total: found.length,
      };
    }
    case "modificadores": {
      const [rows, total] = await Promise.all([
        db.modifierGroup.findMany({
          ...args,
          include: { modifiers: { orderBy: { position: "asc" } } },
        }),
        db.modifierGroup.count({ where }),
      ]);
      const detail = (g: (typeof rows)[number]) =>
        `${groupRule(g)} · ${g.modifiers.map((m) => m.name).join(", ")}`;
      return { rows: rows.map((g) => ({ id: g.id, name: g.name, detail: detail(g) })), total };
    }
    case "areas": {
      const [rows, total] = await Promise.all([
        db.prepArea.findMany({
          ...args,
          orderBy: [{ position: "asc" }, { name: "asc" }],
          include: { categories: true },
        }),
        db.prepArea.count({ where }),
      ]);
      const detail = (a: (typeof rows)[number]) => a.categories.map((c) => c.name).join(", ");
      return { rows: rows.map((a) => ({ id: a.id, name: a.name, detail: detail(a) })), total };
    }
    case "impuestos": {
      const [rows, total] = await Promise.all([db.tax.findMany(args), db.tax.count({ where })]);
      const detail = (t: (typeof rows)[number]) =>
        `${t.rate.toFixed()} % · ${t.kind === "TRANSFER" ? "traslado" : "retención"}` +
        (t.isDefault ? " · predeterminado" : "");
      return { rows: rows.map((t) => ({ id: t.id, name: t.name, detail: detail(t) })), total };
    }
    case "plazos": {
      const [rows, total] = await Promise.all([
        db.paymentTerm.findMany({ ...args, orderBy: [{ days: "asc" }, { name: "asc" }] }),
        db.paymentTerm.count({ where }),
      ]);
      return {
        rows: rows.map((t) => ({ id: t.id, name: t.name, detail: `${t.days} días` })),
        total,
      };
    }
    case "envios": {
      const [rows, total] = await Promise.all([
        db.shippingMethod.findMany(args),
        db.shippingMethod.count({ where }),
      ]);
      return {
        rows: rows.map((m) => ({ id: m.id, name: m.name, detail: SHIPPING_TYPES[m.type].label })),
        total,
      };
    }
  }
}

export async function getCatalog(
  { companyId }: Ctx,
  kind: CatalogKind,
  id: string,
): Promise<CatalogValues | null> {
  const where = { id, companyId };
  switch (kind) {
    case "unidades": {
      const u = await db.unit.findFirst({
        where,
        select: { name: true, symbol: true, satCode: true, allowsDecimals: true, active: true },
      });
      return u && { kind, values: { ...u, satCode: u.satCode ?? "" } };
    }
    case "categorias": {
      const c = await db.category.findFirst({ where });
      return (
        c && {
          kind,
          values: {
            name: c.name,
            parentId: c.parentId ?? "",
            color: (c.color ?? "") as ButtonColor | "",
            position: String(c.position),
            hasButton: c.hasButton,
            prepared: c.prepared,
            areaId: c.areaId ?? "",
            active: c.active,
          },
        }
      );
    }
    case "modificadores": {
      const g = await db.modifierGroup.findFirst({
        where,
        include: {
          modifiers: {
            orderBy: { position: "asc" },
            include: { ingredient: { include: { unit: true } } },
          },
        },
      });
      return (
        g && {
          kind,
          values: {
            name: g.name,
            minimum: String(g.minimum),
            maximum: g.maximum === null ? "" : String(g.maximum),
            modifiers: g.modifiers.map((m) => ({
              id: m.id,
              name: m.name,
              price: m.price.toFixed(2),
              ingredientId: m.ingredientId ?? "",
              ingredientLabel: m.ingredient ? ingredientLabel(m.ingredient) : "",
              quantity: m.quantity?.toFixed() ?? "",
            })),
            active: g.active,
          },
        }
      );
    }
    case "areas": {
      const a = await db.prepArea.findFirst({ where });
      return (
        a && { kind, values: { name: a.name, position: String(a.position), active: a.active } }
      );
    }
    case "impuestos": {
      const t = await db.tax.findFirst({
        where,
        select: {
          name: true,
          rate: true,
          kind: true,
          satTax: true,
          isDefault: true,
          active: true,
        },
      });
      return t && { kind, values: { ...t, satTax: t.satTax ?? "", rate: t.rate.toFixed() } };
    }
    case "plazos": {
      const t = await db.paymentTerm.findFirst({ where });
      return t && { kind, values: { name: t.name, days: String(t.days), active: t.active } };
    }
    case "envios": {
      const m = await db.shippingMethod.findFirst({ where });
      return m && { kind, values: { name: m.name, type: m.type, active: m.active } };
    }
  }
}

/** Grupos activos de cada producto, en el orden en que se preguntan. */
export async function modifierGroups(companyId: string, productIds: string[], client: Tx = db) {
  const rows = await client.productModifierGroup.findMany({
    where: { companyId, productId: { in: productIds }, group: { active: true } },
    include: { group: { include: { modifiers: { orderBy: { position: "asc" } } } } },
    orderBy: { position: "asc" },
  });
  return (productId: string): ModifierGroup[] =>
    rows
      .filter((r) => r.productId === productId)
      .map(({ group: g }) => ({
        id: g.id,
        name: g.name,
        minimum: g.minimum,
        maximum: g.maximum,
        options: g.modifiers.map((m) => ({ id: m.id, name: m.name, price: m.price.toFixed(2) })),
      }));
}

/** Áreas activas; la primera recibe lo que no tiene una. */
export const prepAreas = (companyId: string, client: Tx = db) =>
  client.prepArea.findMany({
    where: { companyId, active: true },
    orderBy: [{ position: "asc" }, { name: "asc" }],
  });

export const areaOptions = async ({ companyId }: Ctx) =>
  (await prepAreas(companyId)).map((a) => ({ value: a.id, label: a.name }));

/**
 * Área a la que se envía lo de cada categoría: la suya, la de su superior o, sin ninguna, la
 * primera; así nada se queda sin preparar por un olvido. Nulo es lo que no se prepara.
 */
export async function kitchenAreas(companyId: string, client: Tx = db) {
  const categories = await client.category.findMany({ where: { companyId } });
  const first = (await prepAreas(companyId, client)).at(0)?.id ?? null;
  const byId = new Map(categories.map((c) => [c.id, c]));
  const areaOf = (id: string | null): string | null => {
    const c = id ? byId.get(id) : undefined;
    if (!c) return first;
    return c.prepared ? (c.areaId ?? areaOf(c.parentId)) : null;
  };
  return areaOf;
}

/** Botones de una caja de restaurante: categorías y productos a la venta. */
export async function menuButtons({ companyId }: Ctx, branchId: string) {
  const order = [{ position: "asc" as const }, { name: "asc" as const }];
  const [all, products] = await Promise.all([
    db.category.findMany({ where: { companyId }, orderBy: order }),
    db.product.findMany({
      where: { companyId, active: true, isSold: true, hasButton: true },
      orderBy: order,
      include: {
        soldOut: { where: { branchId } },
      },
    }),
  ]);
  const byId = new Map(all.map((c) => [c.id, c]));
  const colorOf = (id: string | null): ButtonColor => {
    const c = id ? byId.get(id) : undefined;
    return c ? ((c.color as ButtonColor | null) ?? colorOf(c.parentId)) : "neutral";
  };
  /** Ocultar una categoría oculta todo lo que tiene dentro. */
  const shown = (id: string | null): boolean => {
    const c = id ? byId.get(id) : undefined;
    return !c || (c.hasButton && shown(c.parentId));
  };
  const visible = products.filter((p) => shown(p.categoryId));
  const used = new Set<string>();
  for (const p of visible)
    for (let c = p.categoryId && byId.get(p.categoryId); c; c = c.parentId && byId.get(c.parentId))
      used.add(c.id);
  return {
    branchId,
    categories: all
      .filter((c) => used.has(c.id))
      .map((c) => ({ id: c.id, name: c.name, parentId: c.parentId, color: colorOf(c.id) })),
    products: visible.map((p) => ({
      id: p.id,
      name: p.name,
      label: `${p.name} · ${p.sku}`,
      categoryId: p.categoryId,
      color: colorOf(p.categoryId),
      soldOut: p.soldOut.length > 0,
    })),
  };
}

export type Menu = Awaited<ReturnType<typeof menuButtons>>;

/** Valores para dar de alta una copia: sin claves, ni nada archivado que ya no se puede elegir. */
export function copyProduct(
  product: ProductValues,
  { units, categories, taxes, modifierGroups }: ProductOptions,
  canPrice: boolean,
): ProductValues {
  const has = (options: { value: string }[]) => (id: string) => options.some((o) => o.value === id);
  return {
    ...product,
    name: `Copia de ${product.name}`,
    sku: "",
    barcode: "",
    unitId: has(units)(product.unitId) ? product.unitId : "",
    categoryId: has(categories)(product.categoryId) ? product.categoryId : "",
    taxIds: product.taxIds.filter(has(taxes)),
    modifierGroupIds: product.modifierGroupIds?.filter(has(modifierGroups)),
    price: canPrice ? product.price : "0.00",
    active: true,
  };
}
