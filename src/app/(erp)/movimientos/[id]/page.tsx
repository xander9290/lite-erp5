import { PackageCheck } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { can } from "@/core/permissions";
import {
  DOCUMENT_TYPES,
  DocumentActions,
  DocumentForm,
  getDocument,
  locationOptions,
  STATUSES,
  typeInfo,
  usesLots,
  warehouseOptions,
} from "@/modules/inventory";
import { Facts, Rows } from "@/ui/document-view";
import { PrintLink } from "@/ui/print-link";
import { HistoryButton } from "@/modules/admin";
import { Sheet, SheetActions } from "@/ui/sheet";
import { Related } from "@/ui/related";
import { Steps } from "@/ui/steps";

export default async function StockDocumentPage({ params }: PageProps<"/movimientos/[id]">) {
  const ctx = await pageContext("stock.read");
  const { id } = await params;
  const document = await getDocument(ctx, id);
  if (!document) notFound();
  const { folio, status, automatic, branchId, toBranchId, values, codes, moves } = document;
  const { sale, purchase, trip, pending, receivedAt } = document;
  const isMine = ctx.branchIds.includes(branchId);
  const canWrite = isMine && can(ctx.permissions, "stock.write");
  const canConfirm = isMine && can(ctx.permissions, "stock.confirm");
  const showCost = can(ctx.permissions, "stock.cost");
  const slug = Object.entries(DOCUMENT_TYPES).find(([, t]) => t.type === values.type)![0];
  const isDraft = status === "DRAFT";
  const isSent = status === "SENT";
  /** A otra sucursal: sale y queda en tránsito hasta que allá lo reciben. */
  const crosses =
    isSent || !!receivedAt || (status !== "CONFIRMED" && !!toBranchId && toBranchId !== branchId);
  const arrived = moves.some((m) => m.quantity.startsWith("+"));
  const canReceive =
    isSent && ctx.branchIds.includes(toBranchId!) && can(ctx.permissions, "stock.confirm");
  const steps = !crosses
    ? ["Borrador", STATUSES[isDraft ? "CONFIRMED" : status]]
    : status !== "CANCELLED"
      ? ["Borrador", "En tránsito", "Recibido"]
      : ["Borrador", ...(moves.length ? ["En tránsito"] : []), "Cancelado"];
  const lineLots = values.lines.some((l) => l.lotCode);
  const hasLocations = moves.some((m) => m.location);
  const hasLots = moves.some((m) => m.lot);
  return (
    <Sheet
      below={
        <>
          {isSent && arrived && (
            <Sheet title="Falta por recibir">
              <Rows
                rows={pending.map((p) => ({ ...p, id: p.key }))}
                columns={[
                  { label: "Producto", render: (p) => p.name },
                  {
                    label: "Cantidad",
                    render: (p) => `${p.quantity} ${p.symbol}`,
                    numeric: true,
                  },
                ]}
              />
            </Sheet>
          )}
          {!isDraft && moves.length > 0 && (
            <Sheet title="Lo que se registró">
              <Rows
                rows={moves}
                columns={[
                  { label: "Producto", render: (m) => m.product },
                  { label: "Fecha", render: (m) => m.date },
                  { label: "Almacén", render: (m) => m.warehouse },
                  hasLocations && { label: "Ubicación", render: (m) => m.location },
                  hasLots && { label: "Lote o serie", render: (m) => m.lot },
                  { label: "Cantidad", render: (m) => m.quantity, numeric: true },
                  showCost && { label: "Costo unitario", render: (m) => m.cost, numeric: true },
                ]}
              />
            </Sheet>
          )}
        </>
      }
      create={
        !automatic &&
        can(ctx.permissions, values.type === "PREPARE" ? "stock.confirm" : "stock.write") &&
        `/movimientos/nuevo?tipo=${slug}`
      }
      trail={[{ href: "/movimientos", label: "Movimientos" }]}
      tools={can(ctx.permissions, "audit.read") && <HistoryButton entity="stockDocument" id={id} />}
      title={`${typeInfo(values.type).label} ${folio}`}
      status={
        <>
          <Steps
            cancelled={status === "CANCELLED"}
            steps={steps}
            current={isDraft ? 0 : isSent ? 1 : steps.length - 1}
          />
          <Related
            items={[
              sale &&
                can(ctx.permissions, "sale.read") && {
                  href: `/ventas/${sale.id}`,
                  label: `Venta ${sale.folio}`,
                },
              purchase &&
                can(ctx.permissions, "purchase.read") && {
                  href: `/compras/${purchase.id}`,
                  label: `Compra ${purchase.folio}`,
                },
              trip &&
                can(ctx.permissions, "delivery.read") && {
                  href: `/viajes/${trip.id}`,
                  label: `Viaje ${trip.folio}`,
                },
            ]}
          />
        </>
      }
    >
      {isDraft && canWrite ? (
        <DocumentForm
          type={values.type}
          document={{ id, values }}
          warehouses={await warehouseOptions(ctx, { branchId, current: [values.warehouseId] })}
          destinations={await warehouseOptions(ctx, { current: [values.toWarehouseId] })}
          lots={await usesLots(ctx)}
          locations={await locationOptions(ctx)}
          canCost={showCost}
          canConfirm={canConfirm}
          canCancel
          confirmLabel={crosses ? "Enviar" : undefined}
          branches={ctx.company.branches.length > 1}
        />
      ) : (
        <>
          <SheetActions>
            {canReceive && (
              <Link href={`/movimientos/${id}/recibir`} className="btn btn-primary btn-sm">
                <PackageCheck size={15} aria-hidden="true" />
                Recibir
              </Link>
            )}
            {values.type === "TRANSFER" &&
              values.toWarehouseId !== values.warehouseId &&
              status !== "CANCELLED" &&
              !isDraft && (
                <PrintLink href={`/imprimir/traspasos/${id}`} name={`Traspaso ${folio}`} />
              )}
            <DocumentActions
              id={id}
              canConfirm={isDraft && canConfirm}
              canCancel={
                !automatic &&
                !receivedAt &&
                !trip?.onRoute &&
                (isSent || status === "CONFIRMED") &&
                canConfirm
              }
              confirmLabel={crosses ? "Enviar" : undefined}
              cancelLabel={isSent ? (arrived ? "Cerrar traspaso" : "Cancelar envío") : undefined}
            />
          </SheetActions>
          <Facts
            items={[
              [values.type === "TRANSFER" ? "Sale de" : "Almacén", document.warehouse],
              ["Entra a", document.toWarehouse],
              ["Salió", crosses && document.sentAt],
              ["Transporta", trip?.carrier],
              ["Viaje", trip?.result || (trip?.onRoute && "En ruta")],
              ["Recibido", receivedAt],
              [values.type === "TRANSFER" ? "Notas" : "Motivo", values.reason],
            ]}
          />
          <Rows
            rows={values.lines}
            columns={[
              { label: "Producto", render: (l) => l.productLabel },
              values.lines.some((l) => l.locationId) && {
                label: values.type === "TRANSFER" ? "De ubicación" : "Ubicación",
                render: (l) => codes[l.locationId],
              },
              values.lines.some((l) => l.toLocationId) && {
                label: "A ubicación",
                render: (l) => codes[l.toLocationId],
              },
              lineLots && { label: "Lote o serie", render: (l) => l.lotCode },
              {
                label: values.type === "ADJUST" ? "Contado" : "Cantidad",
                render: (l) => l.quantity,
                numeric: true,
              },
            ]}
          />
        </>
      )}
    </Sheet>
  );
}
