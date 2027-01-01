import { pageContext } from "@/core/context";
import { TableForm } from "@/modules/pos";
import { Sheet } from "@/ui/sheet";

export default async function NewTablePage() {
  await pageContext("pos.supervise");
  return (
    <Sheet trail={[{ href: "/mesas", label: "Mesas" }]} title="Nueva mesa">
      <TableForm />
    </Sheet>
  );
}
