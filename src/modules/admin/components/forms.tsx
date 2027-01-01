"use client";
import { z } from "zod";
import { authClient } from "@/core/auth-client";
import { Form, type Option } from "@/ui/form";
import {
  createCompany,
  createRole,
  createUser,
  updateCompany,
  updateMember,
  updateRole,
  saveBranch,
} from "../actions";
import { PermissionMatrix } from "./permission-matrix";
import { regimeOptions, stateOptions } from "@/core/sat";
import {
  branchSchema,
  companySchema,
  memberSchema,
  newPassword,
  newUserSchema,
  roleSchema,
  type BranchValues,
} from "../schemas";

type CompanyValues = z.input<typeof companySchema>;
type RoleValues = z.input<typeof roleSchema>;
type MemberValues = z.input<typeof memberSchema>;

/** Sin `company`, crea una empresa nueva. */
export function CompanyForm({ company }: { company?: CompanyValues }) {
  return (
    <Form
      schema={companySchema}
      defaultValues={company ?? { name: "", code: "", taxId: "" }}
      fields={[
        { name: "name", label: "Nombre" },
        {
          name: "code",
          label: "Código",
          help: "Corto y único, como DEMO. Identifica a la empresa en el sistema; no va en los folios.",
        },
        {
          name: "taxId",
          label: "RFC o identificación fiscal",
          help: "Opcional, salvo para facturar.",
        },
        ...(company
          ? [
              {
                name: "legalName" as const,
                label: "Razón social",
                section: "Datos para facturar",
                help: "Como en tu constancia de situación fiscal, sin S.A. de C.V.",
              },
              {
                name: "taxRegime" as const,
                label: "Régimen fiscal",
                type: "search" as const,
                options: regimeOptions,
              },
              { name: "fiscalZip" as const, label: "Código postal fiscal" },
              {
                name: "labelFormat" as const,
                label: "Código de etiquetas",
                section: "Báscula que imprime etiquetas",
                help: "Como 20PPPPPKKKKKC: P es la clave del producto (su SKU), K su peso en gramos o I su importe en centavos, y C el dígito de control. Vacío si no usas.",
              },
            ]
          : []),
      ]}
      onSubmit={company ? updateCompany : createCompany}
      successHref={company ? undefined : "/empresa"}
    />
  );
}

export function BranchForm({ id, branch }: { id?: string; branch?: BranchValues }) {
  return (
    <Form
      schema={branchSchema}
      defaultValues={
        branch ?? { name: "", code: "", address: "", state: "", zip: "", active: true }
      }
      fields={[
        { name: "name", label: "Nombre" },
        {
          name: "code",
          label: "Código",
          help: "Encabeza los folios de sus documentos, como MTZ/VTA/00001. Un código nuevo empieza su numeración.",
        },
        { name: "address", label: "Dirección", help: "Opcional; sale en las ventas impresas." },
        {
          name: "state",
          label: "Estado",
          type: "search",
          options: stateOptions,
          help: "Con el código postal, lo pide la Carta Porte.",
        },
        {
          name: "zip",
          label: "Código postal",
          help: "Lugar de expedición de sus facturas. Vacío usa el de la empresa.",
        },
        ...(branch
          ? [
              {
                name: "active" as const,
                label: "Activa",
                type: "checkbox" as const,
                help: "Desactívala para archivarla. Debe quedar sin almacenes activos.",
              },
            ]
          : []),
      ]}
      onSubmit={(values) => saveBranch({ id: id ?? null, values })}
      successHref={id ? undefined : (savedId) => `/sucursales/${savedId}`}
    />
  );
}

/** Con una sola sucursal no hay nada que elegir. */
const branchFields = (branches: Option[]) =>
  branches.length > 1
    ? [
        {
          name: "allBranches" as const,
          label: "Todas las sucursales",
          type: "checkbox" as const,
          help: "También las que se abran después.",
        },
        {
          name: "branchIds" as const,
          label: "Sucursales",
          type: "tags" as const,
          options: branches,
          when: (form: { watch: (name: "allBranches") => boolean }) => !form.watch("allBranches"),
          help: "Donde puede capturar, confirmar y cancelar.",
        },
      ]
    : [];

