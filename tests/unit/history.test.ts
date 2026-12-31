import { expect, test } from "vitest";
import { history } from "@/modules/admin/history";

test("dice solo lo que cambió, con nombres en lugar de ids", () => {
  const base = {
    sku: "A",
    price: "10",
    active: true,
    categoryId: null,
    units: [{ id: "1", factor: "2" }],
  };
  const [created, same, changed] = history(
    [
      { action: "create", data: { ...base, custom: { f1: "rojo" } } },
      // Otro orden, otros ids de líneas y ceros de más no son cambios.
      {
        action: "update",
        data: { price: "10.00", units: [{ factor: "2", id: "9" }], active: true },
      },
      {
        action: "update",
        data: {
          ...base,
          price: "12",
          active: false,
          categoryId: "c1",
          units: [],
          custom: { f1: "azul" },
        },
      },
    ],
    { c1: "Bebidas", f1: "Color" },
  );
  expect(created).toEqual({ did: "Creó", changes: [] });
  expect(same).toEqual({ did: "Modificó", changes: [] });
  expect(changed.changes).toEqual([
    { label: "Precio", from: "10.00", to: "12" },
    { label: "Activo", from: "Sí", to: "No" },
    { label: "Categoría", from: "vacío", to: "Bebidas" },
    { label: "Otras unidades" },
    { label: "Color", from: "rojo", to: "azul" },
  ]);
});

test("un teléfono con cero al inicio no es un número", () => {
  const entries = ["0331234567", "331234567"].map((phone) => ({
    action: "update",
    data: { phone },
  }));
  expect(history(entries)[1].changes).toHaveLength(1);
});

test("documentos: confirmar, cerrar y avisos aceptados", () => {
  const did = (data: object) => history([{ action: "update", data }])[0];
  expect(did({ status: "CONFIRMED", accepted: ["Sin existencias."] })).toEqual({
    did: "Confirmó",
    changes: [{ label: "Avisos aceptados", to: "Sin existencias." }],
  });
  expect(did({ status: "CANCELLED" }).did).toBe("Canceló");
  expect(did({ closed: false }).did).toBe("Reabrió");
});

test("precios fijos de una lista", () => {
  const data = { productId: "p", previous: [], tiers: [{ minQuantity: "1", price: "8" }] };
  expect(history([{ action: "update", data }], { p: "Martillo" })[0].changes).toEqual([
    { label: "Precio de Martillo", from: "sin precio fijo", to: "$8 desde 1" },
  ]);
});
