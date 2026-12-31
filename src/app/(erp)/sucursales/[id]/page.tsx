import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { can } from "@/core/permissions";
import { BranchForm, getBranch, HistoryButton } from "@/modules/admin";
import { Related } from "@/ui/related";
import { Sheet } from "@/ui/sheet";

export default async function BranchPage({ params }: PageProps<"/sucursales/[id]">) {
  const ctx = await pageContext("company.write");
  const { id } = await params;
  const branch = await getBranch(ctx, id);
  if (!branch) notFound();
  return (
    <Sheet
      create="/sucursales/nuevo"
      trail={[{ href: "/sucursales", label: "Sucursales" }]}
      tools={can(ctx.permissions, "audit.read") && <HistoryButton entity="branch" id={id} />}
      title={branch.name}
      status={
        <Related
          items={[
            branch.active &&
              can(ctx.permissions, "warehouse.write") && {
                href: `/almacenes/nuevo?sucursal=${id}`,
                label: "Agregar almacén",
              },
          ]}
        />
      }
    >
      <BranchForm id={id} branch={branch} />
    </Sheet>
  );
}
