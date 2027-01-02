"use client";
import { Bike, Undo2, Wallet } from "lucide-react";
import { useEffect, useRef, useState, useTransition } from "react";
import { useForm, useWatch } from "react-hook-form";
import type { ActionResult } from "@/core/action";
import { ConfirmActions } from "@/ui/confirm-actions";
import { focusNext } from "@/ui/focus";
import type { Option } from "@/ui/form";
import { SearchField } from "@/ui/search-field";
import { sendOut, settleCourier, undoSendOut } from "../actions";
import type { DeliveryBoardData } from "../couriers";
import { BillPeek } from "./bill-peek";

/** Minutos desde el pedido en que una entrega se ve atrasada. */
const SLOW = 30;
const LATE = 45;

type Card = DeliveryBoardData["waiting"][number];

const STATES = {
  UNSENT: { label: "Por enviar a cocina", badge: "badge-warning" },
  COOKING: { label: "En preparación", badge: "badge-info" },
  READY: { label: "Listo", badge: "badge-success" },
  ON_ROUTE: { label: "En camino", badge: "badge-primary" },
};

const GRID = "grid grid-cols-[repeat(auto-fill,minmax(17rem,1fr))] items-start gap-3";
const border = ({ minutes }: Card) =>
  minutes >= LATE ? "border-error" : minutes >= SLOW ? "border-warning" : "border-base-300";

const CardBody = ({ card: c }: { card: Card }) => (
  <>
    <span className="flex items-baseline justify-between gap-2">
      <span className="font-semibold">{c.name}</span>
      <span className="font-semibold whitespace-nowrap tabular-nums">{c.minutes} min</span>
    </span>
    {c.order && <span className="text-sm font-medium">{c.order}</span>}
    <span className="text-sm">{c.address}</span>
    {c.phone && <span className="text-sm opacity-70">{c.phone}</span>}
    <span className="flex items-center justify-between gap-2 pt-1">
      <span className={`badge badge-soft badge-sm ${STATES[c.state ?? "READY"].badge}`}>
        {STATES[c.state ?? "READY"].label}
        {c.minutesOut !== null && ` hace ${c.minutesOut} min`}
      </span>
      <span className="font-semibold tabular-nums">{c.total}</span>
    </span>
  </>
);

const OpenBill = ({ card }: { card: Card }) => (
  <BillPeek bill={card} className="btn btn-ghost btn-sm" label={`Ver el pedido de ${card.name}`}>
    {card.folio}
  </BillPeek>
);

type Follow = (action: Promise<ActionResult>) => Promise<ActionResult>;
type Props = DeliveryBoardData & { drivers: Option[]; canCharge: boolean };