export function RoleForm({ id, role }: { id?: string; role?: RoleValues }) {
  return (
    <Form
      schema={roleSchema}
      defaultValues={role ?? { name: "", permissions: [] }}
      fields={[
        { name: "name", label: "Nombre" },
        {
          name: "permissions",
          label: "Permisos",
          type: "custom",
          render: (form) => <PermissionMatrix form={form} />,
        },
      ]}
      onSubmit={(values) => (id ? updateRole({ id, ...values }) : createRole(values))}
      successHref={id ? undefined : (savedId) => `/roles/${savedId}`}
    />
  );
}

export function NewUserForm({ roles, branches }: { roles: Option[]; branches: Option[] }) {
  return (
    <Form
      schema={newUserSchema}
      defaultValues={{
        name: "",
        email: "",
        password: "",
        roleId: "",
        allBranches: branches.length < 2,
        branchIds: [],
      }}
      fields={[
        { name: "name", label: "Nombre" },
        { name: "email", label: "Correo", type: "email", autoComplete: "off" },
        {
          name: "password",
          label: "Contraseña inicial",
          type: "password",
          autoComplete: "new-password",
          help: "Si el correo ya tiene cuenta, conserva su nombre y contraseña actuales.",
        },
        { name: "roleId", label: "Rol", type: "search", options: roles },
        ...branchFields(branches),
      ]}
      onSubmit={createUser}
      successHref={(id) => `/usuarios/${id}`}
    />
  );
}

export function MemberForm({
  id,
  member,
  roles,
  branches,
}: {
  id: string;
  member: MemberValues;
  roles: Option[];
  branches: Option[];
}) {
  return (
    <Form
      schema={memberSchema}
      defaultValues={member}
      fields={[
        { name: "roleId", label: "Rol", type: "search", options: roles },
        ...branchFields(branches),
        {
          name: "active",
          label: "Puede entrar a esta empresa",
          type: "checkbox",
        },
      ]}
      onSubmit={(values) => updateMember({ id, values })}
    />
  );
}

const passwordSchema = z.object({
  currentPassword: z.string().min(1, "Escribe tu contraseña actual"),
  newPassword: newPassword,
});

export function PasswordForm() {
  return (
    <Form
      schema={passwordSchema}
      defaultValues={{ currentPassword: "", newPassword: "" }}
      fields={[
        {
          name: "currentPassword",
          label: "Contraseña actual",
          type: "password",
          autoComplete: "current-password",
        },
        {
          name: "newPassword",
          label: "Contraseña nueva",
          type: "password",
          autoComplete: "new-password",
        },
      ]}
      onSubmit={async (values) => {
        const { error } = await authClient.changePassword({
          ...values,
          revokeOtherSessions: true,
        });
        return error ? { error: "La contraseña actual no es correcta." } : {};
      }}
    />
  );
}

const loginSchema = z.object({
  email: z.email("Correo no válido"),
  password: z.string().min(1, "Escribe tu contraseña"),
});

export function LoginForm() {
  return (
    <Form
      schema={loginSchema}
      defaultValues={{ email: "", password: "" }}
      fields={[
        {
          name: "email",
          label: "Correo",
          type: "email",
          autoComplete: "username",
        },
        {
          name: "password",
          label: "Contraseña",
          type: "password",
          autoComplete: "current-password",
        },
      ]}
      submitLabel="Entrar"
      onSubmit={async (values) => {
        const { error } = await authClient.signIn.email(values);
        if (!error) return {};
        return {
          error:
            error.status === 429
              ? "Demasiados intentos. Espera un momento."
              : "Correo o contraseña incorrectos.",
        };
      }}
      successHref="/"
    />
  );
}
