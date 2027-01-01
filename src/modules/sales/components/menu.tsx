"use client";
import { ArrowLeft, X } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent, type SubmitEvent } from "react";
import type { ActionResult } from "@/core/action";
import {
  chosenModifiers,
  groupRule,
  modifierProblem,
  type ButtonColor,
  type ModifierGroup,
} from "@/core/menu";
import { formatMoney } from "@/core/money";
import type { Menu } from "@/modules/products";
import type { SaleProduct } from "../queries";

/** El de la categoría va lleno y el de sus productos, tenue. */
const COLORS: Record<ButtonColor, { category: string; product: string }> = {
  primary: { category: "bg-primary text-primary-content", product: "border-primary bg-primary/10" },
  info: { category: "bg-info text-info-content", product: "border-info bg-info/10" },
  success: { category: "bg-success text-success-content", product: "border-success bg-success/10" },
  warning: { category: "bg-warning text-warning-content", product: "border-warning bg-warning/10" },
  accent: { category: "bg-accent text-accent-content", product: "border-accent bg-accent/10" },
  error: { category: "bg-error text-error-content", product: "border-error bg-error/10" },
  neutral: {
    category: "bg-neutral text-neutral-content",
    product: "border-neutral bg-neutral/10",
  },
};
const ARROWS: Record<string, [number, number]> = {
  ArrowRight: [1, 0],
  ArrowLeft: [-1, 0],
  ArrowDown: [0, 1],
  ArrowUp: [0, -1],
};

/** Las flechas pasan al botón más cercano en esa dirección. */
function moveFocus(e: KeyboardEvent<HTMLElement>) {
  const arrow = ARROWS[e.key];
  if (!arrow) return;
  e.preventDefault();
  const center = (b: Element) => {
    const r = b.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  };
  const from = center(e.target as HTMLElement);
  const [dx, dy] = arrow;
  const near = [...e.currentTarget.querySelectorAll<HTMLElement>("button:enabled")]
    .map((button) => {
      const to = center(button);
      const along = (to.x - from.x) * dx + (to.y - from.y) * dy;
      const aside = Math.abs((to.x - from.x) * dy) + Math.abs((to.y - from.y) * dx);
      return { button, along, aside, distance: along + aside * 3 };
    })
    // A los lados, solo en el mismo renglón.
    .filter((b) => b.along > 4 && (!dx || b.aside < 30))
    .sort((a, b) => a.distance - b.distance);
  near[0]?.button.focus();
}

type MenuProps = {
  menu: Menu;
  /** Con impuestos, según la lista del cliente. */
  priceOf: (productId: string) => string | undefined;
  onPick: (product: Menu["products"][number]) => void;
  soldOut: Set<string>;
  onSoldOut: (id: string, soldOut: boolean) => Promise<ActionResult>;
};

/** Botones de una caja de restaurante: categorías, subcategorías y productos. */
export function MenuButtons({ menu, priceOf, onPick, soldOut, onSoldOut }: MenuProps) {
  const { categories } = menu;
  const roots = categories.filter((c) => !c.parentId);
  const loose = menu.products.some((p) => !p.categoryId);
  const [at, setAt] = useState<string | null>(roots[0]?.id ?? null);
  const [marking, setMarking] = useState(false);
  const [error, setError] = useState<string>();
  const grid = useRef<HTMLDivElement>(null);
  const current = categories.find((c) => c.id === at);
  const root = (id: string | null): string | null => {
    const parent = categories.find((c) => c.id === id)?.parentId;
    return parent ? root(parent) : id;
  };
  // Al entrar a una subcategoría desaparece el botón que se tocó.
  useEffect(() => {
    if (document.activeElement === document.body)
      grid.current?.querySelector<HTMLElement>("button:not([data-back])")?.focus();
  }, [at]);

  async function mark(id: string) {
    setError(undefined);
    const result = await onSoldOut(id, !soldOut.has(id)).catch(() => ({
      error: "No se pudo guardar. Inténtalo de nuevo.",
    }));
    setError(result.error);
  }

  const big = "btn h-auto min-h-16 flex-col gap-0.5 px-2 py-2 leading-tight whitespace-normal";
  if (!menu.products.length)
    return (
      <p className="p-8 text-center opacity-70">
        Aún no hay botones: crea productos que se vendan y dales una categoría.
      </p>
    );
  return (
    <div className="flex min-h-0 flex-1 flex-col" onKeyDown={moveFocus}>
      <div className="flex shrink-0 flex-wrap gap-2 border-b border-base-300 p-3">
        {[...roots, ...(loose ? [{ id: null, name: "Otros", color: "neutral" as const }] : [])].map(
          (c, i) => (
            <button
              key={c.id ?? "otros"}
              type="button"
              autoFocus={!i}
              aria-pressed={root(at) === c.id}
              className={`btn min-h-12 ${COLORS[c.color].category} ${root(at) === c.id ? "border-b-4 border-b-base-content" : "opacity-70"}`}
              onClick={() => setAt(c.id)}
            >
              {c.name}
            </button>
          ),
        )}
        <button
          type="button"
          aria-pressed={marking}
          className={`btn ml-auto min-h-12 ${marking ? "btn-warning" : "btn-ghost"}`}
          onClick={() => setMarking(!marking)}
        >
          {marking ? "Listo" : "Agotados"}
        </button>
      </div>
      {(marking || error) && (
        <p
          role={error ? "alert" : "status"}
          className={`mx-3 mt-3 alert ${error ? "alert-error" : "alert-warning"}`}
        >
          {error ?? "Toca lo que se agotó, o lo que ya volvió a haber."}
        </p>
      )}
      <div
        ref={grid}
        className="grid min-h-0 flex-1 grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] content-start gap-2 overflow-y-auto p-3"
      >
        {current?.parentId && (
          <button
            type="button"
            data-back
            className={`${big} btn-ghost border border-base-300`}
            onClick={() => setAt(current.parentId)}
          >
            <ArrowLeft size={18} aria-hidden="true" />
            Atrás
          </button>
        )}
        {at &&
          categories
            .filter((c) => c.parentId === at)
            .map((c) => (
              <button
                key={c.id}
                type="button"
                className={`${big} ${COLORS[c.color].category}`}
                onClick={() => setAt(c.id)}
              >
                {c.name}
              </button>
            ))}
        {menu.products
          .filter((p) => p.categoryId === at)
          .map((p) => {
            const out = soldOut.has(p.id);
            return (
              <button
                key={p.id}
                type="button"
                disabled={out && !marking}
                className={`${big} border-2 font-medium text-base-content ${COLORS[p.color].product}`}
                onClick={() => (marking ? mark(p.id) : onPick(p))}
              >
                <span className={out ? "line-through" : ""}>{p.name}</span>
                <span className="text-xs font-normal tabular-nums opacity-80">
                  {out ? "Agotado" : priceOf(p.id)}
                </span>
              </button>
            );
          })}
      </div>
    </div>
  );
}

