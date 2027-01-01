import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { can } from "@/core/permissions";
import { HistoryButton } from "@/modules/admin";
import { getTableValues, TableForm } from "@/modules/pos";
import { Sheet } from "@/ui/sheet";

export default async function TablePage({ params }: PageProps<"/mesas/[id]">) {
  const ctx = await pageContext("pos.supervise");
  const { id } = await params;
  const values = await getTableValues(ctx, id);
  if (!values) notFound();
  return (
    <Sheet
      create="/mesas/nuevo"
      trail={[{ href: "/mesas", label: "Mesas" }]}
      title={values.name}
      tools={can(ctx.permissions, "audit.read") && <HistoryButton entity="diningTable" id={id} />}
    >
      <TableForm id={id} table={values} />
    </Sheet>
  );
}
