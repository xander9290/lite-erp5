"use client";
import { Ban, Plus, ScanBarcode, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useRef,
  useState,
  useTransition,
  type KeyboardEvent,
  type SubmitEvent,
} from "react";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import type { ActionResult } from "@/core/action";
import { sumLines, typedNumber } from "@/core/amounts";
import { Decimal, decimalText, formatMoney } from "@/core/money";
import { paymentMethodOptions } from "@/core/payment-methods";
import { ConfirmActions } from "@/ui/confirm-actions";
import { focusNext, focusSubmit } from "@/ui/focus";
import { LeaveWarning } from "@/ui/leave-warning";
import { NumberField } from "@/ui/number-field";
import { PrintLink } from "@/ui/print-link";
import { SearchField } from "@/ui/search-field";
import { Totals } from "@/ui/totals";
import {
  chargeSale,
  discardTicket,
  findCounterProducts,
  findCustomers,
  getSaleCustomer,
  getSaleProducts,
  parkSale,
} from "../actions";
import type { SaleCustomer, SaleProduct } from "../queries";
import type { ChargeValues, SaleValues } from "../schemas";
import {
  AvailableCell,
  DiscountCell,
  LotCell,
  PriceCell,
  PriceSourceCell,
  usePricedLines,
  type Products,
} from "./sale-cells";

type Found = Awaited<ReturnType<typeof findCounterProducts>>;

const FAILED = { error: "No se pudo completar. Revisa tu conexión e inténtalo de nuevo." };

type CounterProps = {
  id: string;
  values: SaleValues;
  customer: SaleCustomer | null;
  products: SaleProduct[];
  /** Ya guardada como pendiente. */
  parked?: boolean;
  canPrice: boolean;
};

