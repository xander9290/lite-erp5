import { z } from "zod";
import { TAX_REGIMES } from "@/core/sat";
import { optionalText, requiredText, satKey } from "@/core/fields";
import { permissionKeys, withImplied } from "@/core/permissions";

const name = z.string().trim().min(1, "Escribe un nombre").max(120);

export const companySchema = z.object({
  name,
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{2,8}$/, "Usa de 2 a 8 letras o números, sin espacios"),
  taxId: z.string().trim().toUpperCase().max(20),
  legalName: optionalText(250).default(null),
  taxRegime: satKey(
    new RegExp(`^(${Object.keys(TAX_REGIMES).join("|")})$`),
    "Elige un régimen de la lista",
  ),
  fiscalZip: satKey(/^\d{5}$/, "Son 5 dígitos"),
});

export const roleSchema = z.object({
  name,
  permissions: z
    .array(z.enum(permissionKeys))
    .min(1, "Elige al menos un permiso")
    .transform(withImplied),
});

export const newUserSchema = z.object({
  name,
  email: z.string().trim().toLowerCase().pipe(z.email("Correo no válido")),
  password: z.string().min(10, "Mínimo 10 caracteres").max(128),
  roleId: z.string().min(1, "Elige un rol"),
});

export const memberSchema = z.object({
  roleId: z.string().min(1, "Elige un rol"),
  active: z.boolean(),
});

export const customFieldSchema = z
  .object({
    entity: z.enum(["CONTACT", "PRODUCT"], "Elige dónde aparece"),
    label: requiredText("Escribe un nombre", 60),
    type: z.enum(["TEXT", "NUMBER", "DATE", "BOOLEAN", "SELECT"], "Elige un tipo"),
    options: z.array(z.object({ value: requiredText("Escribe la opción", 100) })).max(100),
    required: z.boolean(),
    /** Vacío lo pone al final. */
    position: z
      .string()
      .trim()
      .regex(/^\d{0,4}$/, "Escribe un número entero"),
    active: z.boolean(),
  })
  .refine((f) => f.type !== "SELECT" || f.options.length > 0, {
    message: "Agrega al menos una opción",
    path: ["options"],
  })
  .refine((f) => new Set(f.options.map((o) => o.value)).size === f.options.length, {
    message: "Hay opciones repetidas",
    path: ["options"],
  });

export type CustomFieldValues = z.input<typeof customFieldSchema>;
export type CustomFieldInput = z.output<typeof customFieldSchema>;
export type CompanyInput = z.output<typeof companySchema>;
/** Los datos fiscales pueden llegar después. */
export type NewCompanyInput = Pick<CompanyInput, "name" | "code" | "taxId"> & Partial<CompanyInput>;
export type RoleInput = z.output<typeof roleSchema>;
export type NewUserInput = z.output<typeof newUserSchema>;
export type MemberInput = z.output<typeof memberSchema>;
