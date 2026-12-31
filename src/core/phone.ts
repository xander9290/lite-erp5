/** Claves de país y ladas de México según los datos públicos de libphonenumber (diciembre de 2026). */
const COUNTRY =
  /^(1|7|2(0|7|1[12368]|[2-4]\d|5[0-8]|6\d|9[01789])|3([0-469]|5\d|7[0-8]|8[0-35-79])|4([013-9]|2[013])|5([1-8]|0\d|9\d)|6([0-6]|7[02-9]|8[0-35-9]|9[0-2])|8([1246]|5[02356]|0[08]|7[08]|8[0-368])|9([0-58]|6[0-8]|7[0-79]|9[2-68]))/;
const LADA =
  /^(33|5[56]|81|2(0[01]|2\d|3[1-35-8]|4[13-9]|7[1-689]|8[1-578]|9[467])|3(00|1[1-79]|[2458][1-9]|7[1-8]|9[1-5])|4(1[1-57-9]|[267][1-9]|3[1-8]|[45]\d|8[1-35-9]|9[2-689])|5(00|88|9[1-79])|6(1[2-68]|[2-4][1-9]|5[1-36-9]|6[0-57-9]|7[1-7]|8[67]|9[4-8])|7([1346][1-9]|[27]\d|5[13-9]|8[1-69]|9[17])|8(00|88|2[13-689]|3[1-6]|4[124-6]|6[1246-9]|7[0-378]|9[12479])|9(00|1[346-9]|2[1-4]|3[2-46-8]|5[1348]|[69]\d|7[12]|8[1-8]))/;

/**
 * Teléfono listo para guardar, como "+523312345678". Sin clave de país se toma como de México;
 * quita los prefijos que ya no se marcan (01, 044, 045 y el 1 después de +52).
 */
export function parsePhone(text: string): { value: string } | { error: string } {
  const typed = text.trim();
  if (!typed) return { value: "" };
  if (!/^\+?[\d\s().-]+$/.test(typed)) return { error: "Solo números, como 33 1234 5678" };
  let digits = typed.replace(/\D/g, "");
  if (/^(01|04[45])?\d{10}$/.test(digits) && !typed.startsWith("+"))
    digits = `52${digits.slice(-10)}`;
  else if (digits.startsWith("00")) digits = digits.slice(2);
  else if (!typed.startsWith("+") && !/^521?\d{10}$/.test(digits))
    return { error: "Escribe los 10 dígitos, con lada" };

  if (digits.startsWith("52")) {
    const local = digits.slice(2).replace(/^1(?=\d{10}$)/, "");
    if (local.length !== 10) return { error: "Escribe los 10 dígitos, con lada" };
    if (!LADA.test(local)) return { error: `La lada ${local.slice(0, 3)} no existe` };
    return { value: `+52${local}` };
  }
  if (!COUNTRY.test(digits)) return { error: `La clave de país +${digits.slice(0, 3)} no existe` };
  if (digits.startsWith("1") ? !/^1([2-9]\d{2}){2}\d{4}$/.test(digits) : !/^\d{8,15}$/.test(digits))
    return { error: "El número no está completo o le sobran dígitos" };
  return { value: `+${digits}` };
}

/** "+52 33 1234 5678". Lo que no es un teléfono válido se deja igual. */
export function formatPhone(text: string) {
  const phone = parsePhone(text);
  if ("error" in phone || !phone.value) return text;
  const digits = phone.value.slice(1);
  const country = COUNTRY.exec(digits)![0];
  const local = digits.slice(country.length);
  const groups =
    country === "52" && /^(33|5[56]|81)/.test(local)
      ? local.replace(/^(..)(....)/, "$1 $2 ")
      : local.length === 8
        ? local.replace(/(\d{4})/, "$1 ")
        : local.replace(/(\d{3})(?=\d{2})/g, "$1 ");
  return `+${country} ${groups}`;
}

/** Condiciones de Prisma para buscar un teléfono, escrito con o sin espacios. */
export const phoneContains = (q: string) =>
  /^\+?[\d\s().-]*\d[\d\s().-]*$/.test(q) ? [{ phone: { contains: q.replace(/\D/g, "") } }] : [];
