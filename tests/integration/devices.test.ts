import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createServer as createHttp, type Server } from "node:http";
import { createServer, type AddressInfo, type Socket } from "node:net";
import { hashPassword } from "better-auth/crypto";
import { afterEach, beforeEach, expect, test } from "vitest";
import type { Ctx } from "@/core/context";
import { db } from "@/core/db";
import { readLabel } from "@/core/devices";
import { printData, wrap } from "@/modules/devices/escpos";
import { deviceSchema, reportSchema, type DeviceValues } from "@/modules/devices/schemas";
import * as devices from "@/modules/devices/service";
import { supervisorKeySchema } from "@/modules/pos/schemas";
import * as pos from "@/modules/pos/service";
import { hasKey, saveKey, supervisorOptions } from "@/modules/pos/supervisor";
import { newCompany } from "./helpers";

let a: Ctx;
let bridgeId: string;
let key: string;

const device = (values: Partial<DeviceValues>) =>
  devices.saveDevice(
    a,
    null,
    deviceSchema.parse({
      ...{ name: "Impresora", bridgeId, type: "PRINTER", address: "127.0.0.1", columns: "48" },
      ...{ areaIds: [], printsBills: false, command: "P", baud: "9600", active: true },
      ...values,
    }),
  );
const serve = (results: object[] = [], more = {}) =>
  devices.serveBridge(key, reportSchema.parse({ results, ...more }), { wait: 0 });

beforeEach(async () => {
  a = await newCompany();
  bridgeId = (await devices.saveBridge(a, null, { name: "Local", active: true })).id;
  key = await devices.renewKey(a, bridgeId);
});

const closing: (() => unknown)[] = [];
afterEach(() => closing.splice(0).forEach((close) => close()));

/** Equipo de red de mentira. */
const listen = (onSocket: (s: Socket) => void) =>
  new Promise<string>((done) => {
    const server = createServer((s) => {
      s.on("error", () => {});
      onSocket(s);
    });
    closing.push(() => server.close());
    server.listen(0, "127.0.0.1", () =>
      done(`127.0.0.1:${(server.address() as AddressInfo).port}`),
    );
  });

/** El programa del local, de verdad, contra la ruta del ERP. */
async function startBridge() {
  const { POST } = await import("@/app/api/puente/route");
  const erp: Server = createHttp(async (req, res) => {
    const body = await Array.fromAsync(req);
    const answer = await POST(
      new Request("http://127.0.0.1/api/puente", {
        method: "POST",
        headers: { authorization: req.headers.authorization ?? "" },
        body: Buffer.concat(body),
      }),
    );
    res.writeHead(answer.status).end(await answer.text());
  });
  await new Promise<void>((done) => erp.listen(0, "127.0.0.1", done));
  const url = `http://127.0.0.1:${(erp.address() as AddressInfo).port}`;
  const child: ChildProcess = spawn(process.execPath, ["public/puente.mjs"], {
    env: { ...process.env, PUENTE_URL: url, PUENTE_CLAVE: key },
    stdio: "ignore",
  });
  closing.push(
    () => child.kill(),
    () => erp.closeAllConnections(),
    () => erp.close(),
  );
  await expect
    .poll(async () => (await db.bridge.findUniqueOrThrow({ where: { id: bridgeId } })).seenAt, {
      timeout: 5000,
    })
    .not.toBeNull();
}

test("el formato del papel: acentos, columnas y sin órdenes escondidas en un nombre", () => {
  expect(wrap("Hamburguesa con queso", 12)).toEqual(["Hamburguesa", "con queso"]);
  expect(wrap("abcdefgh", 3)).toEqual(["abc", "def", "gh"]);
  const data = printData(20, [{ left: "Café", right: "$5.00" }, { text: "a\x1bp\x00b" }]);
  const text = Buffer.from(data).toString("latin1");
  expect(text).toContain(`Caf${String.fromCharCode(0x82)}${" ".repeat(11)}$5.00\n`);
  expect(text).toContain("a p b\n");
  // Un nombre largo no empuja al importe fuera del papel.
  const long = Buffer.from(printData(20, [{ left: "uno dos tres cuatro cinco", right: "$5.00" }]));
  expect(long.toString("latin1")).toContain("uno dos tres\ncuatro cinco   $5.00\n");
});

