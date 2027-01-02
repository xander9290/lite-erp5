import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Ctx } from "@/core/context";
import { withImplied } from "@/core/permissions";
import { db } from "@/core/db";
import { Decimal } from "@/core/money";
import { myMembershipId } from "@/modules/admin/queries";
import {
  buildCfdi,
  mergeTaxes,
  splitTotal,
  type Cfdi,
  type CfdiInput,
  header,
} from "@/modules/invoicing/cfdi";
import { paymentOf } from "@/modules/invoicing/payment-cfdi";
import {
  getSaleInvoice,
  invoiceFile,
  globalPreview,
  invoicePreview,
  listSaleInvoices,
  missingComplements,
  saleInvoices,
} from "@/modules/invoicing/sale-queries";
import {
  cancelSaleInvoice,
  discardInvoice,
  resendInvoice,
  stampGlobal,
  stampSale,
  syncCancellation,
} from "@/modules/invoicing/stamping";
import { globalPeriod } from "@/modules/invoicing/drafts";
import { taxSchema } from "@/modules/products/schemas";
import { collectSchema, paymentSchema, saleSchema } from "@/modules/sales/schemas";
import { getSale, listSales } from "@/modules/sales/queries";
import * as sales from "@/modules/sales/service";
import { newCompany } from "./helpers";

const FORM = { cfdiUse: "G03", paymentForm: "03" };
const TOKEN = "token-de-mentira";
const ENVELOPE = (state: string, cancellation = "") =>
  `<s:Envelope><a:Estado>${state}</a:Estado><a:EstatusCancelacion>${cancellation}</a:EstatusCancelacion></s:Envelope>`;

let a: Ctx;
let rfc: string;
let me: string;
let list: string;
let counter: string;
let customer: string;
let product: string;

/** Lo que contestan SW y el SAT; cada prueba cambia lo que necesita. */
let stampReply: (customId: string) => Response;
let cancelReply: (uuid: string) => Response;
let satReply: () => Response;
let calls: { url: string; body: string; customId: string }[];

const uuidOf = (n: number) => `AAAAAAAA-0000-4000-8000-${String(n).padStart(12, "0")}`;
const stamped = (n: number) =>
  Response.json({
    status: "success",
    data: { uuid: uuidOf(n).toLowerCase(), cfdi: "<cfdi/>", selloCFDI: "SELLO12345678" },
  });
const received = (code: string) => (uuid: string) =>
  Response.json({ status: "success", data: { uuid: { [uuid]: code }, acuse: "<Acuse/>" } });

beforeEach(async () => {
  calls = [];
  let n = 0;
  const known = new Map<string, number>();
  // Como SW: el mismo customid devuelve el mismo timbre.
  stampReply = (customId) => {
    if (!known.has(customId)) known.set(customId, ++n);
    return stamped(known.get(customId)!);
  };
  cancelReply = received("201");
  satReply = () => new Response(ENVELOPE("Vigente", "En proceso"));
  vi.stubEnv("SW_SAPIEN_ENV", "test");
  vi.stubEnv("SW_SAPIEN_TOKEN", TOKEN);
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const customId = new Headers(init.headers).get("customid") ?? "";
    calls.push({ url, body: String(init.body ?? ""), customId });
    if (url.endsWith(".svc")) return satReply();
    if (url.includes("/cancel/")) return cancelReply(url.split("/")[6]);
    return stampReply(customId);
  });

  a = await newCompany();
  const { companyId } = a;
  me = await myMembershipId(a);
  // Único entre empresas.
  rfc = `EKU${randomUUID().slice(0, 9).replace("-", "0").toUpperCase()}`;
  await db.company.update({
    where: { id: companyId },
    data: {
      taxId: rfc,
      legalName: "Escuela Kemper",
      taxRegime: "601",
      fiscalZip: "42501",
    },
  });
  counter = (
    await db.shippingMethod.create({
      data: { companyId: a.companyId, name: "Mostrador", type: "IN_STORE" },
    })
  ).id;
  list = (await db.priceList.create({ data: { companyId, name: "Mayoreo", discount: 10 } })).id;
  customer = (
    await db.contact.create({
      data: {
        companyId,
        name: "Cliente",
        legalName: "Universidad Robótica",
        taxId: "URE180429TM6",
        taxRegime: "601",
        isCustomer: true,
        creditLimit: 100000,
        priceListId: list,
        addresses: {
          create: {
            position: 0,
            country: "México",
            label: "Fiscal",
            street: "Uno",
            zip: "86991",
            kind: "FISCAL",
          },
        },
      },
    })
  ).id;
  const unit = await db.unit.findFirstOrThrow({ where: { companyId, name: "Servicio" } });
  const tax = await db.tax.findFirstOrThrow({ where: { companyId, isDefault: true } });
  product = (
    await db.product.create({
      data: {
        companyId,
        sku: "S1",
        name: "Servicio | uno",
        type: "SERVICE",
        unitId: unit.id,
        price: 100,
        satCode: "81112100",
      },
    })
  ).id;
  await db.productTax.create({ data: { companyId, productId: product, taxId: tax.id } });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

