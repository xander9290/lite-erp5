#!/usr/bin/env node
// Puente de Lite ERP: corre en el local y comunica al ERP con impresoras y básculas.
// Necesita Node 20 o posterior. La primera vez pregunta la dirección del ERP y la clave:
//   node puente.mjs
import { execFile } from "node:child_process";
import { open, readFile, writeFile } from "node:fs/promises";
import { connect } from "node:net";
import { createInterface } from "node:readline/promises";
import { promisify } from "node:util";

const CONFIG = new URL("./puente.json", import.meta.url);
const run = promisify(execFile);
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const log = (text) => console.log(`${new Date().toLocaleTimeString("es-MX")} ${text}`);

const LOCAL =
  /^(localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)$/;
const SERIAL = /^(COM\d{1,3}|\/dev\/(tty|cu)[\w.-]+)$/;

/** La clave viaja en cada petición: sin cifrar, solo dentro de la red del local. */
function checkUrl(text) {
  const url = new URL(text);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && LOCAL.test(url.hostname)))
    throw new Error("La dirección del ERP debe empezar con https://");
  return url.origin;
}

async function readConfig() {
  const { PUENTE_URL, PUENTE_CLAVE } = process.env;
  if (PUENTE_URL && PUENTE_CLAVE) return { url: checkUrl(PUENTE_URL), key: PUENTE_CLAVE };
  const saved = await readFile(CONFIG, "utf8").catch(() => null);
  if (saved) return JSON.parse(saved);
  const ask = createInterface({ input: process.stdin, output: process.stdout });
  const url = checkUrl((await ask.question("Dirección del ERP: ")).trim());
  const key = (await ask.question("Clave del puente: ")).trim();
  ask.close();
  // Solo la lee quien lo instaló.
  await writeFile(CONFIG, JSON.stringify({ url, key }), { mode: 0o600 });
  return { url, key };
}

/** Conexión a un equipo de red. `onData` recibe lo que responde. */
function dial(address, port, onData) {
  const [host, given] = address.split(":");
  if (!LOCAL.test(host)) throw new Error("La dirección no es de la red del local.");
  return new Promise((done, fail) => {
    const socket = connect({ host, port: Number(given ?? port) });
    socket.setTimeout(5000, () => socket.destroy(new Error("No responde. ¿Está encendido?")));
    socket.on("data", onData);
    socket.once("connect", () => done(socket));
    socket.on("error", (e) =>
      fail(
        e.code ? new Error(`No se pudo conectar a ${address} (${e.code}). ¿Está encendido?`) : e,
      ),
    );
  });
}

/** Impresora ESC/POS por red. */
async function print({ address, data }) {
  let status;
  const socket = await dial(address, 9100, (d) => (status = d[d.length - 1]));
  try {
    // Pregunta si hay papel. Las que no saben responder solo imprimen.
    socket.write(Buffer.from([0x10, 0x04, 0x04]));
    for (let i = 0; i < 10 && status === undefined; i++) await sleep(50);
    if ((status & 0x93) === 0x12 && status & 0x60) throw new Error("No tiene papel.");
    const closed = new Promise((done) => socket.once("close", done));
    await new Promise((done, fail) => {
      socket.once("error", fail);
      socket.end(Buffer.from(data, "base64"), done);
    });
    // Ya lo recibió; se le da un momento para cerrar, sin esperarla si no lo hace.
    await Promise.race([closed, sleep(1000)]);
  } finally {
    socket.destroy();
  }
}

/** Kilos de lo que mandó la báscula, como "ST,GS,+  1.234kg". */
function parseWeight(text) {
  const found = [...text.matchAll(/([-+]?)\s*(\d+(?:\.\d+)?)\s*(kg|g|lb)?(?=[^\d.])/gi)].at(-1);
  if (!found) return null;
  const unit = found[3]?.toLowerCase();
  if (unit === "lb") throw new Error("La báscula está en libras. Cámbiala a kilos.");
  const value = Number(found[2]) * (found[1] === "-" ? -1 : 1);
  return (unit === "g" ? value / 1000 : value).toFixed(3);
}

