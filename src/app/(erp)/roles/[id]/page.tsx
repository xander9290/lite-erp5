import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { can } from "@/core/permissions";
import { permissionKeys } from "@/core/permissions";
import { getRole, RoleForm, HistoryButton } from "@/modules/admin";
import { Sheet } from "@/ui/sheet";

export default async function RolePage({ params }: PageProps<"/roles/[id]">) {
  const ctx = await pageContext("role.write");
  const role = await getRole(ctx, (await params).id);
  if (!role) notFound();
  return (
    <Sheet
      create="/roles/nuevo"
      trail={[{ href: "/roles", label: "Roles" }]}
      tools={can(ctx.permissions, "audit.read") && <HistoryButton entity="role" id={role.id} />}
      title={role.name}
      action={{ href: `/roles/nuevo?desde=${role.id}`, label: "Duplicar" }}
    >
      {role.permissions.includes("*") ? (
        <p className="p-4 text-sm">Este rol tiene todos los permisos y no se puede editar.</p>
      ) : (
        <RoleForm
          id={role.id}
          role={{
            name: role.name,
            permissions: permissionKeys.filter((p) => role.permissions.includes(p)),
          }}
        />
      )}
    </Sheet>
  );
}
