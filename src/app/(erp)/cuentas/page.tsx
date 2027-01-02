import { Plus } from "lucide-react";
import Link from "next/link";
import { pageContext } from "@/core/context";
import { can } from "@/core/permissions";
import { countWaiting } from "@/modules/devices";
import { billBoard, BillPeek, KitchenBar } from "@/modules/sales";
import { AutoRefresh } from "@/ui/auto-refresh";
import { Related } from "@/ui/related";
import { Sheet, SheetActions } from "@/ui/sheet";

type Bill = Awaited<ReturnType<typeof billBoard>>["others"][number];

/** Lo demás lo dice el avance de la cocina. */
const STATES = {
  UNSENT: { label: "Por enviar", badge: "badge-warning" },
  ON_ROUTE: { label: "En camino", badge: "badge-primary" },
};

const GRID = "grid grid-cols-[repeat(auto-fill,minmax(12rem,1fr))] gap-3";
const card = "flex h-full min-h-24 flex-col gap-1 rounded-box border-2 px-3 py-2";

const BillCard = ({ bill }: { bill: Bill }) => {
  const state = bill.state === "UNSENT" || bill.state === "ON_ROUTE" ? STATES[bill.state] : null;
  return (
    <BillPeek bill={bill} className={`${card} w-full border-primary bg-primary/10`}>
      <span className="flex items-baseline justify-between gap-2">
        <span className="truncate font-semibold">{bill.title}</span>
        <span className="text-sm font-medium whitespace-nowrap">{bill.order}</span>
      </span>
      <span className="truncate text-xs opacity-70">
        {[bill.service, bill.guests && `${bill.guests} pers.`, bill.waiter]
          .filter(Boolean)
          .join(" · ")}
      </span>
      <span className="mt-auto flex items-baseline justify-between gap-2 tabular-nums">
        <span className="font-semibold">{bill.total}</span>
        <span className="text-sm">{bill.minutes} min</span>
      </span>
      {state ? (
        <span className={`badge badge-soft badge-sm ${state.badge}`}>{state.label}</span>
      ) : (
        bill.progress && <KitchenBar progress={bill.progress} />
      )}
    </BillPeek>
  );
};

export default async function BillsPage() {
  const ctx = await pageContext("pos.order");
  const { zones, others } = await billBoard(ctx);
  const waiting = await countWaiting(ctx);
  return (
    <Sheet
      title="Cuentas"
      tools={
        waiting > 0 && (
          <Related items={[{ href: "/impresiones", label: "Sin imprimir", count: waiting }]} />
        )
      }
    >
      <AutoRefresh seconds={10} />
      <SheetActions>
        {[
          { type: "llevar", label: "Para llevar" },
          { type: "domicilio", label: "A domicilio" },
        ].map(({ type, label }) => (
          <Link key={type} href={`/cuentas/nueva?tipo=${type}`} className="btn btn-primary btn-sm">
            <Plus size={15} aria-hidden="true" />
            {label}
          </Link>
        ))}
      </SheetActions>
      <div className="flex flex-col gap-6 p-4">
        {others.length > 0 && (
          <section className="flex flex-col gap-2">
            <h2 className="font-semibold">Para llevar y a domicilio</h2>
            <ul className={GRID}>
              {others.map((b) => (
                <li key={b.id}>
                  <BillCard bill={b} />
                </li>
              ))}
            </ul>
          </section>
        )}
        {zones.map((z) => (
          <section key={z.name} className="flex flex-col gap-2">
            <h2 className="font-semibold">{z.name || "Mesas"}</h2>
            <ul className={GRID}>
              {z.tables.flatMap((t) => [
                ...t.bills.map((b) => (
                  <li key={b.id}>
                    <BillCard bill={b} />
                  </li>
                )),
                !t.bills.length && (
                  <li key={t.id}>
                    <Link
                      href={`/cuentas/nueva?mesa=${t.id}`}
                      className={`${card} border-base-300 hover:border-primary`}
                    >
                      <span className="font-semibold">{t.name}</span>
                      <span className="text-sm opacity-70">Libre</span>
                    </Link>
                  </li>
                ),
              ])}
            </ul>
          </section>
        ))}
        {!zones.length && (
          <p>
            Esta sucursal aún no tiene mesas.{" "}
            {can(ctx.permissions, "pos.supervise") ? (
              <Link href="/mesas/nuevo" className="link">
                Crea la primera
              </Link>
            ) : (
              "Las crea quien supervisa las cajas."
            )}
          </p>
        )}
      </div>
    </Sheet>
  );
}