/** Pantalla de venta de una caja: se captura con el lector o el teclado y se cobra al lado. */
export function Counter({ id, values, parked, canPrice, ...initial }: CounterProps) {
  const router = useRouter();
  const form = useForm<SaleValues>({ defaultValues: values });
  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: "lines",
    keyName: "key",
  });
  const [customer, setCustomer] = useState(initial.customer);
  const [products, setProducts] = useState<Products>(
    () => new Map(initial.products.map((p) => [p.id, p])),
  );
  const [dirty, setDirty] = useState(false);
  const [result, setResult] = useState<ActionResult>({});
  const [pending, start] = useTransition();
  const table = useRef<HTMLTableSectionElement>(null);
  const scanner = useRef<HTMLInputElement>(null);
  const charge = useRef<HTMLFormElement>(null);
  const { lines, amounts } = usePricedLines(form, products);
  const { total } = sumLines(amounts);
  const source = customer?.priceListId ?? "base";
  const hasLots = lines.some((l) => products.get(l.productId)?.tracked);

  // El botón pierde el foco mientras guarda; se le regresa para aceptar el aviso o corregir.
  useEffect(() => {
    if (pending || document.activeElement !== document.body) return;
    if (charge.current) focusSubmit(charge.current);
    else scanner.current?.focus();
  }, [pending]);

  const learn = (found: SaleProduct[]) =>
    setProducts((all) => new Map([...all, ...found.map((p) => [p.id, p] as const)]));

  /** Suma a la línea del mismo producto y precio, o agrega otra. */
  function add(product: SaleProduct, label: string, quantity: string) {
    learn([product]);
    setDirty(true);
    setResult({});
    const now = form.getValues("lines");
    const used = (lot: string) =>
      now
        .filter((l) => l.productId === product.id && l.lotCode === lot)
        .reduce((sum, l) => sum.plus(typedNumber(l.quantity)), new Decimal(0));
    // El lote que caduca antes y todavía alcanza; en series, la siguiente libre.
    const lots = product.stock.filter((s) => s.warehouseId === values.warehouseId && s.lotCode);
    const lotCode = product.tracked
      ? ((lots.find((s) => used(s.lotCode).plus(quantity).lte(s.quantity)) ?? lots[0])?.lotCode ??
        "")
      : "";
    const same = now.findIndex(
      (l) =>
        l.productId === product.id &&
        l.lotCode === lotCode &&
        l.source === source &&
        !Number(l.discount),
    );
    if (same < 0)
      append(
        {
          productId: product.id,
          productLabel: label,
          quantity,
          source,
          unitPrice: "",
          discount: "",
          lotCode,
        },
        { shouldFocus: false },
      );
    else
      form.setValue(
        `lines.${same}.quantity`,
        typedNumber(now[same].quantity).plus(quantity).toFixed(),
      );
  }

  async function chooseCustomer(customerId: string) {
    scanner.current?.focus();
    setDirty(true);
    setResult({});
    const next = await getSaleCustomer(customerId).catch(() => null);
    if (!next || form.getValues("customerId") !== customerId) return;
    setCustomer(next);
    // Las líneas que seguían la lista del cliente anterior toman la del nuevo.
    form.getValues("lines").forEach((l, i) => {
      if (l.source === source) form.setValue(`lines.${i}.source`, next.priceListId ?? "base");
    });
  }

  function run(action: () => Promise<ActionResult>, href: string) {
    start(async () => {
      const next = await action().catch(() => FAILED);
      setResult(next);
      if (!("error" in next && next.error) && !("confirm" in next && next.confirm)) {
        setDirty(false);
        return router.push(href);
      }
      // Un precio o una existencia pudo cambiar mientras se capturaba.
      const ids = [...new Set(form.getValues("lines").map((l) => l.productId))];
      if (ids.length) learn(await getSaleProducts(ids).catch(() => []));
    });
  }

  const ticket = () => {
    const { customerId, lines } = form.getValues();
    return { id, customerId, lines };
  };
  const toCharge = () =>
    charge.current?.querySelector<HTMLElement>("input, button[type=submit]")?.focus();
  const quantityOf = (row: number) =>
    table.current?.rows[row]?.querySelector<HTMLInputElement>("[data-quantity] input");

  return (
    <div
      className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden"
      onKeyDown={(e) => {
        if (e.key !== "Escape" || e.defaultPrevented) return;
        scanner.current?.focus();
      }}
    >
      {dirty && !pending && <LeaveWarning />}
      <div className="flex min-w-0 flex-1 flex-col lg:min-h-0">
        <Scanner
          input={scanner}
          onAdd={add}
          onEmptyEnter={() => lines.length > 0 && toCharge()}
          onUp={() => quantityOf(lines.length - 1)?.focus()}
        />
        {!fields.length ? (
          <p className="p-8 text-center opacity-70">
            Escanea un código o escribe el nombre. Con <kbd className="kbd kbd-sm">3*</kbd> antes,
            agrega tres.
          </p>
        ) : (
          <div
            className="min-h-0 flex-1 overflow-auto"
            onChange={() => {
              setDirty(true);
              setResult({});
            }}
            // Tras corregir una línea se sigue escaneando.
            onKeyDown={(e) => {
              if (e.key !== "Enter" || !(e.target as HTMLElement).matches("input, select")) return;
              e.preventDefault();
              scanner.current?.focus();
            }}
          >
            <table className="lines table">
              <thead>
                <tr>
                  <th className="w-10">#</th>
                  <th>Producto</th>
                  {hasLots && <th>Lote o serie</th>}
                  <th className="text-right">Cantidad</th>
                  <th className="text-right">Disponible</th>
                  {canPrice && (
                    <>
                      <th>Precio de</th>
                      <th className="text-right">Sin impuestos</th>
                      <th className="text-right">Desc.</th>
                    </>
                  )}
                  <th className="text-right">Precio</th>
                  <th className="text-right">Importe</th>
                  <th className="w-10">
                    <span className="sr-only">Quitar</span>
                  </th>
                </tr>
              </thead>
              <tbody ref={table}>
                {fields.map((field, row) => {
                  const cell = { form, row, products };
                  const line = lines[row];
                  const amount = amounts[row];
                  const quantity = typedNumber(line?.quantity ?? "");
                  return (
                    <tr key={field.key}>
                      <td className="tabular-nums opacity-60">{row + 1}</td>
                      <td className="min-w-40 px-3 py-2">{field.productLabel}</td>
                      {hasLots && (
                        <td className="min-w-44">
                          <LotCell {...cell} />
                        </td>
                      )}
                      <td className="w-24 min-w-20" data-quantity>
                        <NumberField
                          form={form}
                          name={`lines.${row}.quantity`}
                          kind="quantity"
                          places={products.get(field.productId)?.decimals === false ? 0 : 4}
                          accessibleLabel={`Cantidad, fila ${row + 1}`}
                        />
                      </td>
                      <td>
                        <AvailableCell {...cell} />
                      </td>
                      {canPrice && (
                        <>
                          <td className="min-w-40">
                            <PriceSourceCell {...cell} canPrice />
                          </td>
                          <td className="min-w-24">
                            <PriceCell {...cell} canPrice />
                          </td>
                          <td className="min-w-16">
                            <DiscountCell form={form} row={row} canPrice />
                          </td>
                        </>
                      )}
                      <td className="px-2 text-right tabular-nums">
                        {amount &&
                          !quantity.isZero() &&
                          formatMoney(amount.total.div(quantity).toDecimalPlaces(2))}
                      </td>
                      <td className="px-2 text-right font-medium tabular-nums">
                        {amount && formatMoney(amount.total)}
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-square btn-ghost btn-xs"
                          aria-label={`Quitar fila ${row + 1}`}
                          onClick={() => {
                            remove(row);
                            setDirty(true);
                            setResult({});
                            scanner.current?.focus();
                          }}
                        >
                          <Trash2 size={14} aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <aside className="flex shrink-0 flex-col gap-4 border-base-300 bg-base-200/65 p-4 max-lg:border-t lg:w-96 lg:overflow-y-auto lg:border-l">
        <div className="flex flex-col gap-1">
          <label htmlFor="customerId" className="text-sm font-medium">
            Cliente
          </label>
          <SearchField
            form={form}
            name="customerId"
            labelName="customerLabel"
            search={findCustomers}
            onChoose={chooseCustomer}
            invalid={!!customer && !customer.priceListId}
          />
          {customer && !customer.priceListId && (
            <p className="text-xs text-error">
              No tiene lista de precios. Asígnale una en Contactos para venderle.
            </p>
          )}
        </div>
        <Totals lines={amounts} />
        {lines.length > 0 && (
          <Charge
            // Si cambia el total, el cobro se escribe de nuevo.
            key={total.toFixed(2)}
            ref={charge}
            total={total}
            pending={pending}
            asking={!!result.confirm}
            onEdit={() => setResult({})}
            onCharge={(payments) =>
              run(
                () =>
                  chargeSale({
                    values: { ...ticket(), total: total.toFixed(2), payments },
                    confirmed: !!result.confirm,
                  }),
                `/caja/${id}`,
              )
            }
          />
        )}
        {(result.error || result.confirm) && (
          <p role="alert" className={`alert ${result.error ? "alert-error" : "alert-warning"}`}>
            {result.error ?? result.confirm}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {lines.length > 0 && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={pending}
              onClick={() => run(() => parkSale(ticket()), "/caja")}
            >
              Dejar pendiente
            </button>
          )}
          {parked && (
            <ConfirmActions
              disabled={pending}
              actions={[
                {
                  label: "Descartar venta",
                  accept: "Sí, descartar",
                  danger: true,
                  icon: <Ban size={15} aria-hidden="true" />,
                  run: async (confirmed) => {
                    const next = await discardTicket({ id, confirmed });
                    if (!next.error && !next.confirm) router.push("/caja");
                    return next;
                  },
                },
              ]}
            />
          )}
        </div>
      </aside>
    </div>
  );
}

type ScannerProps = {
  input: React.RefObject<HTMLInputElement | null>;
  onAdd: (product: SaleProduct, label: string, quantity: string) => void;
  /** Enter sin nada escrito. */
  onEmptyEnter: () => void;
  onUp: () => void;
};

/** "3*750123" son tres del código 750123. */
function split(text: string) {
  const [, quantity, code] = /^\s*(\d{1,6}(?:\.\d{1,4})?)\s*\*(.*)$/.exec(text) ?? [];
  return code === undefined || !Number(quantity)
    ? { quantity: "1", code: text.trim() }
    : { quantity, code: code.trim() };
}

/** Campo del lector: un código exacto entra solo; un nombre ofrece los que se parecen. */
function Scanner({ input, onAdd, onEmptyEnter, onUp }: ScannerProps) {
  const [text, setText] = useState("");
  const [list, setList] = useState<Found["products"]>();
  const [active, setActive] = useState(0);
  const [message, setMessage] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** Cada tecla invalida las búsquedas anteriores. */
  const latest = useRef(0);

  function clear() {
    clearTimeout(timer.current);
    latest.current++;
    setText("");
    setList(undefined);
  }

  function type(value: string) {
    clearTimeout(timer.current);
    const request = ++latest.current;
    setText(value);
    setList(undefined);
    setMessage("");
    const { code } = split(value);
    if (code.length < 2) return;
    timer.current = setTimeout(async () => {
      const found = await findCounterProducts(code).catch(() => undefined);
      if (!found || request !== latest.current) return;
      setActive(0);
      setList(found.products);
    }, 250);
  }

  /** El lector puede mandar otro código antes de que llegue la respuesta de este. */
  async function enter() {
    const { quantity, code } = split(text);
    const option = list?.[active];
    clear();
    if (option) return onAdd(option, option.label, quantity);
    if (!code) return onEmptyEnter();
    const request = latest.current;
    const found = await findCounterProducts(code).catch(() => undefined);
    if (!found) return setMessage(`No se pudo buscar "${code}". Inténtalo de nuevo.`);
    const { exact, products } = found;
    if (exact || products.length === 1) return onAdd(products[0], products[0].label, quantity);
    if (!products.length) return setMessage(`No se encontró "${code}".`);
    if (request !== latest.current)
      return setMessage(`"${code}" coincide con varios productos: búscalo otra vez.`);
    setText(text);
    setActive(0);
    setList(products);
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === "Enter") {
      e.preventDefault();
      if (!e.repeat) void enter();
    } else if (e.key === "ArrowDown" && list) {
      e.preventDefault();
      setActive(Math.min(active + 1, list.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (list) setActive(Math.max(active - 1, 0));
      else if (!text) onUp();
    } else if (e.key === "Escape") clear();
  }

  return (
    <div className="relative shrink-0 border-b border-base-300 p-3">
      <label className="input w-full">
        <ScanBarcode size={18} aria-hidden="true" className="opacity-60" />
        <input
          ref={input}
          autoFocus
          type="text"
          role="combobox"
          autoComplete="off"
          aria-label="Producto"
          aria-expanded={!!list}
          aria-controls="productos"
          aria-activedescendant={list?.length ? `producto-${active}` : undefined}
          placeholder="Código de barras, SKU o nombre"
          value={text}
          onChange={(e) => type(e.target.value)}
          onKeyDown={onKeyDown}
          onBlur={() => setList(undefined)}
        />
      </label>
      {list && (
        <ul
          id="productos"
          role="listbox"
          tabIndex={-1}
          className="surface absolute inset-x-3 top-full z-20 -mt-2 max-h-80 overflow-y-auto"
        >
          {list.map((p, i) => (
            <li
              key={p.id}
              id={`producto-${i}`}
              role="option"
              aria-selected={i === active}
              ref={i === active ? (li) => li?.scrollIntoView({ block: "nearest" }) : undefined}
              className={`cursor-pointer px-3 py-2 ${i === active ? "bg-primary/10 text-primary" : ""}`}
              // mousedown ocurre antes del blur que cierra la lista.
              onMouseDown={(e) => {
                e.preventDefault();
                const { quantity } = split(text);
                clear();
                onAdd(p, p.label, quantity);
              }}
              onMouseEnter={() => setActive(i)}
            >
              {p.label}
            </li>
          ))}
          {!list.length && <li className="px-3 py-2">No hay resultados.</li>}
        </ul>
      )}
      {message && (
        <p role="alert" className="mt-2 text-sm text-error">
          {message}
        </p>
      )}
    </div>
  );
}

type ChargeProps = {
  ref: React.Ref<HTMLFormElement>;
  total: Decimal;
  pending: boolean;
  /** Hay un aviso por aceptar. */
  asking: boolean;
  onEdit: () => void;
  onCharge: (payments: ChargeValues["payments"]) => void;
};

/** Formas de pago. Nace con el total en efectivo, que se cambia por lo que entregó el cliente. */
function Charge({ ref, total, pending, asking, onEdit, onCharge }: ChargeProps) {
  const form = useForm<Pick<ChargeValues, "payments">>({
    defaultValues: {
      payments: [{ method: "CASH", amount: decimalText(total), reference: "" }],
    },
  });
  const { fields, append, remove } = useFieldArray({ control: form.control, name: "payments" });
  const payments = useWatch({ control: form.control, name: "payments" });
  const paid = payments.reduce((sum, p) => sum.plus(typedNumber(p.amount)), new Decimal(0));
  const left = total.minus(paid);
  const withoutCash = payments
    .filter((p) => p.method !== "CASH")
    .reduce((sum, p) => sum.plus(typedNumber(p.amount)), new Decimal(0));
  const excess = withoutCash.greaterThan(total);
  const addPayment = () =>
    append(
      { method: "CASH", amount: decimalText(left), reference: "" },
      { focusName: `payments.${fields.length}.amount` },
    );
  return (
    <form
      ref={ref}
      noValidate
      autoComplete="off"
      className="flex flex-col gap-3"
      onChange={onEdit}
      onKeyDown={(e) => {
        const field = e.target as HTMLElement;
        if (e.key !== "Enter" || !field.matches("input, select")) return;
        e.preventDefault();
        if (e.repeat) return;
        // Se pasa a cobrar o, si falta, a otro pago. Con Tab se cambia la forma de pago.
        if (field instanceof HTMLSelectElement && field.value !== "CASH") focusNext(field);
        else if (left.greaterThan(0)) addPayment();
        else focusSubmit(e.currentTarget);
      }}
      onSubmit={(e: SubmitEvent<HTMLFormElement>) => {
        e.preventDefault();
        onCharge(form.getValues("payments").filter((p) => Number(p.amount)));
      }}
    >
      {fields.map((field, i) => (
        <div key={field.id} className="flex flex-col gap-1">
          <div className="flex items-center gap-1">
            <NumberField
              form={form}
              name={`payments.${i}.amount`}
              kind="money"
              accessibleLabel={`Importe del pago ${i + 1}`}
              className="input w-full text-lg font-semibold"
            />
            <select
              aria-label={`Forma de pago ${i + 1}`}
              className="select w-full"
              {...form.register(`payments.${i}.method`)}
            >
              {paymentMethodOptions.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
            {fields.length > 1 && (
              <button
                type="button"
                className="btn btn-square btn-ghost btn-xs"
                aria-label={`Quitar pago ${i + 1}`}
                onClick={() => {
                  remove(i);
                  onEdit();
                }}
              >
                <Trash2 size={14} aria-hidden="true" />
              </button>
            )}
          </div>
          {payments[i] && payments[i].method !== "CASH" && (
            <input
              type="text"
              aria-label={`Referencia del pago ${i + 1}`}
              placeholder="Referencia"
              maxLength={120}
              className="input input-sm w-full"
              {...form.register(`payments.${i}.reference`)}
            />
          )}
        </div>
      ))}
      <p
        role="status"
        className={`flex items-baseline justify-between text-2xl font-semibold tabular-nums ${left.greaterThan(0) ? "text-error" : ""}`}
      >
        <span className="text-base">{left.greaterThan(0) ? "Faltan" : "Cambio"}</span>
        {formatMoney(left.abs())}
      </p>
      {excess && (
        <p className="text-sm text-error">
          Solo el efectivo da cambio: lo demás no puede pasar del total.
        </p>
      )}
      <button
        type="submit"
        className={`btn btn-lg ${asking ? "btn-warning" : "btn-primary"}`}
        disabled={pending || excess || left.greaterThan(0)}
      >
        {pending ? "Guardando…" : asking ? "Cobrar de todos modos" : `Cobrar ${formatMoney(total)}`}
      </button>
      {left.greaterThan(0) && fields.length < 10 && (
        <button type="button" className="btn btn-secondary btn-sm" onClick={addPayment}>
          <Plus size={15} aria-hidden="true" />
          Otra forma de pago
        </button>
      )}
    </form>
  );
}

/** Lo que sigue tras cobrar: el ticket y la siguiente venta. */
type AfterSaleProps = {
  id: string;
  folio: string;
  /** Su factura, ya timbrada: es lo que sigue imprimir. */
  invoice?: { id: string; folio: string } | false;
};

export function AfterSale({ id, folio, invoice }: AfterSaleProps) {
  const next = useRef<HTMLAnchorElement>(null);
  const onPrinted = () => next.current?.focus();
  return (
    <>
      {invoice && (
        <PrintLink
          main
          label="Imprimir factura"
          href={`/imprimir/facturas/${invoice.id}`}
          name={invoice.folio}
          onPrinted={onPrinted}
        />
      )}
      <PrintLink
        main={!invoice}
        label="Imprimir ticket"
        href={`/imprimir/tickets/${id}`}
        name={`Ticket ${folio}`}
        onPrinted={onPrinted}
      />
      <Link ref={next} href="/caja" className="btn btn-secondary btn-sm">
        Nueva venta
      </Link>
    </>
  );
}
