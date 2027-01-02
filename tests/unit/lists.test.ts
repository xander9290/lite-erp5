import { expect, test } from "vitest";
import { periods } from "@/core/dates";
import { listHref, listParams, matching, sortBy } from "@/core/list";

test("la dirección de una lista guarda búsqueda, orden y fechas", async () => {
  const query = {
    q: "a b",
    estado: "x",
    orden: "-total",
    desde: "2026-02-01",
    hasta: "2026-02-31",
  };
  const params = await listParams(Promise.resolve(query), ["estado"]);
  // El 31 de febrero no existe.
  expect(params).toMatchObject({ sort: "-total", from: "2026-02-01", to: "", page: 1 });
  expect(listHref("/ventas", params)).toBe("/ventas?estado=x&q=a+b&desde=2026-02-01&orden=-total");
  expect(listHref("/ventas", { q: "", page: 1, filters: { estado: "" } })).toBe("/ventas");
});

test("las búsquedas fijadas se juntan, y lo que se escribe va solo", async () => {
  const params = await listParams(Promise.resolve({ fija: ["ana", " ", "luis, hijo"] }));
  expect(listHref("/ventas", params)).toBe("/ventas?fija=ana&fija=luis%2C+hijo");
  const found = (q: string) => matching({ ...params, q }, (name) => [{ name }]);
  expect(found("")).toEqual({ OR: [{ name: "ana" }, { name: "luis, hijo" }] });
  expect(found("eva")).toEqual({ OR: [{ name: "eva" }] });
  expect(matching({ q: "", page: 1, filters: {} }, (name) => [{ name }])).toEqual({});
  expect((await listParams(Promise.resolve({ fija: "ana" }))).tags).toEqual(["ana"]);
});

test("solo se ordena por las columnas permitidas", () => {
  const sort = (by?: string) =>
    sortBy({ q: "", page: 1, filters: {}, sort: by }, { total: (dir) => ({ total: dir }) }, [
      { total: "asc" as const },
    ]);
  expect(sort("-total")[0]).toEqual({ total: "desc" });
  expect(sort("total")).toHaveLength(2);
  for (const by of [undefined, "costo", "constructor", "--total"]) expect(sort(by)).toHaveLength(1);
});

test("los periodos cubren semanas de lunes a domingo y meses completos", () => {
  expect(periods("2027-01-03")).toEqual([
    { label: "Hoy", from: "2027-01-03", to: "2027-01-03" },
    { label: "Esta semana", from: "2026-12-28", to: "2027-01-03" },
    { label: "Este mes", from: "2027-01-01", to: "2027-01-31" },
    { label: "Mes pasado", from: "2026-12-01", to: "2026-12-31" },
    { label: "Este año", from: "2027-01-01", to: "2027-12-31" },
  ]);
});
