import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { DifferenceForm, getShift } from "@/modules/pos";
import { Amounts } from "@/ui/document-view";
import { Sheet } from "@/ui/sheet";

export default async function DifferencePage({ params }: PageProps<"/turnos/[id]/motivo">) {
  const ctx = await pageContext("pos.use");
  const { id } = await params;
  const shift = await getShift(ctx, id);
  if (!shift?.lacksReason || !shift.canWork) notFound();
  return (
    <Sheet
      trail={[
        { href: "/turnos", label: "Turnos" },
        { href: `/turnos/${id}`, label: shift.folio },
      ]}
      title="Motivo de la diferencia"
    >
      <Amounts items={shift.summary!} />
      <DifferenceForm id={id} />
    </Sheet>
  );
}