/** Venta confirmada de 3 servicios de $90: $270 más $43.20 de IVA. */
async function sell({ paid = false, cfdiUse = "" } = {}) {
  const { id } = await sales.saveSale(
    a,
    null,
    saleSchema.parse({
      customerId: customer,
      customerLabel: "",
      warehouseId: (await db.warehouse.findFirstOrThrow({ where: { companyId: a.companyId } })).id,
      salespersonId: me,
      attendedById: me,
      date: "2026-12-29",
      cfdiUse,
      shippingMethodId: counter,
      deliveryAddressId: "",
      notes: "",
      lines: [
        {
          productId: product,
          productLabel: "",
          quantity: "3",
          source: list,
          unitPrice: "",
          discount: "",
          lotCode: "",
        },
      ],
    }),
  );
  await sales.confirmSale(a, id, true);
  if (paid) {
    const { total } = await db.sale.findUniqueOrThrow({ where: { id } });
    const payment = {
      amount: total.toFixed(2),
      date: "2026-12-29",
      method: "OTHER",
      reference: "",
    };
    await sales.addPayment(a, id, paymentSchema.parse(payment), false);
  }
  return id;
}
const collect = (saleId: string, amount: string, method = "TRANSFER", date = "2026-12-29") =>
  sales.addPayment(
    a,
    saleId,
    paymentSchema.parse({ amount, date, method, reference: "REF | 1" }),
    false,
  );
async function giveBack(saleId: string, quantity: string) {
  const line = await db.saleLine.findFirstOrThrow({ where: { saleId } });
  const { warehouseId } = await db.sale.findUniqueOrThrow({ where: { id: saleId } });
  return sales.addReturn(a, saleId, {
    warehouseId,
    reason: "Prueba",
    quantities: { [line.id]: quantity },
  });
}
const complement = (paymentId: string, replacesId: string | null = null) =>
  stampSale(a, { kind: "PAYMENT", paymentId, replacesId }, { cfdiUse: "", paymentForm: "03" });
const credit = (saleId: string, returnId: string, paymentForm = "15") =>
  stampSale(
    a,
    { kind: "CREDIT", saleId, returnId, replacesId: null },
    { cfdiUse: "", paymentForm },
  );
/** Una venta al público en general. */
const anonymous = () => db.contact.update({ where: { id: customer }, data: { taxId: null } });
const DAY = { periodicity: "01" as const, day: "2026-12-29" };
const last = () => JSON.parse(calls.at(-1)!.body) as Cfdi;
const stamp = (saleId: string, replacesId: string | null = null, form = FORM) =>
  stampSale(a, { kind: "SALE", saleId, replacesId }, form);
const read = (id: string) => db.saleInvoice.findUniqueOrThrow({ where: { id } });
const reason = (cancelReason: string) => ({ cancelReason, cancelNote: "Prueba" });
const age = (id: string, field: "sentAt" | "cancelSentAt", hours: number) =>
  db.saleInvoice.update({
    where: { id },
    data: { [field]: new Date(Date.now() - hours * 3_600_000) },
  });

test("timbra una venta por cobrar en parcialidades, sin cambiar su saldo", async () => {
  const saleId = await sell();
  const before = await db.sale.findUniqueOrThrow({ where: { id: saleId } });
  const { id } = await stamp(saleId);
  const invoice = await read(id);
  expect(invoice).toMatchObject({
    status: "STAMPED",
    uuid: uuidOf(1),
    xml: "<cfdi/>",
    environment: "test",
  });
  expect(invoice.folio).toMatch(/\bFAC\/00001$/);
  const cfdi = JSON.parse(calls[0].body) as Cfdi;
  expect(calls[0].body).toBe(invoice.payload);
  expect(cfdi).toMatchObject({
    MetodoPago: "PPD",
    FormaPago: "99",
    SubTotal: "270.00",
    Total: "313.20",
    LugarExpedicion: "42501",
    Emisor: { Rfc: rfc, Nombre: "ESCUELA KEMPER" },
    Receptor: { Nombre: "UNIVERSIDAD ROBÓTICA", DomicilioFiscalReceptor: "86991" },
    Conceptos: [{ Descripcion: "Servicio uno", ClaveUnidad: "E48", ObjetoImp: "02" }],
    Impuestos: {
      Traslados: [{ Base: "270.00", Impuesto: "002", TasaOCuota: "0.160000", Importe: "43.20" }],
      TotalImpuestosTrasladados: "43.20",
    },
  });
  expect((await db.sale.findUniqueOrThrow({ where: { id: saleId } })).balance).toEqual(
    before.balance,
  );
  await expect(stamp(saleId)).rejects.toThrow("Ya existe");
  await expect(sales.cancelSale(a, saleId, true)).rejects.toThrow("Cancela primero");
});

test("la factura se expide en la sucursal de la venta", async () => {
  const saleId = await sell();
  await db.branch.update({ where: { id: a.branchId }, data: { zip: "44100" } });
  await stamp(saleId);
  expect(last().LugarExpedicion).toBe("44100");
});

test("con varios cobros propone la forma que suma más", async () => {
  const saleId = await sell();
  const { total } = await db.sale.findUniqueOrThrow({ where: { id: saleId } });
  const part = total.times(0.3).toFixed(2);
  await collect(saleId, part, "DEBIT_CARD");
  await collect(saleId, part, "DEBIT_CARD");
  await collect(saleId, total.minus(part).minus(part).toFixed(2), "CREDIT_CARD");
  expect(await invoicePreview(a, { kind: "SALE", saleId, replacesId: null })).toMatchObject({
    owed: false,
    values: { paymentForm: "28" },
  });
});

test("una venta cobrada va en una exhibición y pide la forma de pago", async () => {
  const saleId = await sell({ paid: true });
  expect(await invoicePreview(a, { kind: "SALE", saleId, replacesId: null })).toMatchObject({
    owed: false,
    missing: [],
    values: { paymentForm: "" },
  });
  await expect(stamp(saleId, null, { ...FORM, paymentForm: "" })).rejects.toThrow("forma de pago");
  await stamp(saleId, null, { ...FORM, paymentForm: "28" });
  expect(JSON.parse(calls[0].body)).toMatchObject({ MetodoPago: "PUE", FormaPago: "28" });
});

