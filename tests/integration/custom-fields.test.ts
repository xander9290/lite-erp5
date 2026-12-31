import { beforeEach, expect, test } from "vitest";
import type { Ctx } from "@/core/context";
import { getCustomFields } from "@/core/custom-fields";
import { db } from "@/core/db";
import { getCustomField } from "@/modules/admin/queries";
import { customFieldSchema, type CustomFieldValues } from "@/modules/admin/schemas";
import { saveCustomField } from "@/modules/admin/service";
import { getContact } from "@/modules/contacts/queries";
import { contactSchema } from "@/modules/contacts/schemas";
import { saveContact } from "@/modules/contacts/service";
import { getProduct, productOptions } from "@/modules/products/queries";
import { productSchema } from "@/modules/products/schemas";
import { saveProduct } from "@/modules/products/service";
import { newCompany } from "./helpers";

type Values = Record<string, string | boolean>;

const field = (ctx: Ctx, changes: Partial<CustomFieldValues> = {}, id: string | null = null) =>
  saveCustomField(
    ctx,
    id,
    customFieldSchema.parse({
      entity: "CONTACT",
      label: "Campo",
      type: "TEXT",
      options: [],
      required: false,
      position: "",
      active: true,
      ...changes,
    }),
  );

const contact = (ctx: Ctx, custom: Values, id: string | null = null) =>
  saveContact(
    ctx,
    id,
    contactSchema.parse({
      name: "Cliente",
      legalName: "",
      taxId: "",
      email: "",
      phone: "",
      isCustomer: true,
      isSupplier: false,
      salespersonId: "",
      priceListId: "",
      creditLimit: "0",
      paymentTermId: "",
      supplierTermId: "",
      active: true,
      custom,
      addresses: [],
      people: [],
    }),
    true,
  );

let a: Ctx;
let b: Ctx;
beforeEach(async () => {
  [a, b] = await Promise.all([newCompany(), newCompany()]);
});

test("cada tipo se valida y se guarda", async () => {
  const text = await field(a, { label: "Texto" });
  const number = await field(a, { label: "Número", type: "NUMBER" });
  const date = await field(a, { label: "Fecha", type: "DATE" });
  const bool = await field(a, { label: "Sí", type: "BOOLEAN" });
  const select = await field(a, {
    label: "Opción",
    type: "SELECT",
    options: [{ value: "A" }, { value: "B" }],
  });
  const good = {
    [text.id]: "hola",
    [number.id]: "-12.5",
    [date.id]: "2026-02-28",
    [bool.id]: true,
    [select.id]: "B",
  };
  const { id } = await contact(a, { ...good, inventado: "x" });
  expect((await getContact(a, id))!.custom).toEqual(good);

  for (const [key, bad, message] of [
    [number.id, "doce", "Número debe ser un número"],
    [date.id, "2026-02-30", "Fecha debe ser una fecha"],
    [select.id, "C", "Opción: elige una opción"],
    [text.id, "x".repeat(501), "500 caracteres"],
  ])
    await expect(contact(a, { ...good, [key]: bad })).rejects.toThrow(message);

  // Vaciar un campo opcional lo quita.
  await contact(a, { ...good, [text.id]: " " }, id);
  expect((await getContact(a, id))!.custom).not.toHaveProperty(text.id);
});

test("un campo obligatorio se exige al crear y al editar", async () => {
  const { id } = await contact(a, {});
  const required = await field(a, { label: "Zona", required: true });
  await expect(contact(a, {})).rejects.toThrow("Zona es obligatorio");
  await expect(contact(a, {}, id)).rejects.toThrow("Zona es obligatorio");
  await contact(a, { [required.id]: "Norte" }, id);
});

test("archivar un campo o quitar una opción conserva lo guardado", async () => {
  const text = await field(a, { label: "Texto" });
  const options = [{ value: "A" }, { value: "B" }];
  const select = await field(a, { label: "Opción", type: "SELECT", options });
  const { id } = await contact(a, { [text.id]: "hola", [select.id]: "A" });

  await field(a, { label: "Texto", active: false }, text.id);
  await field(a, { label: "Opción", type: "SELECT", options: [{ value: "B" }] }, select.id);
  await contact(a, { [select.id]: "A" }, id);
  expect((await getContact(a, id))!.custom).toEqual({ [text.id]: "hola", [select.id]: "A" });
  await expect(contact(a, { [select.id]: "A" })).rejects.toThrow("elige una opción");
});

test("tipo y lugar no cambian, y el orden se asigna al final", async () => {
  const first = await field(a, { label: "Uno" });
  await field(a, { label: "Dos" });
  await field(a, { label: "Cero", position: "0" });
  await field(a, { label: "Uno", type: "NUMBER", entity: "PRODUCT", position: "9" }, first.id);
  expect(await getCustomField(a, first.id)).toMatchObject({ type: "TEXT", entity: "CONTACT" });
  expect((await getCustomFields(a, "CONTACT")).map((f) => f.label)).toEqual(["Cero", "Dos", "Uno"]);
  expect(await getCustomFields(a, "PRODUCT")).toEqual([]);
});

test("valida las opciones del campo", async () => {
  await expect(async () => field(a, { type: "SELECT" })).rejects.toThrow("al menos una opción");
  await expect(async () =>
    field(a, { type: "SELECT", options: [{ value: "A" }, { value: "A " }] }),
  ).rejects.toThrow("repetidas");
});

test("los campos de una empresa no afectan a otra", async () => {
  const theirs = await field(b, { label: "Zona", required: true });
  const { id } = await contact(a, { [theirs.id]: "x" });
  expect((await getContact(a, id))!.custom).toEqual({});
  await expect(field(a, {}, theirs.id)).rejects.toThrow("no existe");
  expect(await getCustomField(a, theirs.id)).toBeNull();
});

test("también funcionan en productos", async () => {
  const brand = await field(a, { label: "Marca", entity: "PRODUCT", required: true });
  const unit = (await productOptions(a)).units[0].value;
  const save = (custom: Values) =>
    saveProduct(
      a,
      null,
      productSchema.parse({
        name: "Martillo",
        type: "GOOD",
        sku: "",
        barcode: "",
        unitId: unit,
        categoryId: "",
        isSold: true,
        isPurchased: true,
        price: "1",
        taxIds: [],
        active: true,
        custom,
      }),
    );
  await expect(save({})).rejects.toThrow("Marca es obligatorio");
  const product = await save({ [brand.id]: "Truper" });
  expect((await getProduct(a, product.id))!.custom).toEqual({ [brand.id]: "Truper" });
  const log = await db.auditLog.findFirstOrThrow({ where: { entityId: product.id } });
  expect(log.data).toMatchObject({ custom: { [brand.id]: "Truper" } });
});
