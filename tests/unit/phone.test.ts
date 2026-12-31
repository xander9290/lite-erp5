import { expect, test } from "vitest";
import { formatPhone, parsePhone, phoneContains } from "@/core/phone";

test("limpia cualquier forma de escribir un teléfono de México", () => {
  for (const typed of [
    "3312345678",
    "33 1234 5678",
    "(33) 1234-5678",
    "+52 33 1234 5678",
    "52 33 1234 5678",
    "+52 1 33 1234 5678",
    "01 33 1234 5678",
    "044 33 1234 5678",
    "0052 33 1234 5678",
  ])
    expect(parsePhone(typed), typed).toEqual({ value: "+523312345678" });
  expect(parsePhone("  ")).toEqual({ value: "" });
});

test("da formato según la lada y el país", () => {
  expect(formatPhone("+523312345678")).toBe("+52 33 1234 5678");
  expect(formatPhone("2221234567")).toBe("+52 222 123 4567");
  expect(formatPhone("+13055550123")).toBe("+1 305 555 0123");
  expect(formatPhone("+34912345678")).toBe("+34 912 345 678");
  expect(formatPhone("+50222345678")).toBe("+502 2234 5678");
  expect(formatPhone("555")).toBe("555");
  expect(formatPhone("")).toBe("");
});

test("rechaza claves que no existen y números incompletos", () => {
  const error = (typed: string) => (parsePhone(typed) as { error?: string }).error;
  expect(error("210 123 4567")).toBe("La lada 210 no existe");
  expect(error("+999 1234 5678")).toBe("La clave de país +999 no existe");
  expect(error("1234 5678")).toBe("Escribe los 10 dígitos, con lada");
  expect(error("+52 33 1234 567")).toBe("Escribe los 10 dígitos, con lada");
  expect(error("+1 305 555 012")).toBe("El número no está completo o le sobran dígitos");
  expect(error("33 1234 567a")).toBe("Solo números, como 33 1234 5678");
});

test("busca por dígitos solo cuando se escribe un teléfono", () => {
  expect(phoneContains("33 12-34")).toEqual([{ phone: { contains: "331234" } }]);
  expect(phoneContains("Taller 2")).toEqual([]);
});