test("dice todo lo que falta antes de enviar", async () => {
  const saleId = await sell();
  const { companyId } = a;
  await db.company.update({ where: { id: companyId }, data: { legalName: null } });
  await db.contact.update({ where: { id: customer }, data: { taxRegime: null } });
  await db.product.update({ where: { id: product }, data: { satCode: null } });
  await db.tax.updateMany({ where: { companyId }, data: { satTax: null } });
  expect((await invoicePreview(a, { kind: "SALE", saleId, replacesId: null }))?.missing).toEqual([
    "Empresa: razón social",
    "Cliente: régimen fiscal",
    "Producto Servicio uno: clave SAT",
    "Impuesto IVA 16 %: qué impuesto es para el SAT",
  ]);
  await expect(stamp(saleId)).rejects.toThrow("Falta Empresa: razón social; Cliente");
  expect(calls).toHaveLength(0);
  expect(await db.saleInvoice.count({ where: { companyId } })).toBe(0);
});

test("no factura al RFC genérico ni una venta devuelta, en borrador o ajena", async () => {
  const saleId = await sell();
  await giveBack(saleId, "3");
  await expect(stamp(saleId)).rejects.toThrow("se devolvió completa");
  const second = await sell();
  await db.contact.update({ where: { id: customer }, data: { taxId: "XAXX010101000" } });
  await expect(stamp(second)).rejects.toThrow("factura global");
  await db.sale.update({ where: { id: saleId }, data: { status: "DRAFT" } });
  await expect(stamp(saleId)).rejects.toThrow("no está confirmada");
  const other = await newCompany();
  await expect(stampSale(other, { kind: "SALE", saleId, replacesId: null }, FORM)).rejects.toThrow(
    "no está confirmada",
  );
  expect(calls).toHaveLength(0);
});

test("sin respuesta repite el mismo envío y no timbra dos veces", async () => {
  const saleId = await sell();
  const answer = stampReply;
  // Se timbró, pero la respuesta se perdió.
  stampReply = (customId) => {
    answer(customId);
    throw new Error("sin red");
  };
  const { id } = await stamp(saleId);
  expect(await read(id)).toMatchObject({ status: "PENDING", uuid: null });
  await expect(stamp(saleId)).rejects.toThrow("no se sabe si se timbró");
  await expect(sales.cancelSale(a, saleId, true)).rejects.toThrow("Cancela primero");

  stampReply = () =>
    Response.json(
      { status: "error", message: "307. Timbre duplicado", data: { uuid: uuidOf(1) } },
      { status: 400 },
    );
  await resendInvoice(a, id);
  expect(calls[1]).toEqual(calls[0]);
  expect(await read(id)).toMatchObject({ status: "STAMPED", uuid: uuidOf(1), xml: null });
});

test("pasadas 70 horas no repite el envío: se descarta con aviso", async () => {
  const saleId = await sell();
  stampReply = () => new Response("error", { status: 502 });
  const { id } = await stamp(saleId);
  await expect(discardInvoice(a, id, true)).rejects.toThrow("Todavía puedes repetir");
  await age(id, "sentAt", 71);
  await expect(resendInvoice(a, id)).rejects.toThrow("70 horas");
  await expect(discardInvoice(a, id)).rejects.toThrow("portal de SW");
  await discardInvoice(a, id, true);
  expect((await read(id)).status).toBe("REJECTED");
  expect(calls).toHaveLength(1);
});

test("un rechazo se corrige sobre el mismo folio y no bloquea la venta", async () => {
  const saleId = await sell();
  const answer = stampReply;
  stampReply = () =>
    Response.json(
      { status: "error", message: "CFDI40147", messageDetail: `Código postal ${TOKEN}` },
      { status: 400 },
    );
  await expect(stamp(saleId)).rejects.toThrow("No se timbró. CFDI40147 Código postal …");
  const rejected = await db.saleInvoice.findFirstOrThrow({ where: { saleId } });
  expect(rejected.status).toBe("REJECTED");
  stampReply = answer;
  const { id } = await stamp(saleId);
  expect(id).toBe(rejected.id);
  const again = await read(id);
  expect(again).toMatchObject({ status: "STAMPED", folio: rejected.folio });
  expect(again.customId).not.toBe(rejected.customId);
});

test("un token rechazado no descarta un envío que pudo timbrarse", async () => {
  const saleId = await sell();
  stampReply = () => new Response("", { status: 500 });
  const { id } = await stamp(saleId);
  stampReply = () => Response.json({ status: "error", message: "no" }, { status: 401 });
  await expect(resendInvoice(a, id)).rejects.toThrow("rechazó el token");
  stampReply = () =>
    Response.json(
      { status: "error", message: "AU2001 - El usuario no tiene saldo en timbres." },
      { status: 401 },
    );
  await expect(resendInvoice(a, id)).rejects.toThrow("se quedó sin timbres");
  stampReply = () =>
    Response.json(
      { status: "error", message: "S2000 - El saldo del cliente se ha agotado" },
      { status: 401 },
    );
  await expect(resendInvoice(a, id)).rejects.toThrow("se quedó sin timbres");
  expect((await read(id)).status).toBe("PENDING");
  vi.stubEnv("SW_SAPIEN_ENV", "production");
  await expect(resendInvoice(a, id)).rejects.toThrow("ambiente de pruebas");
  vi.stubEnv("SW_SAPIEN_ENV", "test");
  vi.stubEnv("SW_SAPIEN_TOKEN", "");
  await expect(resendInvoice(a, id)).rejects.toThrow("SW_SAPIEN_TOKEN");
});

