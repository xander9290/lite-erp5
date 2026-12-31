import { pageContext } from "@/core/context";
import { branchOptions, NewUserForm, roleOptions } from "@/modules/admin";
import { Sheet } from "@/ui/sheet";

export default async function NewUserPage() {
  const ctx = await pageContext("user.write");
  return (
    <Sheet trail={[{ href: "/usuarios", label: "Usuarios" }]} title="Nuevo usuario">
      <NewUserForm roles={await roleOptions(ctx)} branches={await branchOptions(ctx)} />
    </Sheet>
  );
}
