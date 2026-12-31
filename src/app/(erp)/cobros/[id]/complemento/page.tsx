import { listParams } from "@/core/list";
import { StampSheet } from "@/modules/invoicing";

export default async function StampPaymentPage({
  params,
  searchParams,
}: PageProps<"/cobros/[id]/complemento">) {
  const { id } = await params;
  const { filters } = await listParams(searchParams, ["sustituye"]);
  return (
    <StampSheet
      target={{ kind: "PAYMENT", paymentId: id, replacesId: filters.sustituye || null }}
    />
  );
}
