import "server-only";
import { UserError } from "@/core/errors";

/**
 * Servicios de SW sapien y la consulta pública del SAT.
 * https://developers.sw.com.mx/knowledge-base/timbradov4-customid/
 * https://developers.sw.com.mx/knowledge-base/cancelacion-cfdi/
 * https://developers.sw.com.mx/knowledge-base/servicio-publico-de-consulta-estatus-cfdi-sat/
 */
const HOSTS = {
  test: { sw: "https://services.test.sw.com.mx", sat: "https://api.test.sw.com.mx" },
  production: {
    sw: "https://services.sw.com.mx",
    sat: "https://consultaqr.facturaelectronica.sat.gob.mx",
  },
};
export type Environment = keyof typeof HOSTS;

/** Ambiente configurado en el servidor; sin indicarlo, el de pruebas. */
export const swEnvironment = (): Environment =>
  process.env.SW_SAPIEN_ENV === "production" ? "production" : "test";

/** El token sale solo del servidor. `environment` es el de la factura, que no se puede mezclar. */
export function swToken(environment: string) {
  if (environment !== swEnvironment())
    throw new UserError(
      `Esta factura es del ambiente de ${environment === "test" ? "pruebas" : "producción"} y el servidor usa el otro.`,
    );
  const token = process.env.SW_SAPIEN_TOKEN?.trim();
  if (!token)
    throw new UserError("Falta configurar SW_SAPIEN_TOKEN en el servidor para poder timbrar.");
  return token;
}

const STAMP_FIELDS = [
  "cadenaOriginalSAT",
  "noCertificadoSAT",
  "noCertificadoCFDI",
  "selloSAT",
  "selloCFDI",
  "fechaTimbrado",
  "qrCode",
] as const;
export type Stamp = Partial<Record<(typeof STAMP_FIELDS)[number], string>>;

type Rejected = { status: "rejected"; message: string };
/** Sin una respuesta clara: pudo haberse hecho. */
type Unknown = { status: "unknown"; message: string };

type Body = {
  status?: unknown;
  message?: unknown;
  messageDetail?: unknown;
  data?: Record<string, unknown> | null;
} | null;

const text = (value: unknown) => (typeof value === "string" && value !== "null" ? value : "");

/** `null` si no hubo respuesta. */
async function post(environment: Environment, path: string, init: RequestInit) {
  const token = swToken(environment);
  try {
    const response = await fetch(HOSTS[environment].sw + path, {
      ...init,
      method: "POST",
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(45_000),
      headers: { ...init.headers, Authorization: `Bearer ${token}` },
    });
    const body = (await response.json().catch(() => null)) as Body;
    const { status } = response;
    const message = `${text(body?.message)} ${text(body?.messageDetail)}`
      .replaceAll(token, "…")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 900);
    return {
      body,
      message,
      denied: status === 401 || status === 403,
      /** Respondió con claridad que no lo hizo. */
      refused:
        status >= 400 &&
        status < 500 &&
        status !== 408 &&
        status !== 429 &&
        body?.status === "error" &&
        !!message,
    };
  } catch {
    return null;
  }
}

/** Un 401 no siempre es el token: también llega cuando la cuenta no tiene timbres. */
const deniedMessage = (message: string) =>
  /AU2001|S2000|saldo/i.test(message)
    ? "La cuenta de SW sapien se quedó sin timbres. Agrega saldo y vuelve a timbrar."
    : `SW sapien rechazó el token del servidor. Revisa que sea del ambiente correcto. ${message}`.trim();

/**
 * Timbra. Repetir el mismo `customId` antes de 72 horas devuelve el primer timbre
 * ("307" o "Timbre duplicado"), a veces sin el XML.
 */
export async function swStamp(
  environment: Environment,
  payload: string,
  customId: string,
): Promise<
  | { status: "stamped"; uuid: string; xml: string | null; stamp: Stamp }
  /** `denied`: ni siquiera vio el comprobante. */
  | (Rejected & { denied: boolean })
  | Unknown
