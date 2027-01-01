import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { billReceipt } from "@/modules/sales";
import { Receipt } from "../../receipt";

export default async function PrintBillPage({ params }: PageProps<"/imprimir/cuentas/[id]">) {
  const ctx = await pageContext("pos.order");
  const receipt = await billReceipt(ctx, (await params).id);
  if (!receipt) notFound();
  return <Receipt {...receipt} />;
}
