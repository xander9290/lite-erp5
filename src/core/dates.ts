const dateTime = new Intl.DateTimeFormat("es-MX", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "America/Mexico_City",
});

export const formatDateTime = (value: Date) => dateTime.format(value);

const isoDate = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" });

/** Hoy en México, como "2026-12-31". */
export const today = () => isoDate.format(new Date());

/** Columnas `@db.Date`: sin hora ni zona, como "2026-12-31". */
export const dateText = (value: Date | null) => value?.toISOString().slice(0, 10) ?? "";
