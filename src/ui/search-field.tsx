"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { FieldValues, Path, PathValue, UseFormReturn } from "react-hook-form";
import type { Option } from "./form";

type Props<T extends FieldValues> = {
  form: UseFormReturn<T>;
  name: Path<T>;
  search: (q: string) => Promise<Option[]>;
  /** Campo del formulario con el nombre del registro ya elegido. */
  labelName?: Path<T>;
  accessibleLabel?: string;
  onChoose?: (value: string) => void;
  invalid: boolean;
  describedBy?: string;
};

/** Relación m2o con muchos registros: escribe para buscar y elige un resultado. */
export function SearchField<T extends FieldValues>({
  form,
  name,
  search,
  labelName,
  accessibleLabel,
  onChoose,
  invalid,
  describedBy,
}: Props<T>) {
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
    const { left, bottom, width } = input.current.getBoundingClientRect();
    Object.assign(list.style, { left: `${left}px`, top: `${bottom + 4}px`, width: `${width}px` });
    list.showPopover();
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
    if (!value.trim()) return setOptions(undefined);
    timer.current = setTimeout(async () => {
      const found = await search(value).catch(() => []);
      // Descarta respuestas que llegan después de otra búsqueda o de elegir.
      if (request !== latest.current) return;
      setOptions(found);
      setActive(0);
    }, 250);
  }

  function choose(option: Option) {
    latest.current++;
    clearTimeout(timer.current);
    setText(option.label);
    setValue(option);
    setOptions(undefined);
    onChoose?.(option.value);
  }

  const optionId = (i: number) => `${name}-option-${i}`;
  return (
    <div>
      <input
        ref={input}
        id={name}
        type="text"
        role="combobox"
        autoComplete="off"
        aria-label={accessibleLabel}
        aria-expanded={!!options}
        aria-controls={`${name}-options`}
        aria-activedescendant={options?.length ? optionId(active) : undefined}
        aria-invalid={invalid}
        aria-describedby={describedBy}
        placeholder="Escribe para buscar"
        className="input input-sm w-full"
        value={text}
        onChange={(e) => type(e.target.value)}
        onBlur={() => setOptions(undefined)}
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
        }}
      />
      {options && (
        <ul
          id={`${name}-options`}
          ref={showList}
          popover="manual"
          role="listbox"
          className="surface fixed m-0 max-h-72 p-0 overflow-y-auto text-sm"
        >
          {options.map((o, i) => (
            <li
              key={o.value}
              id={optionId(i)}
              role="option"
              aria-selected={i === active}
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
