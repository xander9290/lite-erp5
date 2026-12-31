import { listParams } from "@/core/list";
import { StampSheet } from "@/modules/invoicing";

export default async function StampCreditPage({
  params,
  searchParams,
}: PageProps<"/ventas/[id]/nota/[devolucion]">) {
  const { id, devolucion } = await params;
  const { filters } = await listParams(searchParams, ["sustituye"]);
  return (
    <StampSheet
      target={{
        kind: "CREDIT",
        saleId: id,
        replacesId: filters.sustituye || null,
        returnId: devolucion,
      }}
    />
  );
}
