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
} from "../actions";
import { PermissionMatrix } from "./permission-matrix";
import { regimeOptions } from "@/core/sat";
import { companySchema, memberSchema, newUserSchema, roleSchema } from "../schemas";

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
          help: "Encabeza los folios de sus documentos, como DEMO-VTA-00001. Un cambio solo afecta folios nuevos.",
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
            ]
          : []),
      ]}
      onSubmit={company ? updateCompany : createCompany}
      successHref={company ? undefined : "/empresa"}
    />
  );
}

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
      successHref={(savedId) => (id ? undefined : `/roles/${savedId}`)}
    />
  );
}

export function NewUserForm({ roles }: { roles: Option[] }) {
  return (
    <Form
      schema={newUserSchema}
      defaultValues={{ name: "", email: "", password: "", roleId: "" }}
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
}: {
  id: string;
  member: MemberValues;
  roles: Option[];
}) {
  return (
    <Form
      schema={memberSchema}
      defaultValues={member}
      fields={[
        { name: "roleId", label: "Rol", type: "search", options: roles },
        {
          name: "active",
          label: "Puede entrar a esta empresa",
          type: "checkbox",
        },
      ]}
      onSubmit={(values) => updateMember({ id, ...values })}
    />
  );
}

const passwordSchema = z.object({
  currentPassword: z.string().min(1, "Escribe tu contraseña actual"),
  newPassword: newUserSchema.shape.password,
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
