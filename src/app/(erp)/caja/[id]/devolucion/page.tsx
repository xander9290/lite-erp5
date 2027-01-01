import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { myShift, openShifts } from "@/modules/pos";
import { getTicket, TicketReturnForm } from "@/modules/sales";
import { Sheet } from "@/ui/sheet";

export default async function TicketReturnPage({ params }: PageProps<"/caja/[id]/devolucion">) {
  const ctx = await pageContext("pos.supervise");
  const { id } = await params;
  const sale = await getTicket(ctx, id);
  if (!sale || sale.cancelled) notFound();
  const shifts = await openShifts(ctx, sale.branch.id);
  const mine = (await myShift(ctx))?.id;
  return (
    <Sheet
      trail={[
        { href: "/caja", label: "Vender" },
        { href: `/caja/${id}`, label: sale.folio },
      ]}
      title="Devolver"
    >
      {shifts.length ? (
        <TicketReturnForm
          id={id}
          lines={sale.lines
            .filter((l) => l.left !== "0")
            .map(({ id, name, left, decimals }) => ({ id, label: name, left, decimals }))}
          shifts={shifts}
          shiftId={shifts.find((s) => s.value === mine || shifts.length === 1)?.value ?? ""}
          method={sale.method === "CARD" ? "CREDIT_CARD" : sale.method}
        />
      ) : (
        <p className="p-4 text-sm">
          El reembolso sale de un turno abierto y no hay ninguno en {sale.branch.name}.
        </p>
      )}
    </Sheet>
  );
}
