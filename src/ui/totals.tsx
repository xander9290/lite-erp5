import { sumLines, type LineAmounts } from "@/core/amounts";
import { formatMoney } from "@/core/money";

/** Subtotal, impuestos y total de las líneas que se están capturando. */
export function Totals({ lines }: { lines: (LineAmounts | undefined)[] }) {
  const { subtotal, taxes, total } = sumLines(lines);
  return (
    <dl className="ml-auto grid w-64 grid-cols-2 gap-1 tabular-nums">
      {[{ name: "Subtotal", amount: subtotal }, ...taxes].map((r) => (
        <div key={r.name} className="contents">
          <dt>{r.name}</dt>
          <dd className="text-right">{formatMoney(r.amount)}</dd>
        </div>
      ))}
      <dt className="border-t border-base-300 pt-1 text-base font-semibold">Total</dt>
      <dd className="border-t border-base-300 pt-1 text-right text-base font-semibold">
        {formatMoney(total)}
      </dd>
    </dl>
  );
}
