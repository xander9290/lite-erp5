"use client";
import { ChevronDown } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  useWatch,
  type FieldValues,
  type Path,
  type PathValue,
  type UseFormReturn,
} from "react-hook-form";
import type { Option } from "./form";
import { placeUnder } from "./place";

type Props<T extends FieldValues> = {
  form: UseFormReturn<T>;
  name: Path<T>;
  /** Consulta los registros que coinciden… */
  search?: (q: string) => Promise<Option[]>;
  /** …o los busca aquí mismo, si la página ya los trae todos. */
  options?: Option[];
  /** Campo del formulario con el nombre del registro ya elegido. */
  labelName?: Path<T>;
  id?: string;
  accessibleLabel?: string;
  onChoose?: (value: string) => void;
  invalid: boolean;
  disabled?: boolean;
  describedBy?: string;
};

/** Cuántas opciones se ofrecen antes de escribir. */
const SUGGESTIONS = 8;

/** Sin acentos ni mayúsculas, para que "garcia" encuentre a "García". */
const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Relación m2o con muchos registros: escribe para buscar y elige un resultado. */
export function SearchField<T extends FieldValues>({
  form,
  name,
  search,
  options: local,
  labelName,
  id = name,
  accessibleLabel,
  onChoose,
  invalid,
  disabled,
  describedBy,
}: Props<T>) {
  const value: string = useWatch({ control: form.control, name });
  const [text, setText] = useState<string>(() => (labelName ? form.getValues(labelName) : ""));
  const [options, setOptions] = useState<Option[]>();
  const [active, setActive] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latest = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);

  const input = useRef<HTMLInputElement>(null);
  // La lista va en la capa superior para que una tabla con desplazamiento no la recorte.
  const showList = useCallback((list: HTMLUListElement | null) => {
    if (!list || !input.current) return;
    list.style.minWidth = `${input.current.offsetWidth}px`;
    list.showPopover();
    placeUnder(input.current, list);
    list.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" });
    const close = (e: Event) => e.target !== list && setOptions(undefined);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, []);

  const setValue = ({ value, label }: Option) => {
    form.setValue(name, value as PathValue<T, Path<T>>, {
      shouldDirty: true,
      shouldValidate: form.formState.isSubmitted,
    });
    if (labelName) form.setValue(labelName, label as PathValue<T, Path<T>>);
  };

  function type(value: string) {
    setText(value);
    setValue({ value: "", label: "" });
    clearTimeout(timer.current);
    const request = ++latest.current;
    if (local) void load(value);
    else timer.current = setTimeout(() => load(value, request), 250);
  }

  async function load(value: string, request = ++latest.current) {
    if (local) {
      const words = plain(value).split(/\s+/);
      const found = local.filter((o) => words.every((w) => plain(o.label).includes(w)));
      setOptions(found);
      setActive(Math.max(0, value ? 0 : found.findIndex((o) => o.value === form.getValues(name))));
      return;
    }
    const found = (await search?.(value).catch(() => [])) ?? [];
    // Descarta respuestas que llegan después de otra búsqueda, de elegir o de salir.
    if (request !== latest.current) return;
    setOptions(value.trim() ? found : found.slice(0, SUGGESTIONS));
    setActive(0);
  }

  function leave() {
    latest.current++;
    clearTimeout(timer.current);
    setOptions(undefined);
    // Lo que se escribió sin elegir nada no se guarda, así que tampoco se queda a la vista.
    if (!form.getValues(name)) setText("");
  }

  function choose(option: Option) {
    latest.current++;
    clearTimeout(timer.current);
    setText(local ? "" : option.label);
    setValue(option);
    setOptions(undefined);
    onChoose?.(option.value);
  }

  const optionId = (i: number) => `${id}-option-${i}`;
  return (
    <div className="relative">
      <input
        ref={input}
        id={id}
        name={name}
        type="text"
        role="combobox"
        autoComplete="off"
        aria-label={accessibleLabel}
        aria-expanded={!!options}
        aria-controls={`${id}-options`}
        aria-activedescendant={options?.length ? optionId(active) : undefined}
        aria-invalid={invalid}
        aria-describedby={describedBy}
        placeholder="Escribe para buscar"
        className="input input-sm w-full pr-7"
        disabled={disabled}
        value={(local && value && local.find((o) => o.value === value)?.label) || text}
        onChange={(e) => type(e.target.value)}
        onFocus={(e) => {
          e.target.select();
          void load("");
        }}
        onClick={() => !options && void load("")}
        onBlur={leave}
        onKeyDown={(e) => {
          if (!options) return;
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            const step = e.key === "ArrowDown" ? 1 : -1;
            setActive(Math.min(Math.max(active + step, 0), Math.max(options.length - 1, 0)));
          } else if (e.key === "Enter") {
            e.preventDefault();
            if (options[active]) choose(options[active]);
          } else if (e.key === "Escape") setOptions(undefined);
          // Con algo escrito, Tab toma la primera coincidencia.
          else if (e.key === "Tab" && !value && text.trim() && options[active])
            choose(options[active]);
        }}
      />
      <ChevronDown
        size={14}
        aria-hidden="true"
        className="pointer-events-none absolute top-2 right-2 z-1 opacity-50"
      />
      {options && (
        <ul
          id={`${id}-options`}
          ref={showList}
          popover="manual"
          role="listbox"
          className="surface fixed m-0 max-h-72 max-w-[calc(100vw-1rem)] overflow-y-auto p-0 text-sm"
        >
          {options.map((o, i) => (
            <li
              key={o.value}
              id={optionId(i)}
              role="option"
              aria-selected={i === active}
              ref={i === active ? (li) => li?.scrollIntoView({ block: "nearest" }) : undefined}
              className={`cursor-pointer px-3 py-2 ${i === active ? "bg-primary/10 text-primary" : ""}`}
              // mousedown ocurre antes del blur que cierra la lista.
              onMouseDown={(e) => {
                e.preventDefault();
                choose(o);
              }}
              onMouseEnter={() => setActive(i)}
            >
              {o.label}
            </li>
          ))}
          {!options.length && <li className="px-3 py-2">No hay resultados.</li>}
        </ul>
      )}
    </div>
  );
}
