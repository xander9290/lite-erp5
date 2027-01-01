import type { ReceiptData } from "@/modules/sales";
import { PrintButton } from "@/ui/print-button";

/** El rollo no tiene alto fijo: la página mide lo que el ticket, para que corte donde termina. */
const FIT = `{
  const mm = Math.ceil((document.getElementById("ticket").offsetHeight * 25.4) / 96) + 4;
  const style = document.createElement("style");
  style.textContent = "@page { margin: 0; size: 80mm " + Math.max(mm, 81) + "mm }";
  document.head.append(style);
}`;

/** Ticket para impresora térmica de 80 mm. */
export function Receipt(receipt: ReceiptData) {
  const { title, company, branch, marks, facts, lines, total, amounts, goodbye } = receipt;
  return (
    // Siempre claro: es papel. Negro puro, porque la impresora térmica no tiene grises.
    <main data-theme="zephyr" className="min-h-dvh bg-white p-4 text-black print:min-h-0 print:p-0">
      <title>{title}</title>
      <PrintButton />
      <div id="ticket" className="w-[80mm] px-[4mm] py-[2mm] text-xs leading-snug">
        <header className="text-center">
          <p className="text-base font-semibold">{company.name}</p>
          {company.taxId && <p>RFC: {company.taxId}</p>}
          <p>{[branch.name, branch.address].filter(Boolean).join(", ")}</p>
          {marks.map((m) => (
            <p key={m} className="mt-1 font-semibold">
              {m}
            </p>
          ))}
        </header>
        <dl className="my-2 border-y border-dashed border-black py-1">
          {facts.map(([label, value]) => (
            <div key={label} className="flex gap-1">
              <dt>{label}:</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <ul className="flex flex-col gap-1">
          {lines.map((l) => (
            <li key={l.id} className="break-inside-avoid">
              <p>{l.name}</p>
              {l.detail.map((d, i) => (
                <p key={i} className="pl-3">
                  {d}
                </p>
              ))}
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
            <dd>{total}</dd>
          </div>
          {amounts.map((a, i) => (
            <div key={i} className="flex justify-between">
              <dt>{a.name}</dt>
              <dd>{a.amount}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-center">{goodbye}</p>
      </div>
      <script dangerouslySetInnerHTML={{ __html: FIT }} />
    </main>
  );
}
