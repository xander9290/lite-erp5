const dateTime = new Intl.DateTimeFormat("es-MX", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "America/Mexico_City",
});

export const formatDateTime = (value: Date) => dateTime.format(value);

const isoDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Mexico_City",
});

/** Día en México de una fecha con hora, como "2026-12-31". */
export const dayOf = (value: Date) => isoDate.format(value);

/** Hoy en México. */
export const today = () => dayOf(new Date());

/** "2026-12-31" como "31/12/2026"; otro texto se deja igual. */
export const showDate = (iso: string) => iso.replace(/^(\d{4})-(\d{2})-(\d{2})$/, "$3/$2/$1");

/** Columnas `@db.Date`: sin hora ni zona, como "2026-12-31". */
export const dateText = (value: Date | null) => value?.toISOString().slice(0, 10) ?? "";

/** La misma fecha para mostrarse, como "31/12/2026". */
export const dateLabel = (value: Date | null) => showDate(dateText(value));

export const utc = (iso: string) => new Date(`${iso}T00:00:00Z`);
const iso = (date: Date) => date.toISOString().slice(0, 10);

/** ¿Es una fecha que existe, escrita como "2026-12-31"? */
export const isIsoDate = (text: string) =>
  /^[12]\d{3}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(+utc(text)) && iso(utc(text)) === text;

export function addDays(day: string, n: number) {
  const date = utc(day);
  date.setUTCDate(date.getUTCDate() + n);
  return iso(date);
}

/** Conserva el día, o el último del mes si no existe. */
export function addMonths(day: string, n: number) {
  const date = utc(day);
  const wanted = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + n);
  const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(wanted, last));
  return iso(date);
}

/** Lunes de la semana de un día. */
export const monday = (day: string) => addDays(day, -((utc(day).getUTCDay() + 6) % 7));

/** Rangos de fechas más usados, alrededor de `day`. */
export function periods(day: string) {
  const month = `${day.slice(0, 7)}-01`;
  const year = day.slice(0, 4);
  return [
    { label: "Hoy", from: day, to: day },
    { label: "Esta semana", from: monday(day), to: addDays(monday(day), 6) },
    { label: "Este mes", from: month, to: addDays(addMonths(month, 1), -1) },
    { label: "Mes pasado", from: addMonths(month, -1), to: addDays(month, -1) },
    { label: "Este año", from: `${year}-01-01`, to: `${year}-12-31` },
  ];
}
