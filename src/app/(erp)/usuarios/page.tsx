import { pageContext } from "@/core/context";
import { listParams } from "@/core/list";
import { can } from "@/core/permissions";
import { listMembers } from "@/modules/admin";
import { DataTable } from "@/ui/data-table";
import { Sheet } from "@/ui/sheet";

export default async function UsersPage({ searchParams }: PageProps<"/usuarios">) {
  const ctx = await pageContext("user.read");
  const params = await listParams(searchParams);
  const canWrite = can(ctx.permissions, "user.write");
  return (
    <Sheet
      fill
      title="Usuarios"
      action={canWrite && { href: "/usuarios/nuevo", label: "Nuevo usuario" }}
    >
      <DataTable
        path="/usuarios"
        params={params}
        {...await listMembers(ctx, params)}
        columns={[
          { label: "Nombre", render: (m) => m.user.name },
          { label: "Correo", render: (m) => m.user.email },
          { label: "Rol", render: (m) => m.role.name },
          {
            label: "Sucursales",
            render: (m) => (m.allBranches ? "Todas" : m.branches.map((b) => b.name).join(", ")),
          },
          { label: "Acceso", render: (m) => (m.active ? "Activo" : "Inactivo") },
        ]}
        rowHref={canWrite ? (m) => `/usuarios/${m.id}` : undefined}
      />
    </Sheet>
  );
}
