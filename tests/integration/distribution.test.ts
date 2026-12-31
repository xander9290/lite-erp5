import { beforeEach, expect, test } from "vitest";
import type { Ctx } from "@/core/context";
import { db } from "@/core/db";
import { getOrder, listOrders } from "@/modules/distribution/queries";
import { deliverySchema } from "@/modules/distribution/schemas";
import * as service from "@/modules/distribution/service";
import { myMembershipId } from "@/modules/admin/queries";
import { getProductStock, listStock } from "@/modules/inventory/queries";
import { documentSchema } from "@/modules/inventory/schemas";
import * as inventory from "@/modules/inventory/service";
import { returnSchema, saleSchema } from "@/modules/sales/schemas";
import * as sales from "@/modules/sales/service";
import { newCompany } from "./helpers";

let a: Ctx;
let warehouse: string;
let customer: string;
let product: string;
let service_: string;
let counter: string;
let pickup: string;

beforeEach(async () => {
  a = await newCompany();
  const { companyId } = a;
  warehouse = (await db.warehouse.findFirstOrThrow({ where: { companyId } })).id;
  const method = async (name: string, type: "IN_STORE" | "PICKUP") =>
    (await db.shippingMethod.create({ data: { companyId, name, type } })).id;
  counter = await method("Mostrador", "IN_STORE");
  pickup = await method("Recoge", "PICKUP");
  const list = await db.priceList.create({ data: { companyId, name: "Lista" } });
  customer = (
    await db.contact.create({
      data: { companyId, name: "Cliente", isCustomer: true, priceListId: list.id },
    })
  ).id;
  const unit = await db.unit.findFirstOrThrow({ where: { companyId, name: "Pieza" } });
  const create = async (sku: string, type: "GOOD" | "SERVICE") =>
    (
      await db.product.create({
        data: { companyId, sku, name: `Prod ${sku}`, type, unitId: unit.id, price: 100 },
      })
    ).id;
  product = await create("P1", "GOOD");
  service_ = await create("S1", "SERVICE");
  await stockDocument("IN", "10");
});

async function stockDocument(type: "IN" | "ADJUST", quantity: string, confirmed = true) {
  const { id } = await inventory.saveDocument(
    a,
    null,
    documentSchema.parse({
      type,
      warehouseId: warehouse,
      toWarehouseId: "",
      reason: "Prueba",
      lines: [
        {
          productId: product,
          productLabel: "",
          quantity,
          lotCode: "",
          expiresAt: "",
          unitCost: "",
        },
      ],
    }),
  );
  await inventory.confirmDocument(a, id, confirmed);
}

async function sell(quantity = "4", shippingMethodId = pickup, productId = product) {
  const me = await myMembershipId(a);
  const { id } = await sales.saveSale(
    a,
    null,
    saleSchema.parse({
      customerId: customer,
      customerLabel: "",
      warehouseId: warehouse,
      salespersonId: me,
      attendedById: me,
      date: "2026-12-31",
      cfdiUse: "",
      shippingMethodId,
      deliveryAddressId: "",
      notes: "",
      lines: [
        {
          productId,
          productLabel: "",
          quantity,
          source: "base",
          unitPrice: "",
          discount: "",
          lotCode: "",
        },
      ],
    }),
  );
  await sales.confirmSale(a, id, true);
  return id;
}

const giveBack = async (saleId: string, quantity: string) => {
  const line = await db.saleLine.findFirstOrThrow({ where: { saleId } });
  return sales.addReturn(
    a,
    saleId,
    returnSchema.parse({
      warehouseId: warehouse,
      reason: "No lo quiso",
      quantities: { [line.id]: quantity },
    }),
  );
};

const delivery = deliverySchema.parse({ receivedBy: "Ana", deliveryNotes: "" });
const list = async (filters = {}, ctx = a) =>
  (await listOrders(ctx, { q: "", page: 1, filters } as never)).rows.map((o) => o.id);