export type Picked = { modifiers: string[]; note: string };

type DialogProps = {
  product: SaleProduct;
  label: string;
  /** Los de una línea que se está corrigiendo. */
  values?: Picked;
  onAccept: (picked: Picked) => void;
  onClose: () => void;
};

/** Pregunta los modificadores y la nota de un producto. */
export function ModifierDialog({ product, label, values, onAccept, onClose }: DialogProps) {
  const { groups } = product;
  const dialog = useRef<HTMLDialogElement>(null);
  const [ids, setIds] = useState(() =>
    chosenModifiers(groups, values?.modifiers ?? []).map((m) => m.id),
  );
  const [note, setNote] = useState(values?.note ?? "");
  const problem = modifierProblem(groups, ids);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    element?.querySelector<HTMLElement>("input")?.focus();
  }, []);
  const close = () => dialog.current?.close();

  function toggle(group: ModifierGroup, id: string) {
    if (ids.includes(id)) return setIds(ids.filter((i) => i !== id));
    // Donde solo cabe uno, elegir otro lo cambia.
    const others =
      group.maximum === 1 ? ids.filter((i) => !group.options.some((o) => o.id === i)) : ids;
    setIds([...others, id]);
  }

  return (
    <dialog
      ref={dialog}
      aria-label={label}
      className="modal"
      onClose={onClose}
      // Escape aquí solo cierra la ventana.
      onKeyDown={(e) => e.stopPropagation()}
    >
      <form
        className="modal-box flex max-h-[90dvh] max-w-2xl flex-col p-0"
        onSubmit={(e: SubmitEvent<HTMLFormElement>) => {
          e.preventDefault();
          if (problem) return;
          close();
          onAccept({ modifiers: ids, note: note.trim() });
        }}
      >
        <header className="flex items-center gap-2 border-b border-base-300 px-4 py-3">
          <h2 className="mr-auto font-semibold">{label}</h2>
          <button
            type="button"
            aria-label="Cerrar"
            className="btn btn-square btn-ghost btn-sm"
            onClick={close}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </header>
        <div className="flex min-h-0 flex-col gap-4 overflow-y-auto p-4">
          {groups.map((group) => {
            const count = group.options.filter((o) => ids.includes(o.id)).length;
            const full = group.maximum !== null && group.maximum > 1 && count >= group.maximum;
            return (
              <fieldset key={group.id}>
                <legend className="mb-2 font-medium">
                  {group.name}{" "}
                  <span
                    className={`text-sm font-normal ${count < group.minimum ? "text-error" : "opacity-70"}`}
                  >
                    · {groupRule(group)}
                  </span>
                </legend>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-2">
                  {group.options.map((o) => (
                    <label
                      key={o.id}
                      className="flex min-h-12 cursor-pointer items-center gap-2 rounded-field border border-base-300 px-3 py-2 leading-tight has-checked:border-primary has-checked:bg-primary/10 has-focus-visible:outline-2 has-focus-visible:outline-primary has-disabled:cursor-not-allowed has-disabled:opacity-50"
                    >
                      <input
                        type="checkbox"
                        className="checkbox checkbox-sm checkbox-primary"
                        checked={ids.includes(o.id)}
                        disabled={full && !ids.includes(o.id)}
                        onChange={() => toggle(group, o.id)}
                      />
                      <span>
                        {o.name}
                        {Number(o.price) > 0 && (
                          <span className="block text-xs tabular-nums opacity-80">
                            +{formatMoney(o.price)}
                          </span>
                        )}
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
            );
          })}
          <label className="flex flex-col gap-1 text-sm font-medium">
            Nota
            <input
              type="text"
              autoComplete="off"
              maxLength={120}
              placeholder="Como bien dorado. Sin costo."
              className="input w-full font-normal"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
        </div>
        <footer className="flex items-center gap-3 border-t border-base-300 px-4 py-3">
          <p role="status" className="mr-auto text-sm text-error">
            {problem}
          </p>
          <button type="submit" className="btn btn-primary" disabled={!!problem}>
            {values ? "Cambiar" : "Agregar"}
          </button>
        </footer>
      </form>
      <div className="modal-backdrop">
        <button type="button" tabIndex={-1} onClick={close}>
          Cerrar
        </button>
      </div>
    </dialog>
  );
}
