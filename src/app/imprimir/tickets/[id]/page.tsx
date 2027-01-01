import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { ticketReceipt } from "@/modules/sales";
import { Receipt } from "../../receipt";

export default async function PrintTicketPage({ params }: PageProps<"/imprimir/tickets/[id]">) {
  const ctx = await pageContext("pos.use");
  const receipt = await ticketReceipt(ctx, (await params).id);
  if (!receipt) notFound();
  return <Receipt {...receipt} />;
}
