import { listParams } from "@/core/list";
import { StampSheet } from "@/modules/invoicing";

export default async function StampPaymentPage({
  params,
  searchParams,
}: PageProps<"/ventas/[id]/complemento/[cobro]">) {
  const { id, cobro } = await params;
  const { filters } = await listParams(searchParams, ["sustituye"]);
  return (
    <StampSheet
      target={{
        kind: "PAYMENT",
        saleId: id,
        replacesId: filters.sustituye || null,
        paymentId: cobro,
      }}
    />
  );
}
