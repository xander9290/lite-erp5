"use client";
import {
  Ban,
  ChefHat,
  Minus,
  Plus,
  Printer,
  ScanBarcode,
  Scale,
  Trash2,
  UserPlus,
} from "lucide-react";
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
import type { Menu } from "@/modules/products";
import { ConfirmActions } from "@/ui/confirm-actions";
import { focusNext, focusSubmit } from "@/ui/focus";
import { LeaveWarning } from "@/ui/leave-warning";
import { NumberField } from "@/ui/number-field";
import { PrintLink } from "@/ui/print-link";
import { SearchField } from "@/ui/search-field";
import { Totals } from "@/ui/totals";
import {
  cancelBill,
  chargeSale,
  discardTicket,
  findCounterProducts,
  findCustomers,
  getSaleCustomer,
  getSaleProducts,
  parkSale,
  printBill,
  printTicket,
  saveBill,
} from "../actions";
import type { SaleCustomer, SaleProduct } from "../queries";
import { MAX_PAYMENTS, type BillValues, type ChargeValues, type SaleValues } from "../schemas";
import { priceLines } from "../pricing";
import { BillFields, DeliveryDialog } from "./bill-forms";
import { MenuButtons, ModifierDialog, type Picked } from "./menu";
import {
  AvailableCell,
  DiscountCell,
  lineDetail,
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
  /** Una caja de restaurante vende con botones. */
  menu?: Menu;
  /** Cuenta de restaurante. Se guarda y se envía sin turno; cobrarla sí lo pide. */
  bill?: { values: BillValues; canCharge: boolean };
  onSoldOut: (input: { id: string; branchId: string; soldOut: boolean }) => Promise<ActionResult>;
  /** Peso en kilos de la báscula de la caja, si tiene. */
  weigh?: () => Promise<{ error?: string; value?: string }>;
};

/** Producto al que se le eligen modificadores; `row` si ya está en la venta. */
type Picking = { product: SaleProduct; label: string; quantity: string; row?: number };
const NOTHING: Picked = { modifiers: [], note: "" };

