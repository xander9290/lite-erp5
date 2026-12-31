import { beforeEach, expect, test } from "vitest";
import type { Ctx } from "@/core/context";
import { db } from "@/core/db";
import { withImplied } from "@/core/permissions";
import { getContact, listContacts, paymentTermOptions } from "@/modules/contacts/queries";
import { contactSchema, type ContactValues } from "@/modules/contacts/schemas";
import { saveContact } from "@/modules/contacts/service";
import { saveCatalog } from "@/modules/products/service";
import { newCompany } from "./helpers";

const values: ContactValues = {
  name: "Ferretería Sol",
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
  addresses: [],
  people: [],
};
const address = {
  kind: "DELIVERY",
  label: "Matriz",
  street: "Calle 1",
  neighborhood: "",
  city: "",
  state: "",
  zip: "",
  country: "México",
  isPrimary: false,
};
const input = (changes: Partial<ContactValues> = {}) =>
  contactSchema.parse({ ...values, ...changes });
const list = (ctx: Ctx, q = "", filters = {}) => listContacts(ctx, { q, page: 1, filters });

let a: Ctx;
let b: Ctx;
beforeEach(async () => {
  [a, b] = await Promise.all([newCompany(), newCompany()]);
});

test("exige nombre, tipo y un RFC con formato válido", () => {
  expect(contactSchema.safeParse({ ...values, name: " " }).success).toBe(false);
  expect(contactSchema.safeParse({ ...values, isCustomer: false }).success).toBe(false);
  expect(contactSchema.safeParse({ ...values, taxId: "ABC123" }).success).toBe(false);
  expect(input({ taxId: "fso010203ab1" }).taxId).toBe("FSO010203AB1");
});

test("cada empresa nace con público en general, que no se archiva", async () => {
  const { rows } = await list(a);
  expect(rows.map((r) => r.name)).toEqual(["Público en general"]);
  await expect(saveContact(a, rows[0].id, input({ active: false }))).rejects.toThrow("activo");
});

test("el RFC no se repite en la empresa, salvo los genéricos", async () => {
  const taxId = "FSO010203AB1";
  await saveContact(a, null, input({ taxId }));
  await expect(saveContact(a, null, input({ name: "Otra", taxId }))).rejects.toThrow(
    "ya lo tiene Ferretería Sol",
  );
  await saveContact(b, null, input({ taxId }));
  await saveContact(a, null, input({ name: "Mostrador", taxId: "XAXX010101000" }));
});

test("un nombre repetido avisa y se puede confirmar", async () => {
  await saveContact(a, null, input());
  const repeated = input({ name: "FERRETERÍA SOL" });
  await expect(saveContact(a, null, repeated)).rejects.toThrow("Ya hay un contacto");
  await saveContact(a, null, repeated, true);
  await saveContact(b, null, input());
});

test("una empresa no ve ni modifica contactos ni vendedores de otra", async () => {
  const contact = await saveContact(b, null, input());
  expect(await getContact(a, contact.id)).toBeNull();
  await expect(saveContact(a, contact.id, input())).rejects.toThrow("no existe");
  const member = await db.membership.findFirstOrThrow({ where: { companyId: b.companyId } });
  await expect(saveContact(a, null, input({ salespersonId: member.id }))).rejects.toThrow(
    "vendedor",
  );
});

test("sin permiso de crédito, el crédito no cambia", async () => {
  const limited = { ...a, permissions: ["contact.write"] };
  const term = await db.paymentTerm.findFirstOrThrow({
    where: { companyId: a.companyId, name: "30 días" },
  });
  const credit = { creditLimit: "5000.50", paymentTermId: term.id };
  const contact = await saveContact(a, null, input(credit));
  await saveContact(
    limited,
    contact.id,
    input({ phone: "33 1234 5678", creditLimit: "9", paymentTermId: "" }),
  );
  expect(await getContact(a, contact.id)).toMatchObject({ phone: "+523312345678", ...credit });
  const created = await saveContact(limited, null, input({ name: "Nueva", ...credit }));
  expect(await getContact(a, created.id)).toMatchObject({ creditLimit: "0.00", paymentTermId: "" });
});

