import Link from "next/link";
import { notFound } from "next/navigation";
import type { ComponentProps } from "react";
import { pageContext } from "@/core/context";
import { today } from "@/core/dates";
import { can } from "@/core/permissions";
import { memberOptions, myMembershipId, HistoryButton } from "@/modules/admin";
import { countDocuments, warehouseOptions } from "@/modules/inventory";
import { billableReceipts, countInvoices } from "@/modules/invoicing";
import {
  AnnulReceiptButton,
  getPurchase,
  getPurchaseValues,
  PurchaseActions,
  PurchaseForm,
  purchaseProducts,
} from "@/modules/purchases";
import { Amounts, Facts, Rows } from "@/ui/document-view";
import { Sheet, SheetActions } from "@/ui/sheet";
import { Related } from "@/ui/related";
import { Steps } from "@/ui/steps";

const trail = [{ href: "/compras", label: "Compras" }];

export default async function PurchasePage({ params }: PageProps<"/compras/[id]">) {
  const ctx = await pageContext("purchase.read");
  const { id } = await params;
  const purchase = await getPurchase(ctx, id);
  if (!purchase) notFound();
  const received = purchase.receipts.some((r) => !r.cancelled);
  const steps =
    purchase.status === "CANCELLED" ? (
      <Steps cancelled steps={["Borrador", "Cancelada"]} current={1} />
    ) : (
      <Steps
        steps={[
          "Borrador",
          "Confirmada",
          purchase.closed
            ? "Cerrada"
            : purchase.pending && received
              ? "Recibida en parte"
              : "Recibida",
        ]}
        current={purchase.status === "DRAFT" ? 0 : purchase.pending && !received ? 1 : 2}
      />
    );
  const { branchId } = purchase;
  const moves = can(ctx.permissions, "stock.read")
    ? await countDocuments(ctx, purchase.folio, branchId)
    : 0;
  const invoices = can(ctx.permissions, "supplierInvoice.read")
    ? await countInvoices(ctx, { purchaseId: id })
    : 0;
  const status = (
    <>
      {steps}
      <Related
        items={[
          can(ctx.permissions, "contact.read") && {
            href: `/contactos/proveedores/${purchase.supplierId}`,
            label: "Proveedor",
          },
          moves > 0 && {
            href: `/movimientos?q=${purchase.folio}&sucursal=${branchId}`,
            label: "Movimientos",
            count: moves,
          },
          invoices > 0 && {
            href: `/facturas-proveedor?compra=${id}`,
            label: "Facturas",
            count: invoices,
          },
        ]}
      />
    </>
  );
  const tools = can(ctx.permissions, "audit.read") && <HistoryButton entity="purchase" id={id} />;
  const isMine = ctx.branchIds.includes(branchId);
  const canWrite = isMine && can(ctx.permissions, "purchase.write");
  const canConfirm = isMine && can(ctx.permissions, "purchase.confirm");

  if (purchase.status === "DRAFT" && canWrite) {
    const values = (await getPurchaseValues(ctx, id))!;
    return (
      <Sheet
        create="/compras/nuevo"
        trail={trail}
        title={purchase.folio}
        status={status}
        tools={tools}
      >
        <PurchaseForm
          purchase={{ id, folio: purchase.folio, values }}
          products={await purchaseProducts(
            ctx,
            values.lines.map((l) => l.productId),
            values.supplierId,
          )}
          warehouses={await warehouseOptions(ctx, {
            branchId,
            current: [values.warehouseId],
          })}
          members={await memberOptions(ctx, values.buyerId)}
          me={await myMembershipId(ctx)}
          today={today()}
          canConfirm={canConfirm}
        />
      </Sheet>
    );
  }

  const isConfirmed = purchase.status === "CONFIRMED";
  const canReceive = isMine && isConfirmed && can(ctx.permissions, "purchase.receive");
  const canInvoice =
    isConfirmed &&
    can(ctx.permissions, "supplierInvoice.write") &&
    (await billableReceipts(ctx, id)).length > 0;
  const canOpenStock = can(ctx.permissions, "stock.read");
  const { showCosts } = purchase;
  const facts: ComponentProps<typeof Facts>["items"] = [
    ["Proveedor", purchase.supplier],
    ["RFC", purchase.supplierTaxId],
    ["Comprador", purchase.buyer],
    ["Almacén", purchase.warehouse],
    ["Fecha", purchase.date],
    [
      "Se espera",
      purchase.expectedDate && `${purchase.expectedDate}${purchase.late ? " (atrasada)" : ""}`,
    ],
    ["Recibido sin impuestos", isConfirmed && purchase.receivedValue],
  ];
  const folio = (row: { folio: string; stockDocumentId: string | null }) =>
    canOpenStock && row.stockDocumentId ? (
      <Link
        href={`/movimientos/${row.stockDocumentId}`}
        className="hover:text-primary hover:underline"
      >
        {row.folio}
      </Link>
    ) : (
      row.folio
    );
  return (
    <Sheet
      below={
        <>
          {purchase.receipts.length > 0 && (
            <Sheet title="Recepciones">
              <Rows
                rows={purchase.receipts}
                dimmed={(r) => r.cancelled}
                columns={[
                  { label: "Folio", render: folio },
                  { label: "Fecha", render: (r) => r.date },
                  { label: "Recibió", render: (r) => r.receivedBy },
                  { label: "Almacén", render: (r) => r.warehouse },
                  { label: "Factura", render: (r) => r.reference },
                ]}
                action={(r) =>
                  r.cancelled
                    ? "Anulada"
                    : canReceive && <AnnulReceiptButton id={r.id} kind="receipt" />
                }
              />
            </Sheet>
          )}
          {purchase.returns.length > 0 && (
            <Sheet title="Devoluciones al proveedor">
              <Rows
                rows={purchase.returns}
                dimmed={(r) => r.cancelled}
                columns={[
                  { label: "Folio", render: folio },
                  { label: "Fecha", render: (r) => r.date },
                  { label: "Motivo", render: (r) => r.reason },
                  { label: "Almacén", render: (r) => r.warehouse },
                ]}
                action={(r) =>
                  r.cancelled
                    ? "Anulada"
                    : canReceive && <AnnulReceiptButton id={r.id} kind="return" />
                }
              />
            </Sheet>
          )}
        </>
      }
      create={can(ctx.permissions, "purchase.write") && "/compras/nuevo"}
      trail={trail}
      title={purchase.folio}
      status={status}
      tools={tools}
    >
      <SheetActions>
        {canReceive && purchase.pending && (
          <Link href={`/compras/${id}/recepcion`} className="btn btn-primary btn-sm">
            Recibir
          </Link>
        )}
        {canInvoice && (
          <Link
            href={`/facturas-proveedor/nuevo?compra=${id}`}
            className={`btn btn-sm ${purchase.pending ? "btn-secondary" : "btn-primary"}`}
          >
            Registrar factura
          </Link>
        )}
        {canReceive && purchase.returnable.length > 0 && (
          <Link href={`/compras/${id}/devolucion`} className="btn btn-secondary btn-sm">
            Devolver
          </Link>
        )}
        <PurchaseActions
          id={id}
          folio={purchase.folio}
          canConfirm={purchase.status === "DRAFT" && canConfirm}
          canClose={purchase.pending && canConfirm}
          canReopen={isConfirmed && purchase.closed && canConfirm}
          canCancel={isConfirmed && canConfirm}
        />
      </SheetActions>
      <Facts items={facts} notes={purchase.notes} />
      <Rows
        rows={purchase.lines}
        columns={[
          { label: "Producto", render: (l) => `${l.name} · ${l.sku}` },
          {
            label: "Pedido",
            render: (l) => (l.equals ? `${l.quantity} (${l.equals})` : l.quantity),
            numeric: true,
          },
          { label: "Recibido", render: (l) => l.received, numeric: true },
          showCosts && { label: "Costo", render: (l) => l.unitCost, numeric: true },
          showCosts && { label: "Desc.", render: (l) => l.discount, numeric: true },
          showCosts && { label: "Importe", render: (l) => l.subtotal, numeric: true },
        ]}
      />
      <Amounts items={purchase.totals} />
    </Sheet>
  );
}