test("lee etiquetas de báscula por peso o importe, y solo con su dígito de control", () => {
  expect(readLabel("20PPPPPKKKKKC", "2000123012505")).toBeNull();
  const ok = [..."0123456789"].map((d) => `200012301250${d}`);
  const read = ok.map((c) => readLabel("20PPPPPKKKKKC", c)).filter(Boolean);
  expect(read).toEqual([{ key: "00123", quantity: "1.250" }]);
  const amount = ok.map((c) => readLabel("20PPPPPIIIIIC", c)).find(Boolean);
  expect(amount).toEqual({ key: "00123", amount: "12.50" });
  expect(ok.some((c) => readLabel("21PPPPPKKKKKC", c))).toBe(false);
});

test("solo equipos de la red del local", () => {
  const ok = (address: string, type = "PRINTER") =>
    deviceSchema.safeParse({
      ...{ name: "X", bridgeId, type, address, columns: "48", command: "", baud: "9600" },
      ...{ areaIds: [], printsBills: false, active: true },
    }).success;
  for (const good of ["192.168.1.50", "10.0.0.8:9101", "172.16.4.2"]) expect(ok(good)).toBe(true);
  for (const bad of ["8.8.8.8", "169.254.169.254", "erp.example.com", "COM3", "192.168.1", ""])
    expect(ok(bad)).toBe(false);
  expect(ok("COM3", "SCALE")).toBe(true);
  expect(ok("/dev/cu.usbserial-10", "SCALE")).toBe(true);
  expect(ok("/dev/../etc/passwd", "SCALE")).toBe(false);
});

test("el puente entra solo con su clave vigente y ve solo lo suyo", async () => {
  const printer = await device({});
  await devices.queuePrint(db, printer, "Hoja", ["---"]);
  const first = key;
  key = await devices.renewKey(a, bridgeId);
  expect(await devices.serveBridge(first, reportSchema.parse({}), { wait: 0 })).toBeNull();

  const mine = key;
  const b = await newCompany();
  const other = await devices.saveBridge(b, null, { name: "Otro", active: true });
  key = await devices.renewKey(b, other.id);
  expect(await serve()).toEqual({ jobs: [] });
  const job = await db.deviceJob.findFirstOrThrow({ where: { deviceId: printer.id } });
  await serve([{ id: job.id }]);
  expect(await db.deviceJob.findUniqueOrThrow({ where: { id: job.id } })).toMatchObject({
    status: "PENDING",
  });
  await expect(devices.renewKey(b, bridgeId)).rejects.toMatchObject({ code: "P2025" });

  key = mine;
  await devices.saveBridge(a, bridgeId, { name: "Local", active: false });
  expect(await serve()).toBeNull();
});

test("lo que falla espera y se reintenta; lo hecho no se repite", async () => {
  const printer = await device({});
  const { id } = await devices.queuePrint(db, printer, "Hoja", ["---"]);
  expect((await serve())!.jobs).toMatchObject([{ id, address: "127.0.0.1" }]);
  expect((await serve())!.jobs).toEqual([]);
  await serve([{ id, error: "No tiene papel." }], { reportOnly: true });
  // Aún no toca reintentar.
  expect((await serve())!.jobs).toEqual([]);
  await db.deviceJob.update({ where: { id }, data: { nextAt: new Date() } });
  expect((await serve())!.jobs).toHaveLength(1);
  await serve([{ id }], { reportOnly: true });
  expect(await db.deviceJob.findUniqueOrThrow({ where: { id } })).toMatchObject({
    ...{ status: "DONE", data: null, error: null },
  });
  expect((await serve())!.jobs).toEqual([]);
});