/** Pantalla de venta de una caja: se captura con el lector, el teclado o botones, y se cobra al lado. */
export function Counter({
  id: first,
  values,
  parked,
  canPrice,
  menu,
  bill,
  onSoldOut,
  weigh,
  ...initial
}: CounterProps) {
  const router = useRouter();
  // El mismo hasta guardarla, aunque la página se vuelva a consultar: así no se duplica.
  const [id] = useState(first);
  const form = useForm<SaleValues>({ defaultValues: values });
  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: "lines",
    keyName: "key",
  });
  const billForm = useForm<BillValues>({ defaultValues: bill?.values });
  const [charging, setCharging] = useState(!bill);
  const isDelivery = bill?.values.type === "DELIVERY";
  /** Ventana abierta: el cliente al que se le agrega un domicilio, o nulo si es uno nuevo. */
  const [registering, setRegistering] = useState<{
    customer: SaleCustomer | null;
    typed: string;
  }>();
  /** El último cliente registrado; vuelve a pintar el campo con su nombre. */
  const [registered, setRegistered] = useState("");
  /** Lo último que se buscó en Cliente, para no volver a escribirlo al registrarlo. */
  const typed = useRef("");
  const [customer, setCustomer] = useState(initial.customer);
  const [products, setProducts] = useState<Products>(
    () => new Map(initial.products.map((p) => [p.id, p])),
  );
  const [picking, setPicking] = useState<Picking>();
  const [weighing, setWeighing] = useState(false);
  const [soldOut, setSoldOut] = useState(
    () => new Set(menu?.products.filter((p) => p.soldOut).map((p) => p.id)),
  );
  const [dirty, setDirty] = useState(false);
  const [result, setResult] = useState<ActionResult>({});
  const [pending, start] = useTransition();
  const table = useRef<HTMLTableSectionElement>(null);
  const scanner = useRef<HTMLInputElement>(null);
  const charge = useRef<HTMLFormElement>(null);
  const order = useRef<HTMLElement>(null);
  /** En una cuenta: enviar o, si no hay nada nuevo, cobrar. */
  const next = useRef<HTMLButtonElement>(null);
  const { lines, amounts } = usePricedLines(form, products);
  const { total } = sumLines(amounts);
  const source = customer?.priceListId ?? "base";
  const hasNew = lines.some((l) => !l.sent);
  const hasLots = lines.some((l) => products.get(l.productId)?.tracked);

  // Al elegir cobrar se sigue con el importe.
  useEffect(() => {
    if (bill && charging) charge.current?.querySelector("input")?.select();
  }, [bill, charging]);
  // El botón pierde el foco mientras guarda; se le regresa para aceptar el aviso o corregir.
  useEffect(() => {
    if (pending || document.activeElement !== document.body) return;
    if (charge.current) focusSubmit(charge.current);
    else ((result.error && next.current) || scanner.current)?.focus();
  }, [pending, result]);

  const edited = () => {
    setDirty(true);
    setResult({});
  };

  const learn = (found: SaleProduct[]) =>
    setProducts((all) => new Map([...all, ...found.map((p) => [p.id, p] as const)]));

  /** Suma a la línea del mismo producto y precio, o agrega otra. */
  function add(
    product: SaleProduct,
    label: string,
    quantity: string,
    { modifiers, note }: Picked = NOTHING,
  ) {
    learn([product]);
    setDirty(true);
    if (Number(quantity)) setResult({});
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
        !l.sent &&
        l.productId === product.id &&
        l.lotCode === lotCode &&
        l.source === source &&
        !Number(l.discount) &&
        (l.note ?? "") === note &&
        [...(l.modifiers ?? [])].sort().join() === [...modifiers].sort().join(),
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
          modifiers,
          note,
        },
        { shouldFocus: false },
      );
    else
      form.setValue(
        `lines.${same}.quantity`,
        typedNumber(now[same].quantity).plus(quantity).toFixed(),
      );
    // Lo recién agregado, el total y los botones quedan a la vista.
    if (menu)
      setTimeout(() =>
        order.current?.scrollTo({ top: order.current.scrollHeight, behavior: "smooth" }),
      );
  }

  /** Lee la báscula. Si no responde, avisa y devuelve cero para escribir el peso a mano. */
  async function readWeight() {
    setWeighing(true);
    const { error, value = "0" } = await weigh!().catch(() => ({ ...FAILED, value: "0" }));
    setWeighing(false);
    setResult(error ? { error: `${error} Escribe el peso.` } : {});
    return value;
  }

  async function weighLine(row: number, productId: string) {
    const weight = await readWeight();
    // Mientras pesaba pudo quitarse una línea.
    if (!Number(weight) || form.getValues(`lines.${row}.productId`) !== productId) return;
    form.setValue(`lines.${row}.quantity`, typedNumber(weight).toFixed());
    setDirty(true);
  }

  /** Toma el peso si se vende por kilo y, en restaurante, pregunta los modificadores. */
  async function pick(product: SaleProduct, label: string, typed?: string) {
    if (soldOut.has(product.id))
      return setResult({ error: `${label.split(" · ")[0]} está agotado.` });
    const quantity = typed ?? (weigh && product.weighed ? await readWeight() : "1");
    if (menu && product.groups.length) setPicking({ product, label, quantity });
    else add(product, label, quantity);
    if (!Number(quantity))
      setTimeout(() => {
        const rows = form.getValues("lines");
        quantityOf(rows.findLastIndex((l) => l.productId === product.id))?.select();
      });
  }

  function accept(picked: Picked) {
    if (!picking) return;
    const { product, label, quantity, row } = picking;
    if (row === undefined) return add(product, label, quantity, picked);
    form.setValue(`lines.${row}.modifiers`, picked.modifiers);
    form.setValue(`lines.${row}.note`, picked.note);
    edited();
  }

  function drop(row: number) {
    remove(row);
    edited();
    if (!menu) scanner.current?.focus();
  }

  const lineOf = (productId: string, quantity: string) => ({
    ...{ productId, quantity, source, unitPrice: "", discount: "" },
  });
  const priceOf = (productId: string) => {
    const amount = priceLines([lineOf(productId, "1")], products)[0];
    return amount && formatMoney(amount.total);
  };

  /** Llena a quién y a dónde se entrega. Sin domicilios, abre la ventana para registrarlo. */
  function fillBill(next: SaleCustomer, isNew: boolean) {
    if (!bill || bill.values.type === "TABLE" || next.isGeneric) return;
    billForm.setValue("name", next.name);
    billForm.setValue("phone", next.phone);
    if (!isDelivery) return;
    const { places } = next;
    billForm.setValue("address", (isNew || places.length === 1 ? places.at(-1) : "") ?? "");
    if (!places.length) setRegistering({ customer: next, typed: "" });
    else if (places.length > 1 && !isNew)
      setTimeout(() => document.querySelector<HTMLElement>("[name=address]")?.focus());
  }

  async function chooseCustomer(customerId: string, isNew = false) {
    typed.current = "";
    scanner.current?.focus();
    setDirty(true);
    setResult({});
    const next = await getSaleCustomer(customerId).catch(() => null);
    if (!next || form.getValues("customerId") !== customerId) return;
    setCustomer(next);
    fillBill(next, isNew);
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
    return { id, customerId, lines, ...(bill && { bill: billForm.getValues() }) };
  };
  const save = (send: boolean) =>
    run(() => saveBill({ values: { ...ticket(), bill: billForm.getValues() }, send }), "/cuentas");
  const toCharge = () =>
    (charge.current
      ? charge.current.querySelector<HTMLElement>("input, button[type=submit]")
      : next.current
    )?.focus();
  const quantityOf = (row: number) =>
    table.current?.rows[row]?.querySelector<HTMLInputElement>("[data-quantity] input");

  const customerField = (
    <div className="flex flex-col gap-1">
      <label htmlFor="customerId" className="text-sm font-medium">
        Cliente
      </label>
      <div className="flex items-start gap-1">
        <div className="flex-1">
          <SearchField
            key={registered}
            form={form}
            name="customerId"
            labelName="customerLabel"
            search={(q) => {
              if (q.trim()) typed.current = q.trim();
              return findCustomers(q);
            }}
            onChoose={(id) => void chooseCustomer(id)}
            invalid={!!customer && !customer.priceListId}
          />
        </div>
        {isDelivery && (
          <button
            type="button"
            className="btn btn-square btn-secondary btn-sm"
            aria-label="Nuevo cliente"
            title="Nuevo cliente"
            onClick={() => setRegistering({ customer: null, typed: typed.current })}
          >
            <UserPlus size={15} aria-hidden="true" />
          </button>
        )}
      </div>
      {customer && !customer.priceListId && (
        <p className="text-xs text-error">
          No tiene lista de precios. Asígnale una en Contactos para venderle.
        </p>
      )}
    </div>
  );

  return (
    <div
      className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden"
      onKeyDown={(e) => {
        if (e.key !== "Escape" || e.defaultPrevented) return;
        scanner.current?.focus();
      }}
    >
      {dirty && !pending && <LeaveWarning />}
      {registering && (
        <DeliveryDialog
          customer={registering.customer}
          typed={registering.typed}
          onClose={() => setRegistering(undefined)}
          onSaved={async (customerId) => {
            const found = await getSaleCustomer(customerId).catch(() => null);
            form.setValue("customerId", customerId);
            form.setValue("customerLabel", found?.name ?? "");
            setRegistered(customerId);
            await chooseCustomer(customerId, true);
          }}
        />
      )}
      <div className="flex min-w-0 flex-1 flex-col lg:min-h-0">
        <Scanner
          input={scanner}
          onAdd={(product, label, quantity, amount) => {
            // La etiqueta trae el importe: la cantidad sale del precio con impuestos.
            const price =
              amount &&
              priceLines([lineOf(product.id, "1000")], new Map([[product.id, product]]))[0];
            void pick(
              product,
              label,
              price && !price.total.isZero()
                ? typedNumber(amount!).times(1000).div(price.total).toDecimalPlaces(4).toFixed()
                : quantity,
            );
          }}
          autoFocus={!menu}
          onEmptyEnter={() => lines.length > 0 && toCharge()}
          onUp={() => quantityOf(lines.length - 1)?.focus()}
        />
        {menu ? (
          <MenuButtons
            menu={menu}
            priceOf={priceOf}
            onPick={(p) => {
              const product = products.get(p.id);
              if (product) void pick(product, p.label);
            }}
            soldOut={soldOut}
            onSoldOut={async (productId, out) => {
              const result = await onSoldOut({
                id: productId,
                branchId: menu.branchId,
                soldOut: out,
              });
              if (!result.error)
                setSoldOut(
                  (all) =>
                    new Set(out ? [...all, productId] : [...all].filter((p) => p !== productId)),
                );
              return result;
            }}
          />
        ) : !fields.length ? (
          <p className="p-8 text-center opacity-70">
            Escanea un código o escribe el nombre. Con <kbd className="kbd kbd-sm">3*</kbd> antes,
            agrega tres.
          </p>
        ) : (
          <div
            className="min-h-0 flex-1 overflow-auto"
            onChange={edited}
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
                      <td className="min-w-40 px-3 py-2">
                        {field.productLabel}
                        {line && (
                          <span className="block text-xs opacity-70">
                            {lineDetail(line, products.get(field.productId))}
                          </span>
                        )}
                      </td>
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
                      <td className="whitespace-nowrap">
                        {weigh && products.get(field.productId)?.weighed && (
                          <button
                            type="button"
                            className="btn btn-square btn-ghost btn-xs"
                            aria-label={`Pesar fila ${row + 1}`}
                            disabled={weighing}
                            onClick={() => void weighLine(row, field.productId)}
                          >
                            <Scale size={14} aria-hidden="true" />
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-square btn-ghost btn-xs"
                          aria-label={`Quitar fila ${row + 1}`}
                          onClick={() => drop(row)}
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

      <aside
        ref={order}
        className="flex shrink-0 flex-col gap-4 border-base-300 bg-base-200/65 p-4 max-lg:border-t lg:w-96 lg:overflow-y-auto lg:border-l"
      >
        {isDelivery && customerField}
        {bill && (
          <BillFields
            form={billForm}
            customer={customer}
            onNewPlace={() => setRegistering({ customer, typed: "" })}
            isNew={!bill.values.version}
            onEdit={edited}
            onDone={() => scanner.current?.focus()}
          />
        )}
        {!isDelivery && customerField}
        {menu && (
          <ul
            aria-label="Productos"
            className="flex flex-col divide-y divide-base-300 rounded-box border border-base-300 bg-base-100"
            onChange={edited}
          >
            {!fields.length && <li className="p-4 text-center opacity-70">Toca un producto.</li>}
            {fields.map((field, row) => {
              const line = lines[row];
              const amount = amounts[row];
              const product = products.get(field.productId);
              const quantity = typedNumber(line?.quantity ?? "");
              const name = field.productLabel.split(" · ")[0];
              const step = (by: number) => {
                const next = quantity.plus(by);
                if (next.lessThanOrEqualTo(0)) return drop(row);
                form.setValue(`lines.${row}.quantity`, next.toFixed());
                edited();
              };
              return (
                <li key={field.key} className="flex flex-col gap-1 p-2">
                  <div className="flex items-start gap-2">
                    <button
                      type="button"
                      className="flex-1 cursor-pointer text-left"
                      disabled={!product || !!line?.sent}
                      aria-label={`Cambiar ${name}`}
                      onClick={() =>
                        product && setPicking({ product, label: name, quantity: "1", row })
                      }
                    >
                      <span className="font-medium">{name}</span>
                      {line && (
                        <span className="block text-xs opacity-70">
                          {lineDetail(line, product)}
                        </span>
                      )}
                    </button>
                    <span className="font-medium tabular-nums">
                      {amount && formatMoney(amount.total)}
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    {line?.sent ? (
                      <span className="flex items-center gap-2 text-sm tabular-nums">
                        {line.quantity}
                        <span
                          className={`badge badge-soft badge-sm ${line.sent.ready ? "badge-success" : "badge-info"}`}
                        >
                          {line.sent.ready ? "Listo" : "Enviado"}
                        </span>
                      </span>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="btn btn-square btn-secondary btn-sm"
                          aria-label={`Uno menos de ${name}`}
                          onClick={() => step(-1)}
                        >
                          <Minus size={14} aria-hidden="true" />
                        </button>
                        <span className="w-14">
                          <NumberField
                            form={form}
                            name={`lines.${row}.quantity`}
                            kind="quantity"
                            places={product?.decimals === false ? 0 : 4}
                            accessibleLabel={`Cantidad de ${name}`}
                          />
                        </span>
                        <button
                          type="button"
                          className="btn btn-square btn-secondary btn-sm"
                          aria-label={`Uno más de ${name}`}
                          onClick={() => step(1)}
                        >
                          <Plus size={14} aria-hidden="true" />
                        </button>
                        {weigh && product?.weighed && (
                          <button
                            type="button"
                            className="btn btn-square btn-ghost btn-sm"
                            aria-label={`Pesar ${name}`}
                            disabled={weighing}
                            onClick={() => void weighLine(row, field.productId)}
                          >
                            <Scale size={14} aria-hidden="true" />
                          </button>
                        )}
                      </>
                    )}
                    {canPrice && (
                      <label className="ml-auto flex items-center gap-1 text-xs">
                        Desc.
                        <span className="w-14">
                          <DiscountCell form={form} row={row} canPrice />
                        </span>
                      </label>
                    )}
                    {!line?.sent && (
                      <button
                        type="button"
                        className={`btn btn-square btn-ghost btn-sm ${canPrice ? "" : "ml-auto"}`}
                        aria-label={`Quitar ${name}`}
                        onClick={() => drop(row)}
                      >
                        <Trash2 size={14} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <Totals lines={amounts} />
        {lines.length > 0 && charging && (
          <Charge
            // Si cambia el total, el cobro se escribe de nuevo.
            key={total.toFixed(2)}
            ref={charge}
            total={total}
            isRestaurant={!!menu}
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
        {weighing && (
          <p role="status" className="alert alert-info">
            <span className="loading loading-xs loading-spinner" />
            Leyendo la báscula…
          </p>
        )}
        {(result.error || result.confirm) && (
          <p role="alert" className={`alert ${result.error ? "alert-error" : "alert-warning"}`}>
            {result.error ?? result.confirm}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {bill && hasNew && !charging && (
            <button
              ref={next}
              type="button"
              className="btn w-full btn-primary"
              disabled={pending}
              onClick={() => save(true)}
            >
              <ChefHat size={18} aria-hidden="true" />
              Enviar a la cocina
            </button>
          )}
          {bill?.canCharge && lines.length > 0 && (
            <button
              ref={hasNew ? undefined : next}
              type="button"
              className={`btn ${hasNew || charging ? "btn-secondary btn-sm" : "w-full btn-primary"}`}
              disabled={pending}
              onClick={() => {
                setResult({});
                setCharging(!charging);
              }}
            >
              {charging ? "Volver al pedido" : "Cobrar"}
            </button>
          )}
          {bill && lines.length > 0 && !charging && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={pending}
              onClick={() => save(false)}
            >
              {hasNew ? "Guardar sin enviar" : "Guardar"}
            </button>
          )}
          {!bill && lines.length > 0 && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={pending}
              onClick={() => run(() => parkSale(ticket()), "/caja")}
            >
              Dejar pendiente
            </button>
          )}
          {parked && !lines.some((l) => l.sent) && (
            <ConfirmActions
              disabled={pending}
              actions={[
                {
                  label: bill ? "Descartar cuenta" : "Descartar venta",
                  accept: "Sí, descartar",
                  danger: true,
                  icon: <Ban size={15} aria-hidden="true" />,
                  run: async (confirmed) => {
                    const discard = bill ? cancelBill : discardTicket;
                    const next = await discard({ id, confirmed });
                    if (!next.error && !next.confirm) router.push(bill ? "/cuentas" : "/caja");
                    return next;
                  },
                },
              ]}
            />
          )}
        </div>
      </aside>
      {picking && (
        <ModifierDialog
          product={picking.product}
          label={picking.label.split(" · ")[0]}
          values={
            picking.row === undefined
              ? undefined
              : {
                  modifiers: lines[picking.row]?.modifiers ?? [],
                  note: lines[picking.row]?.note ?? "",
                }
          }
          onAccept={accept}
          onClose={() => setPicking(undefined)}
        />
      )}
    </div>
  );
}

type ScannerProps = {
  input: React.RefObject<HTMLInputElement | null>;
  /** Con botones no: en una tableta abriría el teclado. */
  autoFocus: boolean;
  /** Sin `quantity` no se escribió: es una, o lo que marque la báscula. */
  onAdd: (product: SaleProduct, label: string, quantity?: string, amount?: string) => void;
  /** Enter sin nada escrito. */
  onEmptyEnter: () => void;
  onUp: () => void;
};

/** "3*750123" son tres del código 750123. */
function split(text: string): { quantity?: string; code: string } {
  const [, quantity, code] = /^\s*(\d{1,6}(?:\.\d{1,4})?)\s*\*(.*)$/.exec(text) ?? [];
  return code === undefined || !Number(quantity)
    ? { code: text.trim() }
    : { quantity, code: code.trim() };
}

/** Campo del lector: un código exacto entra solo; un nombre ofrece los que se parecen. */
function Scanner({ input, autoFocus, onAdd, onEmptyEnter, onUp }: ScannerProps) {
  const [text, setText] = useState("");
  const [list, setList] = useState<Found>();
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
      setList(found);
    }, 250);
  }

  /** El lector puede mandar otro código antes de que llegue la respuesta de este. */
  async function enter() {
    const { quantity, code } = split(text);
    const option = list?.products[active];
    clear();
    const accept = ({ label }: Found, product: Found["products"][number]) =>
      onAdd(product, product.label, label?.quantity ?? quantity, label?.amount);
    if (option) return accept(list!, option);
    if (!code) return onEmptyEnter();
    const request = latest.current;
    const found = await findCounterProducts(code).catch(() => undefined);
    if (!found) return setMessage(`No se pudo buscar "${code}". Inténtalo de nuevo.`);
    const { exact, products } = found;
    if (exact || products.length === 1) return accept(found, products[0]);
    if (!products.length) return setMessage(`No se encontró "${code}".`);
    if (request !== latest.current)
      return setMessage(`"${code}" coincide con varios productos: búscalo otra vez.`);
    setText(text);
    setActive(0);
    setList(found);
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === "Enter") {
      e.preventDefault();
      if (!e.repeat) void enter();
    } else if (e.key === "ArrowDown" && list) {
      e.preventDefault();
      setActive(Math.min(active + 1, list.products.length - 1));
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
          autoFocus={autoFocus}
          type="text"
          role="combobox"
          autoComplete="off"
          aria-label="Producto"
          aria-expanded={!!list}
          aria-controls="productos"
          aria-activedescendant={list?.products.length ? `producto-${active}` : undefined}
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
          {list.products.map((p, i) => (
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
          {!list.products.length && <li className="px-3 py-2">No hay resultados.</li>}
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
  /** En un restaurante se divide en partes y se recibe propina. */
  isRestaurant: boolean;
  pending: boolean;
  /** Hay un aviso por aceptar. */
  asking: boolean;
  onEdit: () => void;
  onCharge: (payments: ChargeValues["payments"]) => void;
};

/** Formas de pago. Nace con el total en efectivo, que se cambia por lo que entregó el cliente. */
function Charge({ ref, total, isRestaurant, pending, asking, onEdit, onCharge }: ChargeProps) {
  const form = useForm<Pick<ChargeValues, "payments"> & { parts: string }>({
    defaultValues: {
      payments: [{ method: "CASH", amount: decimalText(total), reference: "", tip: "" }],
      parts: "",
    },
  });
  const { fields, append, remove, replace } = useFieldArray({
    control: form.control,
    name: "payments",
  });
  const payments = useWatch({ control: form.control, name: "payments" });
  const paid = payments.reduce((sum, p) => sum.plus(typedNumber(p.amount)), new Decimal(0));
  const tipOf = (p: (typeof payments)[number]) => typedNumber(p.tip ?? "");
  const toPay = payments.reduce((sum, p) => sum.plus(tipOf(p)), total);
  const left = toPay.minus(paid);
  const withoutCash = payments
    .filter((p) => p.method !== "CASH")
    .reduce((sum, p) => sum.plus(typedNumber(p.amount)).minus(tipOf(p)), new Decimal(0));
  const excess = withoutCash.greaterThan(total);
  const addPayment = () =>
    append(
      { method: "CASH", amount: decimalText(left), reference: "", tip: "" },
      { focusName: `payments.${fields.length}.amount` },
    );
  /** La propina se suma a su pago, salvo que salga del cambio. */
  function onTip(i: number) {
    const before = payments[i];
    if (before.method === "CASH" && left.isNegative()) return;
    const change = typedNumber(form.getValues(`payments.${i}.tip`) ?? "").minus(tipOf(before));
    const amount = Decimal.max(typedNumber(before.amount).plus(change), 0);
    form.setValue(`payments.${i}.amount`, decimalText(amount));
  }
  /** Un pago por persona; el último lleva los centavos que sobran. */
  function splitEvenly() {
    const count = Math.min(Number(form.getValues("parts")), MAX_PAYMENTS);
    if (!count) return;
    const part = total.div(count).toDecimalPlaces(2, Decimal.ROUND_DOWN);
    replace(
      Array.from({ length: count }, (_, i) => ({
        method: "CASH" as const,
        amount: decimalText(i === count - 1 ? total.minus(part.times(i)) : part),
        reference: "",
        tip: "",
      })),
    );
    form.setValue("parts", "");
    onEdit();
    setTimeout(() => form.setFocus("payments.0.amount"));
  }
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
        if (field.matches("[name=parts]") && Number(form.getValues("parts"))) return splitEvenly();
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
          <div className="flex items-center gap-1">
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
            {isRestaurant && (
              <label
                className="ml-auto flex shrink-0 items-center gap-2 text-sm"
                onChange={() => onTip(i)}
              >
                Propina
                <span className="w-24">
                  <NumberField
                    form={form}
                    name={`payments.${i}.tip`}
                    kind="money"
                    accessibleLabel={`Propina del pago ${i + 1}`}
                  />
                </span>
              </label>
            )}
          </div>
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
        {pending ? "Guardando…" : asking ? "Cobrar de todos modos" : `Cobrar ${formatMoney(toPay)}`}
      </button>
      {left.greaterThan(0) && fields.length < MAX_PAYMENTS && (
        <button type="button" className="btn btn-secondary btn-sm" onClick={addPayment}>
          <Plus size={15} aria-hidden="true" />
          Otra forma de pago
        </button>
      )}
      {isRestaurant && (
        <div className="flex items-center justify-between gap-2 text-sm">
          <label htmlFor="parts">Dividir en partes iguales</label>
          <span className="flex items-center gap-1">
            <span className="w-16">
              <NumberField form={form} id="parts" name="parts" kind="integer" />
            </span>
            <button type="button" className="btn btn-secondary btn-sm" onClick={splitEvenly}>
              Dividir
            </button>
          </span>
        </div>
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
  /** El ticket salió solo en la impresora de la caja. */
  printed: boolean;
  /** Se cobró una cuenta: lo que sigue son las demás. */
  isBill: boolean;
};

/** Manda algo a la impresora del local, por el puente. */
function PrintButton({ label, run }: { label: string; run: () => Promise<ActionResult> }) {
  return (
    <ConfirmActions
      actions={[{ label, accept: label, icon: <Printer size={15} aria-hidden="true" />, run }]}
    />
  );
}

export const PrintBillButton = ({ id }: { id: string }) => (
  <PrintButton label="Imprimir" run={() => printBill(id)} />
);

export function AfterSale({ id, folio, invoice, printed, isBill }: AfterSaleProps) {
  const next = useRef<HTMLAnchorElement>(null);
  // Si el ticket ya salió solo, lo que sigue es otra venta.
  useEffect(() => {
    if (printed && !invoice) next.current?.focus();
  }, [printed, invoice]);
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
      {printed ? (
        <PrintButton label="Imprimir copia" run={() => printTicket(id)} />
      ) : (
        <PrintLink
          main={!invoice}
          label="Imprimir ticket"
          href={`/imprimir/tickets/${id}`}
          name={`Ticket ${folio}`}
          onPrinted={onPrinted}
        />
      )}
      <Link ref={next} href={isBill ? "/cuentas" : "/caja"} className="btn btn-secondary btn-sm">
        {isBill ? "Cuentas" : "Nueva venta"}
      </Link>
    </>
  );
}
