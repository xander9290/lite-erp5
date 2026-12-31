import { listParams } from "@/core/list";
import { StampSheet } from "@/modules/invoicing";

export default async function StampSalePage({
  params,
  searchParams,
}: PageProps<"/ventas/[id]/factura">) {
  const { id } = await params;
  const { filters } = await listParams(searchParams, ["sustituye"]);
  return (
    <StampSheet target={{ kind: "SALE", saleId: id, replacesId: filters.sustituye || null }} />
  );
}