/** Domicilios de la sucursal: se marca lo que se lleva un repartidor, y se liquida a su regreso. */
export function DeliveryBoard({ waiting, couriers, drivers, canCharge }: Props) {
  const board = useRef<HTMLDivElement>(null);
  const moving = useRef(false);
  // Al cambiar las tarjetas por algo que se hizo aquí, el foco sigue en lo que queda.
  useEffect(() => {
    if (!moving.current) return;
    moving.current = false;
    board.current?.querySelector<HTMLElement>("input, button")?.focus();
  }, [waiting, couriers]);
  const follow: Follow = async (action) => {
    moving.current = true;
    const result: ActionResult = await action.catch(() => ({
      error: "No se pudo guardar. Revisa tu conexión e inténtalo de nuevo.",
    }));
    if (result.error || result.confirm) moving.current = false;
    return result;
  };
  return (
    <div ref={board} className="flex flex-col gap-6 p-4">
      <section className="flex flex-col gap-2">
        <h2 className="font-semibold">Por salir</h2>
        {waiting.length ? (
          <SendOut waiting={waiting} drivers={drivers} follow={follow} />
        ) : (
          <p className="opacity-70">Nada espera salir.</p>
        )}
      </section>
      {couriers.map((courier) => (
        <section key={courier.id} className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="font-semibold">
              {courier.name}{" "}
              <span className="font-normal opacity-70">
                lleva {courier.cards.length} · {courier.total}
              </span>
            </h2>
            {canCharge && (
              <ConfirmActions
                // Si cambia lo que lleva, se vuelve a preguntar.
                key={courier.cards.map((c) => c.id + c.total).join()}
                actions={[
                  {
                    label: "Liquidar",
                    accept: `Recibí ${courier.total}`,
                    icon: <Wallet size={15} aria-hidden="true" />,
                    run: (confirmed) =>
                      follow(
                        settleCourier({ driverId: courier.id, total: courier.amount, confirmed }),
                      ),
                  },
                ]}
              />
            )}
          </div>
          <ul className={GRID}>
            {courier.cards.map((c) => (
              <li
                key={c.id}
                className={`flex flex-col gap-1 rounded-box border-2 bg-base-100 p-3 ${border(c)}`}
              >
                <CardBody card={c} />
                <div className="flex flex-wrap justify-between">
                  <OpenBill card={c} />
                  <ConfirmActions
                    actions={[
                      {
                        label: "No entregado",
                        accept: "Sí, regresó",
                        icon: <Undo2 size={15} aria-hidden="true" />,
                        danger: true,
                        run: (confirmed) => follow(undoSendOut({ id: c.id, confirmed })),
                      },
                    ]}
                  />
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

type SendOutProps = { waiting: Card[]; drivers: Option[]; follow: Follow };

function SendOut({ waiting, drivers, follow }: SendOutProps) {
  const form = useForm({ defaultValues: { driverId: "" } });
  const driverId = useWatch({ control: form.control, name: "driverId" });
  const [marked, setMarked] = useState<string[]>([]);
  const [result, setResult] = useState<ActionResult>({});
  const [round, setRound] = useState(0);
  const [pending, start] = useTransition();
  // Otro equipo pudo sacar alguna mientras tanto.
  const ids = marked.filter((id) => waiting.some((c) => c.id === id));
  const toggle = (id: string) => {
    setMarked(ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id]);
    setResult({});
  };
  const submit = () =>
    start(async () => {
      const next = await follow(sendOut({ driverId, ids, confirmed: !!result.confirm }));
      setResult(next);
      if (next.error || next.confirm) return;
      setMarked([]);
      form.reset();
      setRound((n) => n + 1);
    });
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!pending) submit();
      }}
    >
      <ul className={GRID}>
        {waiting.map((c) => (
          <li
            key={c.id}
            className={`flex flex-col rounded-box border-2 p-3 ${border(c)} ${ids.includes(c.id) ? "bg-primary/10" : "bg-base-100"}`}
          >
            <label className="flex cursor-pointer gap-3">
              <input
                type="checkbox"
                className="checkbox checkbox-primary"
                checked={ids.includes(c.id)}
                onChange={() => toggle(c.id)}
                onKeyDown={(e) => {
                  if (e.key !== "Enter") return;
                  e.preventDefault();
                  focusNext(e.currentTarget);
                }}
              />
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <CardBody card={c} />
              </span>
            </label>
            <div>
              <OpenBill card={c} />
            </div>
          </li>
        ))}
      </ul>
      <div className="surface sticky bottom-0 flex flex-wrap items-center gap-2 p-3">
        <label htmlFor="driverId" className="text-sm font-medium">
          Repartidor
        </label>
        <div className="w-64">
          <SearchField
            key={round}
            form={form}
            name="driverId"
            options={drivers}
            onChoose={() => setResult({})}
            invalid={false}
          />
        </div>
        <button
          className="btn btn-primary btn-sm"
          aria-disabled={pending}
          // Dejar Enter presionado no debe aceptar el aviso.
          onKeyDown={(e) => e.repeat && e.preventDefault()}
        >
          <Bike size={15} aria-hidden="true" />
          {result.confirm ? "Que salga así" : `Sale con ${ids.length || "lo marcado"}`}
        </button>
        {(result.error || result.confirm) && (
          <p
            role="alert"
            className={`alert w-full ${result.error ? "alert-error" : "alert-warning"}`}
          >
            {result.error ?? result.confirm}
          </p>
        )}
      </div>
    </form>
  );
}