test("un cajón atrasado ya no se abre, y el puente que se apagó recibe de nuevo lo que tenía", async () => {
  const warehouse = await db.warehouse.findFirstOrThrow({ where: { companyId: a.companyId } });
  const printer = await device({});
  const register = { name: "Caja 1", warehouseId: warehouse.id, mode: "STORE" as const };
  const { id } = await pos.saveRegister(a, null, {
    ...register,
    ...{ printerId: printer.id, hasDrawer: true, active: true },
  });
  const shift = await pos.openShift(a, { registerId: id, openingCash: "100" });
  await expect(
    pos.openShiftDrawer({ ...a, permissions: ["pos.use"] }, shift.id, "Cambio"),
  ).rejects.toThrow("Solo quien supervisa");
  await pos.openShiftDrawer(a, shift.id, "Cambio de billete");
  const where = { companyId: a.companyId, type: "DRAWER" as const };
  const old = new Date(Date.now() - 20_000);
  await db.deviceJob.updateMany({ where, data: { createdAt: old } });
  expect((await serve())!.jobs).toEqual([]);

  await pos.addCashMove(a, shift.id, { type: "IN", amount: "50", reason: "Cambio" });
  expect((await serve())!.jobs).toMatchObject([{ type: "DRAWER" }]);

  const print = await devices.queuePrint(db, printer, "Hoja", ["---"]);
  await serve();
  const lost = new Date(Date.now() - 61_000);
  await db.deviceJob.update({ where: { id: print.id }, data: { takenAt: lost } });
  expect((await serve())!.jobs).toMatchObject([{ id: print.id }]);
});

test("una caja solo usa equipos de su sucursal y del tipo correcto", async () => {
  const { id: warehouseId } = await db.warehouse.findFirstOrThrow({
    where: { companyId: a.companyId },
  });
  const register = { name: "Caja 1", warehouseId, mode: "STORE" as const, active: true };
  const scale = await device({ name: "Báscula", type: "SCALE" });
  await expect(pos.saveRegister(a, null, { ...register, printerId: scale.id })).rejects.toThrow(
    "El equipo no existe",
  );
  const branch = await db.branch.create({
    data: { companyId: a.companyId, name: "Norte", code: "NTE" },
  });
  const north = { ...a, branchId: branch.id, branchIds: [branch.id] };
  await expect(
    devices.saveDevice(north, null, { ...deviceSchema.parse(await valuesOf(scale.id)) }),
  ).rejects.toThrow("otra sucursal");
});
const valuesOf = async (id: string) =>
  (await import("@/modules/devices/queries")).getDevice(a, id).then((d) => d!.values);

test("el programa imprime, avisa si falta papel y lee la báscula", async () => {
  const printed: Buffer[] = [];
  let paper = true;
  const printerAt = await listen((s) =>
    s.on("data", (d) => {
      if (d.equals(Buffer.from([0x10, 0x04, 0x04]))) s.write(Buffer.from([paper ? 0x12 : 0x72]));
      else printed.push(d);
    }),
  );
  // Pide el peso con P; las dos primeras lecturas todavía se mueven.
  const readings = ["  0.412 kg\r\n", "  0.733 kg\r\n", "  0.750 kg\r\n"];
  let asked = 0;
  const scaleAt = await listen((s) =>
    s.on("data", (d) => {
      if (d.toString() === "P") s.write(readings[Math.min(asked++, 2)]);
    }),
  );
  // Manda el peso sin parar, y la conexión empieza a media línea.
  const streamAt = await listen((s) => {
    s.write("34kg\r\n");
    const timer = setInterval(() => s.write("ST,GS,+  1.234kg\r\n"), 40);
    s.on("close", () => clearInterval(timer));
  });
  const printer = await device({ address: printerAt });
  const scale = await device({ name: "Báscula", type: "SCALE", address: scaleAt });
  const stream = await device({ name: "Sola", type: "SCALE", address: streamAt, command: "" });
  const off = await device({ name: "Apagada", address: "127.0.0.1:1" });
  await expect(devices.testDevice(a, printer.id)).rejects.toThrow("no está conectado");

  await startBridge();
  expect(await devices.testDevice(a, printer.id)).toContain("la recibió");
  expect(Buffer.concat(printed).toString("latin1")).toContain("Ancho completo");
  expect(await devices.testDevice(a, scale.id)).toBe("Peso: 0.750 kg");
  expect(await devices.testDevice(a, stream.id)).toBe("Peso: 1.234 kg");
  paper = false;
  await expect(devices.testDevice(a, printer.id)).rejects.toThrow("No tiene papel.");
  await expect(devices.testDevice(a, off.id)).rejects.toThrow("¿Está encendido?");
  readings.fill("  0.000 kg\r\n");
  await expect(devices.testDevice(a, scale.id)).rejects.toThrow("Pon el producto");
}, 30_000);

