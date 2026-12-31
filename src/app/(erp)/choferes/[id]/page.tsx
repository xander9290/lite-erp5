import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { can } from "@/core/permissions";
import { HistoryButton, memberOptions } from "@/modules/admin";
import { getDriver, DriverForm } from "@/modules/fleet";
import { Related } from "@/ui/related";
import { Sheet } from "@/ui/sheet";

export default async function DriverPage({ params }: PageProps<"/choferes/[id]">) {
  const ctx = await pageContext("fleet.read");
  const { id } = await params;
  const driver = await getDriver(ctx, id);
  if (!driver) notFound();
  const canWrite = can(ctx.permissions, "fleet.write");
  return (
    <Sheet
      create={canWrite && "/choferes/nuevo"}
      trail={[{ href: "/choferes", label: "Choferes" }]}
      tools={can(ctx.permissions, "audit.read") && <HistoryButton entity="driver" id={id} />}
      title={driver.name}
      status={
        can(ctx.permissions, "delivery.read") && (
          <Related items={[{ href: `/bitacora?chofer=${id}`, label: "Bitácora" }]} />
        )
      }
    >
      <DriverForm
        id={id}
        driver={driver}
        members={await memberOptions(ctx, driver.membershipId)}
        readOnly={!canWrite}
      />
    </Sheet>
  );
}
