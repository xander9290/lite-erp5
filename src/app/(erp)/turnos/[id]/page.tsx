import Link from "next/link";
import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { can } from "@/core/permissions";
import { HistoryButton } from "@/modules/admin";
import {
  AnnulCashMove,
  AnnulTip,
  DrawerButton,
  getShift,
  PayTips,
  supervisorOptions,
} from "@/modules/pos";
import { Amounts, Facts, Rows } from "@/ui/document-view";
import { PrintLink } from "@/ui/print-link";
import { Sheet, SheetActions } from "@/ui/sheet";
import { Steps } from "@/ui/steps";

export default async function ShiftPage({ params }: PageProps<"/turnos/[id]">) {
  const ctx = await pageContext("pos.use");
  const { id } = await params;
  const shift = await getShift(ctx, id);
  if (!shift) notFound();
  const { closedAt, canWork, lacksReason, moves, payments, summary } = shift;
  const isOpen = !closedAt;
  const seesPayments = can(ctx.permissions, "saleInvoice.read");
  return (
    <Sheet
      trail={[{ href: "/turnos", label: "Turnos" }]}
      title={shift.folio}
      tools={can(ctx.permissions, "audit.read") && <HistoryButton entity="shift" id={id} />}
      status={<Steps steps={["Abierto", "Cerrado"]} current={isOpen ? 0 : 1} />}
      below={
        <>
          {moves.length > 0 && (
            <Sheet title="Entradas y retiros">
              <Rows
                rows={moves}
                dimmed={(m) => m.cancelled}
                columns={[
                  { label: "Hora", render: (m) => m.at },
                  { label: "Tipo", render: (m) => m.type + (m.cancelled ? " anulado" : "") },
                  { label: "Motivo", render: (m) => m.reason },
                  { label: "Registró", render: (m) => m.by },
                  { label: "Importe", render: (m) => m.amount, numeric: true },
                ]}
                action={
                  isOpen && shift.canSupervise
                    ? (m) => !m.cancelled && <AnnulCashMove id={m.id} />
                    : undefined
                }
              />
            </Sheet>
          )}
          {shift.waiters.length > 0 && (
            <Sheet title="Propinas por mesero">
              <Rows
                rows={shift.waiters}
                columns={[
                  { label: "Mesero", render: (w) => w.name },
                  { label: "Propinas", render: (w) => w.total, numeric: true },
                  { label: "Entregado", render: (w) => w.paid, numeric: true },
                  { label: "Por entregar", render: (w) => w.left, numeric: true },
                ]}
                action={
                  isOpen && shift.canSupervise
                    ? (w) => !w.isPaid && <PayTips shiftId={id} waiterId={w.id} />
                    : undefined
                }
              />
            </Sheet>
          )}
          {shift.tips.length > 0 && (
            <Sheet title="Propinas">
              <Rows
                rows={shift.tips}
                dimmed={(t) => t.cancelled}
                columns={[
                  {
                    label: "Venta",
                    render: (t) => (
                      <Link href={`/caja/${t.saleId}`} className="link">
                        {t.folio}
                      </Link>
                    ),
                  },
                  { label: "Hora", render: (t) => t.at },
                  { label: "Mesero", render: (t) => t.waiter },
                  { label: "Forma de pago", render: (t) => t.method },
                  {
                    label: "Estado",
                    render: (t) =>
                      t.cancelled ? "Anulada" : t.paid ? "Entregada" : "Por entregar",
                  },
                  { label: "Importe", render: (t) => t.amount, numeric: true },
                ]}
                action={
                  isOpen && shift.canSupervise
                    ? (t) => !t.cancelled && !t.paid && <AnnulTip id={t.id} />
                    : undefined
                }
              />
            </Sheet>
          )}
          {shift.others.length > 0 && (
            <Sheet title="Otras formas de pago">
              <Amounts items={shift.others} />
            </Sheet>
          )}
          {shift.sales.length > 0 && (
            <Sheet title="Ventas de la caja">
              <Rows
                rows={shift.sales}
                dimmed={(v) => v.cancelled}
                columns={[
                  {
                    label: "Folio",
                    render: (v) => (
                      <Link href={`/caja/${v.id}`} className="link">
                        {v.folio}
                      </Link>
                    ),
                  },
                  { label: "Hora", render: (v) => v.at },
                  { label: "Cliente", render: (v) => v.customer },
                  { label: "Estado", render: (v) => (v.cancelled ? "Cancelada" : "Cobrada") },
                  !!summary && { label: "Total", render: (v) => v.total, numeric: true },
                ]}
              />
            </Sheet>
          )}
          {!!payments?.length && (
            <Sheet title="Cobros">
              <Rows
                rows={payments}
                dimmed={(p) => p.cancelled}
                columns={[
                  {
                    label: "Folio",
                    render: (p) =>
                      seesPayments ? (
                        <Link href={`/cobros/${p.id}`} className="link">
                          {p.folio}
                        </Link>
                      ) : (
                        p.folio
                      ),
                  },
                  { label: "Hora", render: (p) => p.at },
                  { label: "Cliente", render: (p) => p.customer },
                  { label: "Venta", render: (p) => p.sales },
                  { label: "Forma de pago", render: (p) => p.method },
                  { label: "Estado", render: (p) => (p.cancelled ? "Anulado" : "Vigente") },
                  { label: "Importe", render: (p) => p.amount, numeric: true },
                ]}
              />
            </Sheet>
          )}
        </>
      }
    >
      <SheetActions>
        {isOpen && shift.mine && (
          <Link href="/caja" className="btn btn-primary btn-sm">
            Vender
          </Link>
        )}
        {isOpen && canWork && (
          <>
            <Link href={`/turnos/${id}/efectivo`} className="btn btn-secondary btn-sm">
              {shift.canSupervise ? "Entrada o retiro" : "Entrada de efectivo"}
            </Link>
            {shift.hasDrawer && (
              <DrawerButton
                shiftId={id}
                className="btn-secondary"
                supervisors={
                  shift.canSupervise ? undefined : await supervisorOptions(ctx, shift.branchId)
                }
              />
            )}
            <Link href={`/turnos/${id}/cerrar`} className="btn btn-secondary btn-sm">
              Cerrar turno
            </Link>
          </>
        )}
        {lacksReason && canWork && (
          <Link href={`/turnos/${id}/motivo`} className="btn btn-primary btn-sm">
            Escribir el motivo
          </Link>
        )}
        {closedAt && !lacksReason && (
          <PrintLink href={`/imprimir/turnos/${id}`} name={`Corte ${shift.folio}`} />
        )}
      </SheetActions>
      {lacksReason && (
        <p role="status" className="m-3 mb-0 alert alert-warning">
          El corte no cuadra. Falta escribir el motivo de la diferencia.
        </p>
      )}
      <Facts
        items={[
          ["Caja", shift.register],
          ["Cajero", shift.cashier],
          ["Sucursal", shift.branch],
          ["Abierto", shift.openedAt],
          ["Fondo inicial", shift.openingCash],
          ["Cerrado", closedAt],
          ["Cerró", shift.closedBy],
          ["Motivo de la diferencia", shift.differenceReason],
        ]}
      />
      {summary ? (
        <Amounts items={summary} />
      ) : (
        <p className="p-4 text-sm">
          Los importes aparecen al cerrar el turno, después de contar el efectivo.
        </p>
      )}
    </Sheet>
  );
}
