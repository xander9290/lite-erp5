import { pageContext } from "@/core/context";
import { BridgeForm } from "@/modules/devices";
import { Sheet } from "@/ui/sheet";

export default async function NewBridgePage() {
  await pageContext("pos.supervise");
  return (
    <Sheet trail={[{ href: "/puentes", label: "Puentes" }]} title="Nuevo puente">
      <BridgeForm />
    </Sheet>
  );
}
