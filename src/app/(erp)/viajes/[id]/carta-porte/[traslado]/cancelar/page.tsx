import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { getTrip, tripWaybills } from "@/modules/distribution";
import { CancelForm } from "@/modules/invoicing";
import { Sheet } from "@/ui/sheet";

export default async function CancelWaybillPage({
  params,
}: PageProps<"/viajes/[id]/carta-porte/[traslado]/cancelar">) {
  const ctx = await pageContext("waybill.stamp");
  const { id, traslado } = await params;
  const trip = await getTrip(ctx, id);
  const waybill = (await tripWaybills(ctx, id)).find((w) => w.id === traslado);
  if (!trip || waybill?.status !== "STAMPED") notFound();
  return (
    <Sheet
      trail={[
        { href: "/viajes", label: "Viajes" },
        { href: `/viajes/${id}`, label: trip.folio },
      ]}
      title={`Cancelar ${waybill.folio} ante el SAT`}
    >
      <CancelForm
        id={traslado}
        replacement={waybill.replacement}
        isGlobal={false}
        successHref={`/viajes/${id}`}
      />
    </Sheet>
  );
}
