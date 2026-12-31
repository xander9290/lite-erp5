"use client";
import { CalendarDays, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useController, type FieldValues, type Path, type UseFormReturn } from "react-hook-form";
import { addDays, addMonths, isIsoDate, monday, showDate, today, utc } from "@/core/dates";
import { placeUnder } from "./place";

/** "3/5/27", "03-05-2027" o "03052027" como "2027-05-03"; `undefined` si no es una fecha. */
export function parseDate(text: string) {
  const match =
    /^(\d{1,2})[/\-. ](\d{1,2})[/\-. ](\d{4}|\d{2})$/.exec(text.trim()) ??
    /^(\d{2})(\d{2})(\d{4})$/.exec(text.trim());
  if (!match) return undefined;
  const [, day, month, year] = match;
  const value = `${year.padStart(4, "20")}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  return isIsoDate(value) ? value : undefined;
}

const monthName = new Intl.DateTimeFormat("es-MX", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const fullDate = new Intl.DateTimeFormat("es-MX", {
  dateStyle: "full",
  timeZone: "UTC",
});
const STEPS: Record<string, number> = {
  ArrowLeft: -1,
  ArrowRight: 1,
  ArrowUp: -7,
  ArrowDown: 7,
};

type Props<T extends FieldValues> = {
  form: UseFormReturn<T>;
  name: Path<T>;
  id?: string;
  accessibleLabel?: string;
  invalid?: boolean;
  describedBy?: string;
  disabled?: boolean;
};

/** Fecha que se escribe como 31/12/2026 o se elige en el calendario. Guarda "2026-12-31". */
export function DateField<T extends FieldValues>(props: Props<T>) {
  const {
    field: { ref, value: raw, onChange, onBlur },
  } = useController({
    control: props.form.control,
    name: props.name,
  });
  const value = String(raw ?? "");
  const [text, setText] = useState<string>();
  const [cursor, setCursor] = useState<string>();
  const root = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const moveFocus = useRef(false);
  const open = cursor !== undefined;

  useEffect(() => {
    if (!open || !root.current || !panel.current) return;
    const anchor = root.current;
    const element = panel.current;
    element.showPopover();
    placeUnder(anchor, element);
    const outside = (e: Event) => {
      if (!anchor.contains(e.target as Node)) setCursor(undefined);
    };
    const close = () => setCursor(undefined);
    document.addEventListener("pointerdown", outside);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", outside);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [open]);

  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    panel.current?.querySelector<HTMLElement>("[data-cursor=true]")?.focus();
  }, [cursor]);

  const show = (keyboard: boolean) => {
    moveFocus.current = keyboard;
    setCursor(isIsoDate(value) ? value : today());
  };
  const close = () => {
    setCursor(undefined);
    root.current?.querySelector("input")?.focus();
  };
  const pick = (day: string) => {
    onChange(day);
    setText(undefined);
    close();
  };
  const onGridKey = (e: KeyboardEvent) => {
    if (!cursor || !STEPS[e.key]) return;
    e.preventDefault();
    moveFocus.current = true;
    setCursor(addDays(cursor, STEPS[e.key]));
  };

  const month = cursor?.slice(0, 7);
  // La semana empieza en lunes.
  const first = month && monday(`${month}-01`);
  const move = (n: number, label: string, icon: React.ReactNode) => (
    <button
      type="button"
      aria-label={label}
      className="btn btn-square btn-ghost btn-xs"
      onClick={() => cursor && setCursor(addMonths(cursor, n))}
    >
      {icon}
    </button>
  );
  return (
    <div
      ref={root}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !open) return;
        e.stopPropagation();
        close();
      }}
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setCursor(undefined);
      }}
    >
      <label className="input input-sm w-full gap-1 pr-1" aria-invalid={props.invalid}>
        <input
          ref={ref}
          id={props.id}
          name={props.name}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          placeholder="dd/mm/aaaa"
          aria-label={props.accessibleLabel}
          aria-invalid={props.invalid}
          aria-describedby={props.describedBy}
          disabled={props.disabled}
          className="tabular-nums"
          value={text ?? showDate(value)}
          onChange={(e) => {
            setText(e.target.value);
            // Lo que aún no es una fecha se guarda tal cual para que la validación lo señale.
            onChange(parseDate(e.target.value) ?? e.target.value.trim());
          }}
          onBlur={() => {
            if (!value || isIsoDate(value)) setText(undefined);
            onBlur();
          }}
          onKeyDown={(e) => {
            if (e.key !== "ArrowDown") return;
            e.preventDefault();
            show(true);
          }}
        />
        <button
          type="button"
          // Con el teclado se abre con la flecha hacia abajo.
          tabIndex={-1}
          aria-label="Abrir calendario"
          aria-expanded={open}
          disabled={props.disabled}
          className="btn btn-square btn-ghost btn-xs"
          onClick={(e) => {
            e.preventDefault();
            if (open) close();
            // Con el teclado, el clic no trae posición.
            else show(e.detail === 0);
          }}
        >
          <CalendarDays size={15} aria-hidden="true" />
        </button>
      </label>
      {cursor && first && (
        <div
          ref={panel}
          popover="manual"
          role="dialog"
          aria-label="Calendario"
          className="surface fixed m-0 w-68 p-2 text-sm"
        >
          <div className="mb-1 flex items-center gap-0.5">
            {move(-12, "Año anterior", <ChevronsLeft size={15} aria-hidden="true" />)}
            {move(-1, "Mes anterior", <ChevronLeft size={15} aria-hidden="true" />)}
            <span
              aria-live="polite"
              className="flex-1 text-center font-semibold first-letter:uppercase"
            >
              {monthName.format(utc(cursor))}
            </span>
            {move(1, "Mes siguiente", <ChevronRight size={15} aria-hidden="true" />)}
            {move(12, "Año siguiente", <ChevronsRight size={15} aria-hidden="true" />)}
          </div>
          <div className="grid grid-cols-7 text-center text-xs opacity-60" aria-hidden="true">
            {["Lu", "Ma", "Mi", "Ju", "Vi", "Sá", "Do"].map((d) => (
              <span key={d} className="py-1">
                {d}
              </span>
            ))}
          </div>
          <div
            role="group"
            aria-label="Días"
            className="grid grid-cols-7 gap-0.5"
            onKeyDown={onGridKey}
          >
            {Array.from({ length: 42 }, (_, i) => addDays(first, i)).map((day) => (
              <button
                key={day}
                type="button"
                data-cursor={day === cursor}
                tabIndex={day === cursor ? 0 : -1}
                aria-label={fullDate.format(utc(day))}
                aria-pressed={day === value}
                className={`btn h-8 min-h-0 px-0 font-normal tabular-nums ${
                  day === value
                    ? "btn-primary"
                    : `btn-ghost ${day === today() ? "border-primary text-primary" : ""}`
                } ${day.startsWith(month!) ? "" : "opacity-40"}`}
                onClick={() => pick(day)}
              >
                {Number(day.slice(8))}
              </button>
            ))}
          </div>
          <div className="mt-1 flex justify-between border-t border-base-300 pt-1">
            <button
              type="button"
              className="btn btn-ghost btn-xs text-primary"
              onClick={() => pick(today())}
            >
              Hoy
            </button>
            {value && (
              <button type="button" className="btn btn-ghost btn-xs" onClick={() => pick("")}>
                Limpiar
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
