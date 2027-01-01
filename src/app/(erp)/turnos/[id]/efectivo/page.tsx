import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { CashMoveForm, getShift } from "@/modules/pos";
import { Sheet } from "@/ui/sheet";

export default async function CashMovePage({ params }: PageProps<"/turnos/[id]/efectivo">) {
  const ctx = await pageContext("pos.use");
  const { id } = await params;
  const shift = await getShift(ctx, id);
  if (!shift || shift.closedAt || !shift.canWork) notFound();
  return (
    <Sheet
      trail={[
        { href: "/turnos", label: "Turnos" },
        { href: `/turnos/${id}`, label: shift.folio },
      ]}
      title={shift.canSupervise ? "Entrada o retiro" : "Entrada de efectivo"}
    >
      <CashMoveForm shiftId={id} canWithdraw={shift.canSupervise} />
    </Sheet>
  );
}
