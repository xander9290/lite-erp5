import { expect, test } from "vitest";
import { optionalState } from "@/core/fields";
import { parseDate } from "@/ui/date-field";
import { cleanNumber, formatNumber } from "@/ui/number-field";

test("los números se muestran con formato", () => {
  expect(formatNumber("1250.5", "money")).toBe("$1,250.50");
  expect(formatNumber("0.1234", "money")).toBe("$0.1234");
  expect(formatNumber("1234567", "quantity")).toBe("1,234,567");
  expect(formatNumber("16.0000", "percent")).toBe("16 %");
  expect(formatNumber("-3.5", "number")).toBe("−3.5");
  expect(formatNumber("", "money")).toBe("");
  expect(formatNumber("abc", "money")).toBe("abc");
});

test("al escribir solo quedan los decimales del tipo", () => {
  expect(cleanNumber("$1,250.509", 2)).toBe("1250.50");
  expect(cleanNumber("2.5", 0)).toBe("2");
  expect(cleanNumber("-4", 4)).toBe("4");
  expect(cleanNumber("-4", 4, true)).toBe("-4");
  expect(cleanNumber("12.", 2)).toBe("12.");
});

test("las fechas se entienden como día, mes y año", () => {
  expect(parseDate("3/5/27")).toBe("2027-05-03");
  expect(parseDate("03-05-2027")).toBe("2027-05-03");
  expect(parseDate("03052027")).toBe("2027-05-03");
  expect(parseDate("31/02/2027")).toBeUndefined();
  expect(parseDate("3/5")).toBeUndefined();
  expect(parseDate("3/5/0000")).toBeUndefined();
});

test("el estado sale de la lista o queda vacío", () => {
  expect(optionalState.parse("Jalisco")).toBe("Jalisco");
  expect(optionalState.parse("")).toBeNull();
  expect(optionalState.safeParse("Texas").success).toBe(false);
});
