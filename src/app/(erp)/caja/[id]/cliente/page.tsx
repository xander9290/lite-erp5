import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { can } from "@/core/permissions";
import { getTicket, TicketCustomerForm } from "@/modules/sales";
import { Related } from "@/ui/related";
import { Sheet } from "@/ui/sheet";

export default async function TicketCustomerPage({ params }: PageProps<"/caja/[id]/cliente">) {
  const ctx = await pageContext("pos.use");
  const { id } = await params;
  const sale = await getTicket(ctx, id);
  if (!sale?.isGeneric || sale.cancelled) notFound();
  return (
    <Sheet
      trail={[
        { href: "/caja", label: "Vender" },
        { href: `/caja/${id}`, label: sale.folio },
      ]}
      title="Cambiar cliente"
      tools={
        can(ctx.permissions, "contact.write") && (
          <Related items={[{ href: "/contactos/clientes/nuevo", label: "Nuevo cliente" }]} />
        )
      }
    >
      <TicketCustomerForm id={id} />
    </Sheet>
  );
}
