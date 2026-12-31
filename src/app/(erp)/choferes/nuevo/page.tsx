import { pageContext } from "@/core/context";
import { memberOptions } from "@/modules/admin";
import { DriverForm } from "@/modules/fleet";
import { Sheet } from "@/ui/sheet";

export default async function NewDriverPage() {
  const ctx = await pageContext("fleet.write");
  return (
    <Sheet trail={[{ href: "/choferes", label: "Choferes" }]} title="Nuevo chofer">
      <DriverForm members={await memberOptions(ctx)} />
    </Sheet>
  );
}