> {
  const reply = await post(environment, "/v4/cfdi33/issue/json/v4", {
    body: payload,
    headers: { "Content-Type": "application/jsontoxml", customid: customId },
  });
  const unknown = {
    status: "unknown",
    message: "SW sapien no confirmó el resultado. Repite el envío: no se timbra dos veces.",
  } as const;
  if (!reply) return unknown;
  if (reply.denied)
    return { status: "rejected", denied: true, message: deniedMessage(reply.message) };
  const { body, message } = reply;
  const uuid = text(body?.data?.uuid).toUpperCase();
  if (
    /^[0-9A-F]{8}(-[0-9A-F]{4}){3}-[0-9A-F]{12}$/.test(uuid) &&
    (body?.status === "success" || /\b(CFDI3)?307\b|timbre duplicado/i.test(message))
  ) {
    const xml = text(body?.data?.cfdi).trim();
    return {
      status: "stamped",
      uuid,
      xml: xml.startsWith("<") ? xml : null,
      stamp: Object.fromEntries(
        STAMP_FIELDS.flatMap((f) => (text(body?.data?.[f]) ? [[f, text(body?.data?.[f])]] : [])),
      ),
    };
  }
  return reply.refused ? { status: "rejected", denied: false, message } : unknown;
}

const CANCEL_CODES: Record<string, string> = {
  "203": "El folio fiscal no se encontró o no corresponde al emisor.",
  "204": "El folio fiscal no se puede cancelar; revisa si tiene comprobantes relacionados.",
  "205": "El SAT todavía no tiene la factura; puede tardar hasta 48 horas después de timbrarla.",
  "207": "La factura que la sustituye no es válida para el SAT.",
};

/** Pide la cancelación con el certificado cargado en la cuenta. Recibida no significa cancelada. */
export async function swCancel(
  environment: Environment,
  request: { rfc: string; uuid: string; reason: string; replacement?: string },
): Promise<
  | { status: "received"; /** Ya estaba cancelada. */ previous: boolean; receipt: string | null }
  | Rejected
  | Unknown
> {
  const { rfc, uuid, reason, replacement } = request;
  const path = [rfc, uuid, reason, ...(replacement ? [replacement] : [])]
    .map(encodeURIComponent)
    .join("/");
  const reply = await post(environment, `/cfdi33/cancel/${path}`, {});
  if (!reply || reply.denied)
    return {
      status: "unknown",
      message: reply
        ? deniedMessage(reply.message)
        : "SW sapien no confirmó la solicitud. Consulta al SAT para repetirla.",
    };
  const { body, message } = reply;
  const codes = Object.entries((body?.data?.uuid ?? {}) as Record<string, unknown>);
  const code = codes.find(([id]) => id.toUpperCase() === uuid)?.[1];
  if (body?.status === "success" && code) {
    if (code === "201" || code === "202")
      return {
        status: "received",
        previous: code === "202",
        receipt: text(body.data?.acuse) || null,
      };
    const reason = CANCEL_CODES[String(code)] ?? "El SAT no aceptó la solicitud.";
    return { status: "rejected", message: `${reason} (código ${String(code).slice(0, 10)})` };
  }
  return reply.refused
    ? { status: "rejected", message }
    : {
        status: "unknown",
        message: "SW sapien no confirmó la solicitud. Consulta al SAT para repetirla.",
      };
}

/** Estado en el SAT, la única prueba de una cancelación. `null` si no contestó o no la encuentra. */
export async function satStatus(
  environment: Environment,
  invoice: { issuer: string; receiver: string; total: string; uuid: string; seal: string },
) {
  const { issuer, receiver, total, uuid, seal } = invoice;
  // Un RFC puede llevar "&", que también separa los datos: se prueba de las dos formas que admite.
  for (const and of `${issuer}${receiver}`.includes("&") ? ["&amp;", "%26"] : ["&"]) {
    const rfc = (value: string) => value.replaceAll("&", and);
    const query = `?re=${rfc(issuer)}&rr=${rfc(receiver)}&tt=${total}&id=${uuid}&fe=${seal.slice(-8)}`;
    try {
      const response = await fetch(`${HOSTS[environment].sat}/ConsultaCFDIService.svc`, {
        method: "POST",
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(20_000),
        headers: {
          Accept: "text/xml",
          "Content-Type": 'text/xml;charset="utf-8"',
          SOAPAction: "http://tempuri.org/IConsultaCFDIService/Consulta",
        },
        body: `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:tem="http://tempuri.org/"><soapenv:Header/><soapenv:Body><tem:Consulta><tem:expresionImpresa><![CDATA[${query}]]></tem:expresionImpresa></tem:Consulta></soapenv:Body></soapenv:Envelope>`,
      });
      const xml = await response.text();
      const read = (tag: string) =>
        new RegExp(`<(?:\\w+:)?${tag}>([^<]*)<`).exec(xml)?.[1].trim() ?? "";
      const state = read("Estado");
      if (response.ok && (state === "Vigente" || state === "Cancelado"))
        return { cancelled: state === "Cancelado", cancellation: read("EstatusCancelacion") };
    } catch {
      return null;
    }
  }
  return null;
}
