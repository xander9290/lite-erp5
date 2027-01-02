import { utc } from "./dates";

/** Lo más que admite una celda de Excel. */
const MAX_TEXT = 32_767;

/** Lo que muestra una lista, como celda de Excel: número, fecha o texto. */
export function excelCell(text: string, numeric: boolean) {
  const shown = text.trim();
  if (!shown) return null;
  if (numeric) {
    // "−$1,234.50", "Faltan $20.00", "+5 pza" o "10 %": el número, y su unidad en el formato.
    const match = /^(-|−|\+|Faltan |Sobran )?(\$?)(\d[\d,]*)(?:\.(\d+))?(\s.*)?$/.exec(shown);
    if (match) {
      const [, sign, currency, whole, decimals = "", unit = ""] = match;
      const value = Number(`${whole.replaceAll(",", "")}.${decimals}`);
      return {
        type: Number,
        value: sign && !/[+S]/.test(sign) ? -value : value,
        format:
          (currency && '"$"') +
          "#,##0" +
          (decimals && `.${"0".repeat(decimals.length)}`) +
          (unit && `"${unit.replaceAll('"', "")}"`),
      };
    }
  }
  return excelDate(shown) ?? { type: String, value: shown.slice(0, MAX_TEXT) };
}

/** "31/12/2026", o con hora como la escribe `formatDateTime`: "31/12/26, 3:45 p.m.". */
function excelDate(text: string) {
  const match =
    /^(\d{1,2})\/(\d{1,2})\/(?:(\d{4})|(\d{2}), (\d{1,2}):(\d{2})(?::(\d{2}))?\s([ap])\.?\s?m\.?)$/.exec(
      text,
    );
  if (!match) return null;
  const [, day, month, year, short, hour, minute, second = "0", half] = match;
  const value = utc(`${year ?? `20${short}`}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`);
  if (value.getUTCDate() !== Number(day)) return null;
  if (half) value.setUTCHours((Number(hour) % 12) + (half === "p" ? 12 : 0), +minute, +second);
  return { type: Date, value, format: half ? "dd/mm/yyyy hh:mm" : "dd/mm/yyyy" };
}
