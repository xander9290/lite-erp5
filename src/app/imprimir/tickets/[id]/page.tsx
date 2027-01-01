import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { getTicket, takeOriginal } from "@/modules/sales";
import { PrintButton } from "@/ui/print-button";

/** El rollo no tiene alto fijo: la página mide lo que el ticket, para que corte donde termina. */
const FIT = `{
  const mm = Math.ceil((document.getElementById("ticket").offsetHeight * 25.4) / 96) + 4;
  const style = document.createElement("style");
  style.textContent = "@page { margin: 0; size: 80mm " + Math.max(mm, 81) + "mm }";
  document.head.append(style);
}`;

export default async function PrintTicketPage({ params }: PageProps<"/imprimir/tickets/[id]">) {
  const ctx = await pageContext("pos.use");
  const { id } = await params;
  const sale = await getTicket(ctx, id);
  if (!sale) notFound();
  const isCopy = !(await takeOriginal(ctx, id));
  const { company } = ctx;
  return (
    // Siempre claro: es papel. Negro puro, porque la impresora térmica no tiene grises.
    <main data-theme="zephyr" className="min-h-dvh bg-white p-4 text-black print:min-h-0 print:p-0">
      <title>{`Ticket ${sale.folio}`}</title>
      <PrintButton />
      <div id="ticket" className="w-[80mm] px-[4mm] py-[2mm] text-xs leading-snug">
        <header className="text-center">
          <p className="text-base font-semibold">{company.name}</p>
          {company.taxId && <p>RFC: {company.taxId}</p>}
          <p>{[sale.branch.name, sale.branch.address].filter(Boolean).join(", ")}</p>
          {isCopy && <p className="mt-1 font-semibold">COPIA</p>}
          {sale.cancelled && <p className="mt-1 font-semibold">CANCELADA</p>}
        </header>
        <dl className="my-2 border-y border-dashed border-black py-1">
          {[
            ["Folio", sale.folio],
            ["Fecha", sale.at],
            ["Caja", sale.register],
            ["Atendió", sale.cashier],
            ...(sale.isGeneric ? [] : [["Cliente", sale.customer]]),
            ...(!sale.isGeneric && sale.customerTaxId ? [["RFC", sale.customerTaxId]] : []),
          ].map(([label, value]) => (
            <div key={label} className="flex gap-1">
              <dt>{label}:</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <ul className="flex flex-col gap-1">
          {sale.lines.map((l) => (
            <li key={l.id} className="break-inside-avoid">
              <p>{l.name}</p>
              <p className="flex justify-between gap-2 tabular-nums">
                <span>
                  {l.quantity} × {l.price}
                  {l.discount && ` (desc. ${l.discount})`}
                </span>
                <span>{l.total}</span>
              </p>
            </li>
          ))}
        </ul>
        <dl className="mt-2 border-t border-dashed border-black pt-1 tabular-nums">
          <div className="flex justify-between text-base font-semibold">
            <dt>Total</dt>
            <dd>{sale.total}</dd>
          </div>
          {[...sale.payments, { id: "change", name: "Cambio", amount: sale.change }].map((p) => (
            <div key={p.id} className="flex justify-between">
              <dt>{p.name}</dt>
              <dd>{p.amount}</dd>
            </div>
          ))}
          {sale.taxes.map((t) => (
            <div key={t.name} className="flex justify-between">
              <dt>Incluye {t.name}</dt>
              <dd>{t.amount}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-center">Gracias por su compra</p>
      </div>
      <script dangerouslySetInnerHTML={{ __html: FIT }} />
    </main>
  );
}
