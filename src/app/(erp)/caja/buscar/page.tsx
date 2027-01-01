import { pageContext } from "@/core/context";
import { FindTicketForm } from "@/modules/sales";
import { Sheet } from "@/ui/sheet";

export default async function FindTicketPage() {
  await pageContext("pos.use");
  return (
    <Sheet trail={[{ href: "/caja", label: "Vender" }]} title="Buscar ticket">
      <FindTicketForm />
    </Sheet>
  );
}
