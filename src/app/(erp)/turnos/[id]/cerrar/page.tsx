import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { CloseShiftForm, getShift } from "@/modules/pos";
import { Sheet } from "@/ui/sheet";

export default async function CloseShiftPage({ params }: PageProps<"/turnos/[id]/cerrar">) {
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
      title="Cerrar turno"
    >
      <CloseShiftForm id={id} />
    </Sheet>
  );
}
