import { pageContext } from "@/core/context";
import { BranchForm } from "@/modules/admin";
import { Sheet } from "@/ui/sheet";

export default async function NewBranchPage() {
  await pageContext("company.write");
  return (
    <Sheet trail={[{ href: "/sucursales", label: "Sucursales" }]} title="Nueva sucursal">
      <BranchForm />
    </Sheet>
  );
}
