import "server-only";
import { createHash } from "node:crypto";
import { UserError } from "./errors";

/** De CLOUDINARY_URL: cloudinary://<API key>:<API secret>@<cloud name>. */
function config() {
  const url = process.env.CLOUDINARY_URL?.trim();
  const parts = url && /^cloudinary:\/\/([^:@/\s]+):([^:@/\s]+)@([\w-]+)$/.exec(url);
  return parts ? { key: parts[1], secret: parts[2], cloud: parts[3] } : null;
}

/** Sin configurar no se piden fotos ni firmas. */
export const hasStorage = () => !!config();

/** https://cloudinary.com/documentation/authentication_signatures */
export function sign(params: Record<string, string>, secret: string) {
  const text = Object.keys(params)
    .sort()
    .map((k) => `${k}=${params[k].replaceAll("&", "%26")}`)
    .join("&");
  return createHash("sha256")
    .update(text + secret)
    .digest("hex");
}

function request(params: Record<string, string>) {
  const account = config();
  if (!account) throw new UserError("Falta configurar CLOUDINARY_URL en el servidor.");
  const { key, secret, cloud } = account;
  // "authenticated": nadie las abre con un enlace; solo se leen con la clave del servidor.
  const all = {
    ...params,
    type: "authenticated",
    timestamp: String(Math.floor(Date.now() / 1000)),
  };
  return {
    base: `https://api.cloudinary.com/v1_1/${cloud}/image`,
    form: { ...all, api_key: key, signature: sign(all, secret) },
  };
}

/** Guarda una imagen, como "data:image/…"; si ya había una con ese id, la reemplaza. */
export async function uploadImage(id: string, dataUrl: string) {
  const { base, form } = request({ public_id: id, overwrite: "true", invalidate: "true" });
  const body = new FormData();
  for (const [name, value] of Object.entries({ ...form, file: dataUrl })) body.set(name, value);
  const response = await fetch(`${base}/upload`, {
    method: "POST",
    body,
    signal: AbortSignal.timeout(30_000),
  }).catch(() => null);
  if (response?.ok) return;
  // El motivo es para quien administra el servidor; no incluye la clave.
  console.error("Cloudinary:", response?.status, response?.headers.get("x-cld-error"));
  throw new UserError("No se pudo guardar la imagen. Inténtalo de nuevo o regístralo sin ella.");
}

/** Contenido de una imagen guardada; `null` si no se pudo leer. */
export async function readImage(id: string, format: "jpg" | "png") {
  const { base, form } = request({ public_id: id, format });
  const response = await fetch(`${base}/download?${new URLSearchParams(form)}`, {
    cache: "no-store",
    signal: AbortSignal.timeout(30_000),
  }).catch(() => null);
  if (response?.ok) return response.body;
  console.error("Cloudinary:", response?.status, response?.headers.get("x-cld-error"));
  return null;
}
