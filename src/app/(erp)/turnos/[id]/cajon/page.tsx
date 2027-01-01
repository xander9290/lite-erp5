import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { DrawerForm, getShift } from "@/modules/pos";
import { Sheet } from "@/ui/sheet";

export default async function DrawerPage({ params }: PageProps<"/turnos/[id]/cajon">) {
  const ctx = await pageContext("pos.supervise");
  const { id } = await params;
  const shift = await getShift(ctx, id);
  if (!shift || shift.closedAt || !shift.canSupervise || !shift.hasDrawer) notFound();
  return (
    <Sheet
      trail={[
        { href: "/turnos", label: "Turnos" },
        { href: `/turnos/${id}`, label: shift.folio },
      ]}
      title="Abrir cajón"
    >
      <DrawerForm shiftId={id} />
    </Sheet>
  );
}
