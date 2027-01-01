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
import { HistoryButton } from "@/modules/admin";
import { Sheet, SheetActions } from "@/ui/sheet";
import { Related } from "@/ui/related";
import { Steps } from "@/ui/steps";

export default async function StockDocumentPage({ params }: PageProps<"/movimientos/[id]">) {
  const ctx = await pageContext("stock.read");
  const { id } = await params;
  const document = await getDocument(ctx, id);
  if (!document) notFound();
  const { folio, status, automatic, branchId, values, codes, moves, sale, purchase } = document;
  const isMine = ctx.branchIds.includes(branchId);
  const canWrite = isMine && can(ctx.permissions, "stock.write");
  const canConfirm = isMine && can(ctx.permissions, "stock.confirm");
  const showCost = can(ctx.permissions, "stock.cost");
  const slug = Object.entries(DOCUMENT_TYPES).find(([, t]) => t.type === values.type)![0];
  const isDraft = status === "DRAFT";
  const lineLots = values.lines.some((l) => l.lotCode);
  const hasLocations = moves.some((m) => m.location);
  const hasLots = moves.some((m) => m.lot);
  return (
    <Sheet
      below={
        <>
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
        !automatic && can(ctx.permissions, "stock.write") && `/movimientos/nuevo?tipo=${slug}`
      }
      trail={[{ href: "/movimientos", label: "Movimientos" }]}
      tools={can(ctx.permissions, "audit.read") && <HistoryButton entity="stockDocument" id={id} />}
      title={`${typeInfo(values.type).label} ${folio}`}
      status={
        <>
          <Steps
            cancelled={status === "CANCELLED"}
            steps={["Borrador", STATUSES[status === "DRAFT" ? "CONFIRMED" : status]]}
            current={isDraft ? 0 : 1}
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
        />
      ) : (
        <>
          <SheetActions>
            <DocumentActions
              id={id}
              canConfirm={isDraft && canConfirm}
              canCancel={!automatic && status === "CONFIRMED" && canConfirm}
            />
          </SheetActions>
          <Facts
            items={[
              [values.type === "TRANSFER" ? "Sale de" : "Almacén", document.warehouse],
              ["Entra a", document.toWarehouse],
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