/** Puerto serie, sin paquetes aparte: lo configura el sistema y se lee como archivo. */
async function openSerial(address, baud, onData) {
  if (!SERIAL.test(address)) throw new Error("El puerto de la báscula no es válido.");
  const windows = process.platform === "win32";
  if (windows)
    await run("mode", [`${address}:`, `baud=${baud}`, "parity=n", "data=8", "stop=1", "to=on"]);
  const file = await open(windows ? `\\\\.\\${address}` : address, "r+").catch(() => {
    throw new Error(`No se encontró la báscula en ${address}.`);
  });
  if (!windows) {
    const flag = process.platform === "darwin" ? "-f" : "-F";
    // Una lectura espera a lo más medio segundo.
    const mode = `${baud} cs8 -cstopb -parenb raw -echo clocal min 0 time 5`.split(" ");
    await run("stty", [flag, address, ...mode]);
  }
  let on = true;
  const reading = (async () => {
    const buffer = Buffer.alloc(256);
    while (on) {
      const { bytesRead } = await file.read(buffer, 0, buffer.length, null);
      if (bytesRead) onData(Buffer.from(buffer.subarray(0, bytesRead)));
      else await sleep(20);
    }
  })().catch(() => {});
  return {
    write: (text) => file.write(text),
    close: async () => {
      on = false;
      await reading;
      await file.close();
    },
  };
}

/** Peso estable: dos lecturas seguidas iguales. */
async function weigh({ address, command, baud }) {
  let text = "";
  const onData = (d) => (text += d.toString("latin1"));
  let port;
  if (SERIAL.test(address)) port = await openSerial(address, baud, onData);
  else {
    const socket = await dial(address, 4001, onData);
    port = { write: (t) => socket.write(t), close: () => socket.destroy() };
  }
  try {
    let last = null;
    const end = Date.now() + 5000;
    while (Date.now() < end) {
      let now;
      if (command) {
        text = "";
        await port.write(command);
        // La lectura termina en un salto de línea; algunas no lo mandan.
        for (let i = 0; i < 20 && !/\d[^\r\n]*[\r\n]/.test(text); i++) await sleep(30);
        now = parseWeight(`${text} `);
      } else {
        // La que manda sola puede ir a media línea: solo cuentan las completas.
        await sleep(100);
        const rows = text.split(/[\r\n]+/).slice(1, -1);
        if (rows.length < 2) continue;
        last = parseWeight(`${rows.at(-2)} `);
        now = parseWeight(`${rows.at(-1)} `);
      }
      if (now !== null && now === last) {
        if (Number(now) <= 0) throw new Error("Pon el producto en la báscula.");
        return now;
      }
      last = now;
    }
    throw new Error(last === null ? "La báscula no responde." : "El peso no se queda quieto.");
  } finally {
    await port.close();
  }
}

const { url, key } = await readConfig();

async function post(body) {
  const response = await fetch(`${url}/api/puente`, {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(40_000),
  });
  if (response.status === 401) throw new Error("La clave no sirve o el puente está archivado.");
  if (!response.ok) throw new Error(`El ERP respondió ${response.status}.`);
  return response.json();
}

/** Lo que ya tiene: si el ERP lo repite, no se hace dos veces. */
const inHand = new Set();
/** Cada equipo atiende una cosa a la vez; uno apagado no detiene a los demás. */
const queues = new Map();

async function work(job) {
  let done;
  try {
    done = { id: job.id, result: job.type === "WEIGH" ? await weigh(job) : await print(job) };
    log(`${job.title}: listo`);
  } catch (e) {
    done = { id: job.id, error: String(e.message).slice(0, 300) };
    log(`${job.title}: ${done.error}`);
  }
  // Insiste: sin el aviso, el ERP lo mandaría de nuevo.
  while (true) {
    try {
      await post({ results: [done], reportOnly: true });
      break;
    } catch {
      await sleep(3000);
    }
  }
  inHand.delete(job.id);
}

log(`Puente conectado a ${url}. Déjalo abierto; con Ctrl+C se detiene.`);
let problem = "";
while (true) {
  try {
    const { jobs } = await post({});
    if (problem) log("Conexión recuperada.");
    problem = "";
    for (const job of jobs) {
      if (inHand.has(job.id)) continue;
      inHand.add(job.id);
      const queue = (queues.get(job.deviceId) ?? Promise.resolve()).then(() => work(job));
      queues.set(job.deviceId, queue);
    }
  } catch (e) {
    const text = e.name === "TypeError" ? "No hay conexión con el ERP." : e.message;
    if (text !== problem) log(text);
    problem = text;
    await sleep(5000);
  }
}