const accepts = (key: string) => supervisorKeySchema.safeParse({ password: "x", key }).success;

test("la clave de supervisor abre el cajón del cajero, y se bloquea al fallar", async () => {
  const { companyId } = a;
  const person = async (name: string, permissions: string[]) => {
    const user = await db.user.create({ data: { name, email: `${randomUUID()}@example.test` } });
    await db.account.create({
      data: {
        ...{ userId: user.id, accountId: user.id, providerId: "credential" },
        password: await hashPassword(`secreta-${name}`),
      },
    });
    const role = await db.role.create({ data: { companyId, name, permissions } });
    const { id } = await db.membership.create({
      data: { companyId, userId: user.id, roleId: role.id, allBranches: true },
    });
    return { ctx: { ...a, userId: user.id, permissions }, id };
  };
  const boss = await person("Rosa", ["pos.use", "pos.supervise"]);
  const cashier = await person("Ana", ["pos.use"]);
  const { id: warehouseId } = await db.warehouse.findFirstOrThrow({ where: { companyId } });
  const printer = await device({});
  const register = await pos.saveRegister(a, null, {
    ...{ name: "Caja 1", warehouseId, mode: "STORE", active: true },
    ...{ printerId: printer.id, hasDrawer: true },
  });
  const shift = await pos.openShift(cashier.ctx, { registerId: register.id, openingCash: "0" });
  const open = (key: string, ctx = cashier.ctx, supervisorId = boss.id) =>
    pos.openShiftDrawer(ctx, shift.id, "Cambio de billete", { supervisorId, key });

  expect(["1234", "9876", "7777", "123", "12a4"].map(accepts)).toEqual(Array(5).fill(false));
  expect(accepts("4071")).toBe(true);
  await expect(open("4071")).rejects.toThrow("Elige quién autoriza");
  await expect(saveKey(boss.ctx, { password: "otra", key: "4071" })).rejects.toThrow(
    "Tu contraseña no es correcta",
  );
  expect(await hasKey(boss.ctx)).toBe(false);
  await saveKey(boss.ctx, { password: "secreta-Rosa", key: "4071" });
  // Una clave de quien no supervisa no sirve.
  await saveKey(cashier.ctx, { password: "secreta-Ana", key: "5082" });
  expect(await supervisorOptions(a, a.branchId)).toEqual([{ value: boss.id, label: "Rosa" }]);
  await expect(open("5082", cashier.ctx, cashier.id)).rejects.toThrow("Elige quién autoriza");

  await open("4071");
  const entry = await db.auditLog.findFirstOrThrow({
    where: { entityId: shift.id, userId: cashier.ctx.userId, action: "update" },
  });
  expect(JSON.stringify(entry.data)).toContain("autorizó Rosa");
  expect(JSON.stringify(entry.data)).not.toContain("4071");
  expect((await serve())!.jobs).toMatchObject([{ type: "DRAWER" }]);
  // Solo el cajón de su turno.
  await expect(open("4071", a)).rejects.toThrow("cajón de tu turno");

  // Probar varias a la vez no da más intentos.
  const tries = await Promise.allSettled(Array.from({ length: 6 }, () => open("0000")));
  const errors = tries.map((t) => String((t as PromiseRejectedResult).reason.message));
  expect(errors.filter((e) => e.includes("no es correcta"))).toHaveLength(5);
  await expect(open("4071")).rejects.toThrow("Bloqueada por intentos fallidos");
  expect(
    await db.auditLog.count({
      where: {
        entityId: boss.ctx.userId,
        data: { path: ["supervisorKey"], string_contains: "Bloqueada" },
      },
    }),
  ).toBe(1);
  const where = { membershipId: boss.id };
  await db.supervisorKey.update({ where, data: { lockedUntil: new Date(0) } });
  await open("4071");

  // Sin el permiso deja de autorizar.
  await db.role.updateMany({ where: { companyId, name: "Rosa" }, data: { permissions: [] } });
  await expect(open("4071")).rejects.toThrow("Elige quién autoriza");
});
