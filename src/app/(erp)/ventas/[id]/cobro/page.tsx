import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { today } from "@/core/dates";
import { getSale, PaymentForm } from "@/modules/sales";
import { Sheet } from "@/ui/sheet";

export default async function SalePaymentPage({ params }: PageProps<"/ventas/[id]/cobro">) {
  const ctx = await pageContext("sale.collect");
  const { id } = await params;
  const sale = await getSale(ctx, id);
  if (sale?.status !== "CONFIRMED" || !sale.balanceSign) notFound();
  const refund = sale.balanceSign < 0;
  return (
    <Sheet
      trail={[
        { href: "/ventas", label: "Ventas" },
        { href: `/ventas/${id}`, label: sale.folio },
      ]}
      title={refund ? "Reembolsar" : "Cobrar"}
    >
      <PaymentForm saleId={id} balance={sale.balanceText} refund={refund} today={today()} />
    </Sheet>
  );
}