test("las direcciones se crean, actualizan y borran conservando su id", async () => {
  const { id } = await saveContact(
    a,
    null,
    input({ addresses: [address, { ...address, label: "Bodega" }] }),
  );
  const before = (await getContact(a, id))!.addresses;
  expect(before.map((x) => [x.label, x.isPrimary])).toEqual([
    ["Matriz", true],
    ["Bodega", false],
  ]);

  const kept = { ...before[1], street: "Calle 2", isPrimary: true };
  await saveContact(a, id, input({ addresses: [kept, { ...address, label: "Obra" }] }));
  const after = (await getContact(a, id))!.addresses;
  expect(after.map((x) => x.label)).toEqual(["Bodega", "Obra"]);
  expect(after[0]).toEqual(kept);

  // Una dirección ajena no se puede modificar enviando su id.
  const other = await saveContact(a, null, input({ name: "Otra" }));
  const stolen = input({ name: "Otra", addresses: [{ ...kept, street: "Robada" }] });
  await expect(saveContact(a, other.id, stolen)).rejects.toMatchObject({ code: "P2025" });
  expect((await getContact(a, id))!.addresses[0]).toEqual(kept);
  expect(
    contactSchema.safeParse({
      ...values,
      addresses: [
        { ...address, isPrimary: true },
        { ...address, isPrimary: true },
      ],
    }).success,
  ).toBe(false);
});

test("la lista busca y filtra por tipo y estado", async () => {
  await saveContact(a, null, input({ isSupplier: true, isCustomer: false }));
  await saveContact(a, null, input({ name: "Vieja", active: false }));
  const names = async (...args: [string?, object?]) =>
    (await list(a, ...args)).rows.map((r) => r.name);
  expect(await names("sol")).toEqual(["Ferretería Sol"]);
  expect(await names("", { tipo: "proveedores" })).toEqual(["Ferretería Sol"]);
  expect(await names("", { tipo: "clientes" })).toEqual(["Público en general"]);
  expect(await names("", { estado: "archivados" })).toEqual(["Vieja"]);
});

test("un permiso incluye los que necesita", () => {
  expect(withImplied(["contact.credit"]).sort()).toEqual([
    "contact.credit",
    "contact.read",
    "contact.write",
  ]);
  expect(withImplied(["company.write"])).toEqual(["company.write"]);
});

test("el plazo de pago debe ser de la empresa y estar activo", async () => {
  const b = await newCompany();
  const other = await db.paymentTerm.findFirstOrThrow({ where: { companyId: b.companyId } });
  await expect(saveContact(a, null, input({ paymentTermId: other.id }))).rejects.toThrow("plazo");
  const { id } = await saveCatalog(a, null, {
    kind: "plazos",
    values: { name: "45 días", days: 45, active: true },
  });
  const contact = await saveContact(a, null, input({ paymentTermId: id }));
  await saveCatalog(a, id, {
    kind: "plazos",
    values: { name: "45 días", days: 45, active: false },
  });
  await saveContact(a, contact.id, input({ paymentTermId: id }));
  const labels = async (current?: string) =>
    (await paymentTermOptions(a, current ? [current] : [])).map((t) => t.label);
  expect(await labels()).toEqual(["Contado", "15 días", "30 días"]);
  expect(await labels(id)).toContain("45 días");
});

test("cada dirección lleva tipo y solo una puede ser fiscal", async () => {
  const kinds = (...list: string[]) => ({
    ...values,
    addresses: list.map((kind) => ({ ...address, kind })),
  });
  expect(contactSchema.safeParse(kinds("")).success).toBe(false);
  expect(contactSchema.safeParse(kinds("OTRO")).success).toBe(false);
  expect(contactSchema.safeParse(kinds("FISCAL", "BOTH")).success).toBe(false);
  const { id } = await saveContact(a, null, contactSchema.parse(kinds("BOTH", "DELIVERY")));
  expect((await getContact(a, id))!.addresses.map((x) => x.kind)).toEqual(["BOTH", "DELIVERY"]);
});
