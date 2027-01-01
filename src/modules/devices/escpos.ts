/** Un renglón de papel: texto, dos columnas, una raya o espacio. */
export type PrintLine =
  | { text: string; center?: boolean; bold?: boolean; big?: boolean }
  | { left: string; right: string; bold?: boolean }
  | "---"
  | "";

/** Página de códigos 850, la de letras acentuadas que traen EPSON y compatibles. */
const PC850: Record<string, number> = {
  ...{ á: 0xa0, é: 0x82, í: 0xa1, ó: 0xa2, ú: 0xa3, ñ: 0xa4, ü: 0x81, "¿": 0xa8, "¡": 0xad },
  ...{ Á: 0xb5, É: 0x90, Í: 0xd6, Ó: 0xe0, Ú: 0xe9, Ñ: 0xa5, Ü: 0x9a, "×": 0x9e, "·": 0xfa },
  ...{ "°": 0xf8, ç: 0x87, Ç: 0x80, "½": 0xab, "¼": 0xac },
};

const ESC = 0x1b;
const GS = 0x1d;

function encode(text: string) {
  return [...text.normalize("NFC")].flatMap((c) => {
    const code = c.charCodeAt(0);
    // Un nombre no debe poder mandarle órdenes a la impresora.
    if (code < 0x20 || code === 0x7f) return [0x20];
    if (code < 0x7f) return [code];
    if (PC850[c]) return [PC850[c]];
    const plain = c.normalize("NFD").charCodeAt(0);
    return [plain >= 0x20 && plain < 0x7f ? plain : 0x3f];
  });
}

/** Parte en renglones sin cortar palabras, salvo las que no caben. */
export function wrap(text: string, width: number) {
  const rows = [""];
  for (let word of text.split(/\s+/)) {
    const row = rows[rows.length - 1];
    if (row && row.length + 1 + word.length <= width) {
      rows[rows.length - 1] = `${row} ${word}`;
      continue;
    }
    if (row) rows.push("");
    while (word.length > width) {
      rows[rows.length - 1] = word.slice(0, width);
      rows.push("");
      word = word.slice(width);
    }
    rows[rows.length - 1] = word;
  }
  return rows;
}

/** Lo que se manda a la impresora: los renglones y el corte. */
export function printData(columns: number, lines: PrintLine[]) {
  // Empieza de cero y con letras acentuadas.
  const out = [ESC, 0x40, ESC, 0x74, 2];
  const row = (text: string) => out.push(...encode(text), 0x0a);
  for (const line of lines) {
    if (line === "") row("");
    else if (line === "---") row("-".repeat(columns));
    else {
      out.push(ESC, 0x45, line.bold ? 1 : 0);
      if ("left" in line) {
        const room = columns - line.right.length - 1;
        // Si el importe no deja lugar, va solo en su renglón.
        const left = wrap(line.left, room > 8 ? room : columns);
        const last = room > 8 ? left.pop()! : "";
        left.forEach(row);
        row(last + line.right.padStart(columns - last.length));
      } else {
        out.push(ESC, 0x61, line.center ? 1 : 0, GS, 0x21, line.big ? 0x11 : 0);
        wrap(line.text, line.big ? Math.floor(columns / 2) : columns).forEach(row);
        out.push(ESC, 0x61, 0, GS, 0x21, 0);
      }
    }
  }
  out.push(ESC, 0x45, 0);
  // Avanza hasta la cuchilla y corta.
  out.push(GS, 0x56, 66, 3);
  return Uint8Array.from(out);
}

/** Pulso que abre el cajón conectado a la impresora. */
export const DRAWER_PULSE = Uint8Array.from([ESC, 0x70, 0, 25, 250]);
