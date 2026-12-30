import { pageContext } from "@/core/context";
import { listParams } from "@/core/list";
import { can } from "@/core/permissions";
import { listRoles } from "@/modules/admin";
import { DataTable } from "@/ui/data-table";
import { Sheet } from "@/ui/sheet";

export default async function RolesPage({ searchParams }: PageProps<"/roles">) {
  const ctx = await pageContext("role.read");
  const params = await listParams(searchParams);
  const canWrite = can(ctx.permissions, "role.write");
  return (
    <Sheet fill
        title="Roles"
        action={canWrite && { href: "/roles/nuevo", label: "Nuevo rol" }}>
      <DataTable
        path="/roles"
        params={params}
        {...await listRoles(ctx, params)}
        columns={[
          { label: "Nombre", render: (r) => r.name },
          {
            label: "Permisos",
            render: (r) => (r.permissions.includes("*") ? "Todos" : r.permissions.length),
          },
          { label: "Usuarios", render: (r) => r._count.memberships },
        ]}
        rowHref={canWrite ? (r) => `/roles/${r.id}` : undefined}
      />
    </Sheet>
  );
}