test("dos personas a la vez hacen una sola factura", async () => {
  const saleId = await sell();
  const results = await Promise.allSettled([stamp(saleId), stamp(saleId)]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(await db.saleInvoice.count({ where: { saleId } })).toBe(1);
});

test("solo se cancela cuando el SAT lo confirma", async () => {
  const saleId = await sell();
  const { id } = await stamp(saleId);
  await expect(cancelSaleInvoice(a, id, reason("01"))).rejects.toThrow("primero timbra");
  await cancelSaleInvoice(a, id, reason("02"));
  expect(calls[1].url).toContain(`/cfdi33/cancel/${rfc}/${uuidOf(1)}/02`);
  expect(calls[2].body).toContain(
    `?re=${rfc}&rr=URE180429TM6&tt=313.20&id=${uuidOf(1)}&fe=12345678`,
  );
  expect(await read(id)).toMatchObject({ status: "CANCELLING", receipt: "<Acuse/>" });
  expect((await read(id)).message).toContain("En espera del cliente");
  await expect(sales.cancelSale(a, saleId, true)).rejects.toThrow("Cancela primero");

  satReply = () => new Response(ENVELOPE("Cancelado", "Cancelado con aceptación"));
  await syncCancellation(a, id);
  // La solicitud no se envía otra vez.
  expect(calls.filter((c) => c.url.includes("/cancel/"))).toHaveLength(1);
  expect((await read(id)).status).toBe("CANCELLED");
  const { id: next } = await stamp(saleId);
  expect((await read(next)).folio).toMatch(/\bFAC\/00002$/);
});

test("si el SAT o el cliente rechazan la cancelación, sigue vigente", async () => {
  const { id } = await stamp(await sell());
  cancelReply = received("204");
  await cancelSaleInvoice(a, id, reason("02"));
  expect((await read(id)).status).toBe("STAMPED");
  expect((await read(id)).message).toContain("204");

  cancelReply = received("201");
  satReply = () => new Response(ENVELOPE("Vigente", "Solicitud rechazada"));
  await cancelSaleInvoice(a, id, reason("02"));
  // Recién pedida, esa respuesta puede ser de la solicitud anterior.
  expect((await read(id)).status).toBe("CANCELLING");
  await age(id, "cancelSentAt", 1);
  await syncCancellation(a, id);
  expect((await read(id)).status).toBe("STAMPED");
  expect((await read(id)).message).toContain("El cliente rechazó");
});

test("si se pierde la respuesta al cancelar, vuelve a pedirlo", async () => {
  const { id } = await stamp(await sell());
  cancelReply = () => new Response("", { status: 503 });
  await cancelSaleInvoice(a, id, reason("03"));
  expect(await read(id)).toMatchObject({ status: "CANCELLING", cancelSentAt: null });
  cancelReply = received("202");
  satReply = () => new Response(ENVELOPE("Cancelado"));
  await syncCancellation(a, id);
  expect((await read(id)).status).toBe("CANCELLED");
});

test("sustituir timbra la nueva relacionada y cancela la anterior con motivo 01", async () => {
  const saleId = await sell();
  const { id: old } = await stamp(saleId);
  const { id: next } = await stamp(saleId, old);
  expect(JSON.parse(calls[1].body).CfdiRelacionados).toEqual([
    { TipoRelacion: "04", CfdiRelacionado: [{ UUID: uuidOf(1) }] },
  ]);
  expect((await getSaleInvoice(a, old))?.replacement).toMatchObject({ id: next, stamped: true });
  await expect(cancelSaleInvoice(a, old, reason("02"))).rejects.toThrow("el motivo es el 01");
  await expect(stamp(saleId, old)).rejects.toThrow("Ya existe");
  await cancelSaleInvoice(a, old, reason("01"));
  expect(calls[2].url).toContain(`/${uuidOf(1)}/01/${uuidOf(2)}`);
  await expect(cancelSaleInvoice(a, next, reason("02"))).rejects.toThrow("Espera a que el SAT");
});

const line = (taxes: CfdiInput["lines"][number]["taxes"], subtotal = 90) => ({
  name: "P",
  sku: "P",
  satCode: "01010101",
  unit: "Pieza",
  unitSatCode: "H87",
  symbol: "pza",
  quantity: new Decimal(1),
  unitPrice: new Decimal(100),
  subtotal: new Decimal(subtotal),
  taxes,
});
const tax = (satTax: "IVA" | "ISR" | "IEPS" | "IVA_EXEMPT", rate: string, amount: string) => ({
  name: satTax,
  satTax,
  withholding: amount.startsWith("-"),
  rate: new Decimal(rate),
  amount: new Decimal(amount),
});
const cfdi = (lines: CfdiInput["lines"], total: string) =>
  buildCfdi({
    folio: "A-B-FAC-00001",
    issuedAt: "2026-12-30T10:00:00",
    owed: false,
    paymentForm: "01",
    cfdiUse: "G03",
    total: new Decimal(total),
    company: { taxId: "R", legalName: "E", taxRegime: "601", fiscalZip: "06000" },
    customer: { taxId: "C", name: "C", taxRegime: "601", fiscalZip: "06000" },
    lines,
  });

test("arma descuentos, retenciones y exentos", () => {
  const result = cfdi(
    [
      line([tax("IVA", "16", "14.40"), tax("ISR", "10", "-9.00")]),
      line([tax("IVA_EXEMPT", "0", "0")]),
      line([]),
    ],
    "275.40",
  );
  expect(result.missing).toEqual([]);
  expect(header("FAC/00001", "")).toMatchObject({ Serie: "FAC", Folio: "00001" });
  // Una rechazada de antes se timbra con su mismo folio.
  expect(result.cfdi).toMatchObject({ Serie: "A-B-FAC", Folio: "00001", Descuento: "30.00" });
  expect(result.cfdi.Conceptos.map((c) => c.ObjetoImp)).toEqual(["02", "02", "01"]);
  expect(result.cfdi.Impuestos).toEqual({
    Retenciones: [{ Impuesto: "001", Importe: "9.00" }],
    TotalImpuestosRetenidos: "9.00",
    Traslados: [
      {
        Base: "90.00",
        Impuesto: "002",
        TipoFactor: "Tasa",
        TasaOCuota: "0.160000",
        Importe: "14.40",
      },
      { Base: "90.00", Impuesto: "002", TipoFactor: "Exento" },
    ],
    TotalImpuestosTrasladados: "14.40",
  });
  const exempt = cfdi([line([tax("IVA_EXEMPT", "0", "0")])], "90").cfdi.Impuestos;
  expect(exempt).not.toHaveProperty("TotalImpuestosTrasladados");
});

test("no arma un comprobante que no cuadra con la venta", () => {
  expect(cfdi([line([tax("IVA", "8", "14.40")])], "104.40").missing[0]).toContain("ya no coincide");
  expect(cfdi([line([])], "91").missing[0]).toContain("total de la venta");
  expect(cfdi([line([], 0)], "0").missing[0]).toContain("mayor que cero");
  const both = [line([tax("IEPS", "8", "7.20"), tax("IVA", "16", "14.40")])];
  expect(cfdi(both, "111.60").missing[0]).toContain("sobre el IEPS");
  const values = { name: "x", rate: "16", kind: "TRANSFER", isDefault: false, active: true };
  expect(taxSchema.safeParse({ ...values, satTax: "IVA_EXEMPT" }).success).toBe(false);
});

test("sin ver Facturación, un vendedor solo abre las facturas de su sucursal", async () => {
  const saleId = await sell();
  const { id } = await stamp(saleId);
  const paid = await collect(saleId, "100");
  const { id: receipt } = await complement(paid.id);
  const seller = { ...a, permissions: ["sale.read"] };
  const away = { ...seller, branchId: "otra", branchIds: ["otra"] };
  expect(await getSaleInvoice(seller, id)).not.toBeNull();
  expect(await invoiceFile(seller, id, false)).not.toBeNull();
  // El complemento puede pagar ventas de otras sucursales.
  expect(await getSaleInvoice(seller, receipt)).toBeNull();
  const { invoice } = (await saleInvoices(seller, saleId)).payment(paid.id);
  expect(invoice).toMatchObject({ href: undefined, label: expect.stringContaining("CPG") });
  expect(await getSaleInvoice(away, id)).toBeNull();
  expect(await invoiceFile(away, id, false)).toBeNull();

  const clerk = { ...away, permissions: withImplied(["sale.collect"]) };
  expect(clerk.permissions).toContain("saleInvoice.read");
  expect(await getSaleInvoice(clerk, id)).not.toBeNull();
  expect(await getSaleInvoice(clerk, receipt)).not.toBeNull();
});

test("cada cobro de una factura a crédito lleva su complemento, en orden", async () => {
  const saleId = await sell();
  const before = await collect(saleId, "100");
  await expect(complement(before.id)).rejects.toThrow("no cubre facturas a crédito");
  const { id: invoice } = await stamp(saleId);
  const next = await collect(saleId, "213.20");
  await expect(complement(next.id)).rejects.toThrow(`Timbrar antes el complemento de`);
  const docs = await saleInvoices(a, saleId);
  expect(docs.payment(next.id)).toMatchObject({
    invoice: undefined,
    stampHref: `/cobros/${next.id}/complemento`,
  });

  const { id: first } = await complement(before.id);
  expect(await read(first)).toMatchObject({ kind: "PAYMENT", status: "STAMPED" });
  expect(last()).toMatchObject({
    TipoDeComprobante: "P",
    Moneda: "XXX",
    Total: "0",
    Receptor: { UsoCFDI: "CP01" },
  });
  expect(last()).not.toHaveProperty("MetodoPago");
  const listed = await listSaleInvoices(a, { q: "", page: 1, filters: {} });
  expect(listed.rows.map((i) => [i.kind, i.method])).toEqual([
    ["PAYMENT", undefined],
    ["SALE", "PPD"],
  ]);
  expect(paymentOf(last())).toMatchObject({
    FormaDePagoP: "03",
    Monto: "100.00",
    NumOperacion: "REF 1",
    DoctoRelacionado: [
      {
        IdDocumento: uuidOf(1),
        NumParcialidad: "1",
        ImpSaldoAnt: "313.20",
        ImpPagado: "100.00",
        ImpSaldoInsoluto: "213.20",
        ImpuestosDR: {
          TrasladosDR: [{ BaseDR: "86.206897", TasaOCuotaDR: "0.160000", ImporteDR: "13.793104" }],
        },
      },
    ],
  });
  const { id: second } = await complement(next.id);
  expect(paymentOf(last())!.DoctoRelacionado[0]).toMatchObject({
    NumParcialidad: "2",
    ImpSaldoAnt: "213.20",
    ImpSaldoInsoluto: "0.00",
  });
  expect(last().Complemento!.Any[0]["Pago20:Pagos"]!.Totales).toEqual({
    TotalTrasladosBaseIVA16: "183.79",
    TotalTrasladosImpuestoIVA16: "29.41",
    MontoTotalPagos: "213.20",
  });
  await expect(complement(next.id)).rejects.toThrow("Ya existe");
  await expect(sales.cancelPayment(a, next.id, true)).rejects.toThrow("Cancela primero");
  await expect(cancelSaleInvoice(a, invoice, reason("02"))).rejects.toThrow("depende de esta");
  await expect(stamp(saleId, invoice)).rejects.toThrow("depende de esta");

  // Uno con errores se sustituye con la misma parcialidad y el mismo saldo.
  const { id: fixed } = await complement(before.id, first);
  expect(last().CfdiRelacionados).toEqual([
    { TipoRelacion: "04", CfdiRelacionado: [{ UUID: uuidOf(2) }] },
  ]);
  expect(paymentOf(last())!.DoctoRelacionado[0]).toMatchObject({
    NumParcialidad: "1",
    ImpSaldoAnt: "313.20",
  });
  satReply = () => new Response(ENVELOPE("Cancelado"));
  await cancelSaleInvoice(a, first, reason("01"));
  expect((await read(first)).status).toBe("CANCELLED");
  // Cancelado su complemento, el cobro ya se puede anular.
  await cancelSaleInvoice(a, second, reason("03"));
  await sales.cancelPayment(a, next.id, true);
  expect((await read(fixed)).status).toBe("STAMPED");
});

test("un cobro de varias facturas lleva un solo complemento", async () => {
  const [one, two, plain] = [await sell(), await sell(), await sell()];
  await stamp(one);
  await stamp(two);
  const paid = await sales.collectPayment(
    a,
    customer,
    collectSchema.parse({
      amount: "513.20",
      date: "2026-12-29",
      method: "TRANSFER",
      reference: "",
      amounts: { [one]: "313.20", [two]: "100", [plain]: "100" },
    }),
  );
  expect((await missingComplements(a)).has(paid.id)).toBe(true);
  const { id } = await complement(paid.id);
  expect(await read(id)).toMatchObject({ status: "STAMPED", saleId: null, paymentId: paid.id });
  const node = paymentOf(last())!;
  // La venta sin factura no entra.
  expect(node).toMatchObject({
    Monto: "413.20",
    DoctoRelacionado: [
      { IdDocumento: uuidOf(1), ImpSaldoAnt: "313.20", ImpPagado: "313.20", NumParcialidad: "1" },
      { IdDocumento: uuidOf(2), ImpSaldoAnt: "313.20", ImpSaldoInsoluto: "213.20" },
    ],
  });
  const [total] = node.ImpuestosP!.TrasladosP!;
  const parts = node.DoctoRelacionado.map((d) => d.ImpuestosDR!.TrasladosDR![0]);
  expect(total.BaseP).toBe(parts.reduce((sum, t) => sum.plus(t.BaseDR), new Decimal(0)).toFixed(6));
  expect(last().Complemento!.Any[0]["Pago20:Pagos"]!.Totales.MontoTotalPagos).toBe("413.20");
  expect((await missingComplements(a)).has(paid.id)).toBe(false);
  await expect(complement(paid.id)).rejects.toThrow("Ya existe");
  await expect(sales.cancelPayment(a, paid.id, true)).rejects.toThrow("Cancela primero");
  for (const saleId of [one, two]) {
    const [main] = await db.saleInvoice.findMany({ where: { saleId } });
    await expect(cancelSaleInvoice(a, main.id, reason("02"))).rejects.toThrow("depende de esta");
    expect((await saleInvoices(a, saleId)).payment(paid.id).invoice).toBeDefined();
  }

  // Facturada después, la tercera lleva el suyo aparte.
  const { id: late } = await stamp(plain);
  expect((await missingComplements(a)).has(paid.id)).toBe(true);
  await complement(paid.id);
  expect(paymentOf(last())).toMatchObject({
    Monto: "100.00",
    DoctoRelacionado: [{ ImpSaldoAnt: "313.20", ImpSaldoInsoluto: "213.20" }],
  });
  await expect(cancelSaleInvoice(a, late, reason("02"))).rejects.toThrow("depende de esta");

  // Sustituir el primero repite sus dos facturas.
  await complement(paid.id, id);
  expect(paymentOf(last())!.DoctoRelacionado.map((d) => d.NumParcialidad)).toEqual(["1", "1"]);
  await expect(complement(paid.id, id)).rejects.toThrow("Ya existe");
});

test("un cobro de otro día va a las 12 y uno futuro no se timbra", async () => {
  const saleId = await sell();
  await stamp(saleId);
  const old = await collect(saleId, "10", "CASH", "2026-12-01");
  await complement(old.id);
  expect(paymentOf(last())!.FechaPago).toBe("2026-12-01T12:00:00");
  const future = await collect(saleId, "10", "CASH", "2100-01-01");
  await expect(complement(future.id)).rejects.toThrow("no sea futura");
});

test("una venta de contado no lleva complemento", async () => {
  const saleId = await sell({ paid: true });
  await stamp(saleId, null, { ...FORM, paymentForm: "04" });
  const { id } = await db.payment.findFirstOrThrow({ where: { lines: { some: { saleId } } } });
  await expect(complement(id)).rejects.toThrow("no necesita complemento");
  expect((await saleInvoices(a, saleId)).payment(id).stampHref).toBeUndefined();
});

test("una devolución de una venta facturada lleva nota de crédito", async () => {
  const saleId = await sell();
  await stamp(saleId);
  const back = await giveBack(saleId, "1");
  expect(
    await invoicePreview(a, { kind: "CREDIT", saleId, returnId: back.id, replacesId: null }),
  ).toMatchObject({ missing: [], values: { paymentForm: "15" } });
  const paid = await collect(saleId, "50");
  // La devolución fue antes: el saldo del complemento la descuenta.
  await expect(complement(paid.id)).rejects.toThrow("Timbrar antes la nota de crédito");
  const { id } = await credit(saleId, back.id);
  expect(last()).toMatchObject({
    TipoDeComprobante: "E",
    MetodoPago: "PUE",
    FormaPago: "15",
    Total: "104.40",
    CfdiRelacionados: [{ TipoRelacion: "03", CfdiRelacionado: [{ UUID: uuidOf(1) }] }],
    Receptor: { UsoCFDI: "G02" },
    Conceptos: [{ Cantidad: "1", ValorUnitario: "90", Importe: "90.00" }],
    Impuestos: { TotalImpuestosTrasladados: "14.40" },
  });
  await complement(paid.id);
  expect(paymentOf(last())!.DoctoRelacionado[0]).toMatchObject({
    NumParcialidad: "1",
    ImpSaldoAnt: "208.80",
    ImpSaldoInsoluto: "158.80",
  });
  await expect(sales.cancelReturn(a, back.id, true)).rejects.toThrow("Cancela primero");
  satReply = () => new Response(ENVELOPE("Cancelado"));
  await cancelSaleInvoice(a, id, reason("02"));
  await sales.cancelReturn(a, back.id, true);
});

test("la nota no se timbra si la factura es de otro RFC", async () => {
  const saleId = await sell();
  await stamp(saleId);
  const back = await giveBack(saleId, "1");
  await db.contact.update({ where: { id: customer }, data: { taxId: "AAA010101AAA" } });
  await expect(credit(saleId, back.id)).rejects.toThrow("el mismo RFC");
});

test("al facturar se propone el uso que pidió en la venta", async () => {
  const proposed = async (saleId: string, replacesId: string | null = null) =>
    (await invoicePreview(a, { kind: "SALE", saleId, replacesId }))!.values.cfdiUse;
  await db.contact.update({ where: { id: customer }, data: { cfdiUse: "G03" } });
  expect(await proposed(await sell())).toBe("G03");
  const saleId = await sell({ cfdiUse: "I04" });
  expect((await getSale(a, saleId))!.cfdiUse).toMatch(/^I04 · /);
  expect(await proposed(saleId)).toBe("I04");
  // Una sustitución repite el que se timbró.
  const { id } = await stamp(saleId, null, { ...FORM, cfdiUse: "G01" });
  expect(await proposed(saleId, id)).toBe("G01");
  await expect(sell({ cfdiUse: "X99" })).rejects.toThrow("Elige un uso");

  await anonymous();
  const open = await sell({ cfdiUse: "I04" });
  expect((await db.sale.findUniqueOrThrow({ where: { id: open } })).cfdiUse).toBeNull();
});

test("la venta dice en qué va su factura y el filtro junta las que faltan", async () => {
  const label = async (id: string) => {
    const { rows } = await listSales(a, { q: "", page: 1, filters: {} });
    const row = rows.find((s) => s.id === id)!;
    expect((await getSale(a, id))!.invoice).toEqual(row.invoice);
    return row.invoice?.label;
  };
  const pending = async () =>
    (await listSales(a, { q: "", page: 1, filters: { estado: "por-facturar" } })).rows.map(
      (s) => s.id,
    );
  const saleId = await sell();
  expect(await label(saleId)).toBe("Por facturar");
  expect(await pending()).toEqual([saleId]);

  const reply = stampReply;
  stampReply = () => Response.json({ status: "error", message: "CFDI40100" }, { status: 400 });
  await expect(stamp(saleId)).rejects.toThrow("No se timbró");
  const { id } = await db.saleInvoice.findFirstOrThrow({ where: { saleId } });
  expect(await label(saleId)).toBe("Rechazada");
  expect(await pending()).toEqual([saleId]);

  stampReply = () => new Response("", { status: 500 });
  await stamp(saleId);
  const { folio } = await read(id);
  expect(await label(saleId)).toBe(`${folio}: sin respuesta`);
  expect(await pending()).toEqual([]);

  stampReply = reply;
  await resendInvoice(a, id);
  expect(await label(saleId)).toBe(folio);
  await cancelSaleInvoice(a, id, reason("02"));
  expect(await label(saleId)).toBe(`${folio}: cancelación en proceso`);
  await db.saleInvoice.update({ where: { id }, data: { status: "CANCELLED" } });
  expect(await label(saleId)).toBe("Por facturar");

  // Devuelta en parte todavía se factura; completa, ya no.
  await giveBack(saleId, "1");
  expect(await pending()).toEqual([saleId]);
  await giveBack(saleId, "2");
  expect(await label(saleId)).toBeUndefined();
  expect(await pending()).toEqual([]);

  await anonymous();
  const open = await sell({ paid: true });
  expect(await label(open)).toBe("Va en la global");
  expect(await pending()).toEqual([]);
  const global = await stampGlobal(a, { ...DAY, paymentForm: "28", expected: "313.20" });
  expect(await label(open)).toBe((await read(global.id)).folio);
});

test("la factura global reúne ventas cobradas sin RFC, menos lo devuelto", async () => {
  await anonymous();
  const first = await sell({ paid: true });
  const second = await sell({ paid: true });
  const owed = await sell();
  const returned = await giveBack(second, "1");
  const preview = await globalPreview(a, DAY);
  expect(preview).toMatchObject({ missing: [], expected: "522.00", paymentForm: "" });
  expect(preview.sales.map((s) => s.id)).toEqual([first, second]);
  const input = { ...DAY, paymentForm: "28", expected: "522.00" };
  await expect(stampGlobal(a, { ...input, expected: "1.00" })).rejects.toThrow("cambiaron");
  await expect(stampGlobal(a, { ...input, periodicity: "04", day: "2100-01-01" })).rejects.toThrow(
    "todavía no termina",
  );

  const { id } = await stampGlobal(a, input);
  expect(await read(id)).toMatchObject({ kind: "GLOBAL", status: "STAMPED", saleId: null });
  const { folio } = await db.sale.findUniqueOrThrow({ where: { id: first } });
  expect(last()).toMatchObject({
    InformacionGlobal: { Periodicidad: "01", Meses: "12", Año: "2026" },
    Receptor: {
      Rfc: "XAXX010101000",
      Nombre: "PUBLICO EN GENERAL",
      DomicilioFiscalReceptor: "42501",
      UsoCFDI: "S01",
    },
    FormaPago: "28",
    MetodoPago: "PUE",
    SubTotal: "450.00",
    Total: "522.00",
    Conceptos: [
      { ClaveProdServ: "01010101", NoIdentificacion: folio, ClaveUnidad: "ACT", Importe: "270.00" },
      { Importe: "180.00" },
    ],
  });
  expect(last().Conceptos[0]).not.toHaveProperty("Unidad");
  await expect(stampGlobal(a, input)).rejects.toThrow("No hay ventas");
  await db.contact.update({ where: { id: customer }, data: { taxId: "URE180429TM6" } });
  await expect(stamp(first)).rejects.toThrow("factura global");
  await anonymous();
  expect(owed).not.toBe(first);

  // Lo devuelto antes ya se descontó; lo de después lleva nota al público en general.
  await expect(credit(second, returned.id)).rejects.toThrow("ya se descontó");
  await expect(sales.cancelReturn(a, returned.id, true)).rejects.toThrow("Cancela primero");
  const later = await giveBack(first, "1");
  const { id: note } = await credit(first, later.id, "01");
  expect(last()).toMatchObject({
    TipoDeComprobante: "E",
    Total: "104.40",
    CfdiRelacionados: [{ TipoRelacion: "01" }],
    Receptor: { Rfc: "XAXX010101000" },
    Conceptos: [{ ClaveProdServ: "84111506", ClaveUnidad: "ACT", Cantidad: "1" }],
  });
  await expect(cancelSaleInvoice(a, id, reason("04"))).rejects.toThrow("depende de esta");
  await expect(cancelSaleInvoice(a, note, reason("04"))).rejects.toThrow("solo para la factura");
  satReply = () => new Response(ENVELOPE("Cancelado"));
  await cancelSaleInvoice(a, note, reason("02"));
  await cancelSaleInvoice(a, id, reason("04"));
  // Canceladas, las ventas quedan libres.
  expect((await globalPreview(a, DAY)).sales).toHaveLength(2);
});

test("una global rechazada se corrige con el mismo folio y las ventas de ese momento", async () => {
  await anonymous();
  await sell({ paid: true });
  const answer = stampReply;
  stampReply = () => Response.json({ status: "error", message: "CFDI4" }, { status: 400 });
  const input = { ...DAY, paymentForm: "28", expected: "313.20" };
  await expect(stampGlobal(a, input)).rejects.toThrow("No se timbró");
  const rejected = await db.saleInvoice.findFirstOrThrow({ where: { companyId: a.companyId } });
  await sell({ paid: true });
  stampReply = answer;
  const { id } = await stampGlobal(a, { ...input, expected: "626.40" });
  expect(id).toBe(rejected.id);
  expect(await db.globalInvoiceSale.count({ where: { invoiceId: id } })).toBe(2);
});

test("dos personas a la vez no facturan la misma venta dos veces", async () => {
  await anonymous();
  await sell({ paid: true });
  const input = { ...DAY, paymentForm: "28", expected: "313.20" };
  const results = await Promise.allSettled([stampGlobal(a, input), stampGlobal(a, input)]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
});

test("una persona física en RESICO informa un solo concepto", async () => {
  await anonymous();
  await db.company.update({
    where: { id: a.companyId },
    data: { taxRegime: "626", taxId: `${rfc}X` },
  });
  await sell({ paid: true });
  await sell({ paid: true });
  await stampGlobal(a, { ...DAY, paymentForm: "28", expected: "626.40" });
  expect(last().Conceptos).toHaveLength(1);
  expect(last().Conceptos[0]).toMatchObject({ Importe: "540.00" });
});

test("la semana termina con su mes", () => {
  expect(globalPeriod("02", "2026-12-28")).toEqual({ from: "2026-12-28", to: "2026-12-31" });
  expect(globalPeriod("02", "2026-12-01")).toEqual({ from: "2026-12-01", to: "2026-12-07" });
  expect(globalPeriod("04", "2027-02-10")).toEqual({ from: "2027-02-01", to: "2027-02-28" });
});

test("partir un total con impuestos siempre suma lo mismo", () => {
  const taxes = [tax("IVA", "16", "0"), { ...tax("ISR", "1.25", "0"), withholding: true }];
  for (let cents = 1; cents < 3000; cents += 7) {
    const total = new Decimal(cents).div(100);
    const split = splitTotal(total, taxes);
    const sum = split.taxes.reduce((s, t) => s.plus(t.amount), split.subtotal);
    expect(sum.toFixed(2)).toBe(total.toFixed(2));
    for (const [i, rate] of [0.16, -0.0125].entries())
      expect(
        split.taxes[i].amount.minus(split.subtotal.times(rate)).abs().toNumber(),
      ).toBeLessThanOrEqual(0.0151);
  }
});

test("los centavos que no cuadran con la tasa van aparte", () => {
  const part = { ...tax("IVA", "16", "0.01"), base: new Decimal("0.05") };
  const merged = mergeTaxes([part, part, part]);
  expect(merged.length).toBeGreaterThan(1);
  expect(merged.reduce((s, t) => s.plus(t.amount), new Decimal(0)).toFixed(2)).toBe("0.03");
});
