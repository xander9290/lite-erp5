import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { can, permissionKeys } from "@/core/permissions";
import { getRole, RoleForm } from "@/modules/admin";
import { Sheet } from "@/ui/sheet";

/** Con `?desde=<id>` parte de una copia de ese rol. */
export default async function NewRolePage({ searchParams }: PageProps<"/roles/nuevo">) {
  const ctx = await pageContext("role.write");
  const { desde } = await searchParams;
  const source = typeof desde === "string" ? await getRole(ctx, desde) : undefined;
  if (source === null) notFound();
  return (
    <Sheet trail={[{ href: "/roles", label: "Roles" }]} title="Nuevo rol">
      <RoleForm
        role={
          source && {
            name: `Copia de ${source.name}`,
            permissions: permissionKeys.filter((p) => can(source.permissions, p)),
          }
        }
      />
    </Sheet>
  );
}
