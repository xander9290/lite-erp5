import { expect, test } from "vitest";
import { formatDateTime } from "@/core/dates";
import { excelCell } from "@/core/excel";
import { listHref, listParams, pageArgs } from "@/core/list";
import { formatMoney } from "@/core/money";

test("los importes y cantidades se exportan como números, con su unidad", () => {
  expect(excelCell(formatMoney("1234.5"), true)).toMatchObject({
    value: 1234.5,
    format: '"$"#,##0.00',
  });
  expect(excelCell(formatMoney("-0.125"), true)).toMatchObject({ value: -0.125 });
  expect(excelCell("Faltan $20.00 · falta el motivo", true)).toMatchObject({ value: -20 });
  expect(excelCell("Sobran $5.00", true)).toMatchObject({ value: 5 });
  expect(excelCell("+5 pza", true)).toMatchObject({ value: 5, format: '#,##0" pza"' });
  expect(excelCell("12.50 %", true)).toMatchObject({ value: 12.5, format: '#,##0.00" %"' });
  expect(excelCell("1/2", true)).toMatchObject({ type: String });
  expect(excelCell("", true)).toBeNull();
});

test("las fechas se exportan como fechas y los códigos como texto", () => {
  expect(excelCell("31/12/2026", false)?.value).toEqual(new Date("2026-12-31T00:00:00Z"));
  // Con la hora de México, que es la que se ve en pantalla.
  expect(excelCell(formatDateTime(new Date("2027-01-01T02:05:00Z")), false)?.value).toEqual(
    new Date("2026-12-31T20:05:00Z"),
  );
  expect(excelCell("12/31/2026", false)).toMatchObject({ type: String });
  expect(excelCell("00123", false)).toEqual({ type: String, value: "00123" });
});

test("exportar pide todo lo filtrado, sin paginar", async () => {
  const params = await listParams(Promise.resolve({ q: "a", page: "3", exportar: "1" }));
  expect(pageArgs(params)).toEqual({ skip: 0, take: 5000 });
  expect(listHref("/ventas", { ...params, page: 1 })).toBe("/ventas?q=a&exportar=1");
});