const toPick = async () => {
  const { rows } = await listStock(a, { q: "", page: 1, filters: {} } as never);
  return rows.find((r) => r.productId === product)!;
};

test("un pedido se surte, se entrega y guarda quién y cuándo", async () => {
  const id = await sell();
  expect((await getOrder(a, id))!.stage).toBe("TO_PICK");
  await expect(service.deliverOrder(a, id, delivery)).rejects.toThrow("cambió de etapa");
  await service.pickOrder(a, id);
  await expect(service.pickOrder(a, id)).rejects.toThrow("cambió de etapa");
  await service.deliverOrder(a, id, delivery);
  const order = (await getOrder(a, id))!;
  expect(order).toMatchObject({ stage: "DELIVERED", receivedBy: "Ana", deliveryNotes: null });
  expect(order.picked).toContain("Admin");
  expect(order.delivered).toContain("Admin");
});

test("mostrador y servicios quedan entregados al confirmar y se cancelan como siempre", async () => {
  for (const id of [await sell("1", counter), await sell("1", pickup, service_)]) {
    const order = (await getOrder(a, id))!;
    expect(order).toMatchObject({ stage: "DELIVERED", needsPicking: false });
    await expect(service.undoDelivery(a, id, true)).rejects.toThrow("cambió de etapa");
    await sales.cancelSale(a, id, true);
    expect(await getOrder(a, id)).toBeNull();
  }
});

test("surtida o entregada no se cancela; deshacer regresa una etapa", async () => {
  const id = await sell();
  await service.pickOrder(a, id);
  await expect(sales.cancelSale(a, id, true)).rejects.toThrow("Deshaz primero el surtido");
  await service.deliverOrder(a, id, delivery);
  await expect(sales.cancelSale(a, id, true)).rejects.toThrow("Registra una devolución");
  await expect(service.undoDelivery(a, id)).rejects.toThrow("sin entregar");
  await service.undoDelivery(a, id, true);
  expect(await getOrder(a, id)).toMatchObject({
    stage: "PICKED",
    receivedBy: null,
    delivered: null,
  });
  await service.undoPick(a, id, true);
  await sales.cancelSale(a, id, true);
  expect((await toPick()).quantity).toBe("10 pza");
});

test("por surtir: cuenta lo vendido en el estante, sin lo devuelto ni lo surtido", async () => {
  const id = await sell("4");
  expect(await toPick()).toMatchObject({ quantity: "6 pza", toPick: "4 pza" });
  const { id: returned } = await giveBack(id, "1");
  expect((await toPick()).toPick).toBe("3 pza");
  expect((await getOrder(a, id))!.lines[0].quantity).toBe("3 pza");
  await sales.cancelReturn(a, returned, true);
  expect((await getProductStock(a, product))!.warehouses[0].toPick).toBe("4 pza");
  await expect(stockDocument("ADJUST", "10", false)).rejects.toThrow("Prod P1, 4 pza");
  await service.pickOrder(a, id);
  expect((await toPick()).toPick).toBe("");
  await stockDocument("ADJUST", "6", false);
});

test("lista: pendientes del más antiguo al más nuevo, sin lo devuelto ni otra empresa", async () => {
  const [first, second, third] = [await sell("1"), await sell("1"), await sell("1")];
  const inStore = await sell("1", counter);
  await service.pickOrder(a, second);
  await giveBack(third, "1");
  expect(await list()).toEqual([first, second]);
  expect(await list({ etapa: "surtidos" })).toEqual([second]);
  expect(await list({ etapa: "entregados" })).toEqual([inStore]);
  expect(await list({ etapa: "todos", envio: pickup })).toEqual([third, second, first]);

  const other = await newCompany();
  expect(await list({ etapa: "todos" }, other)).toEqual([]);
  expect(await getOrder(other, first)).toBeNull();
  await expect(service.pickOrder(other, first)).rejects.toThrow("cambió de etapa");
});
