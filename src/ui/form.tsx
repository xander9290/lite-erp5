"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import { RotateCcw, Save } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  get,
  useForm,
  type DefaultValues,
  type FieldErrors,
  type FieldValues,
  type Path,
  type UseFormReturn,
} from "react-hook-form";
import type { z } from "zod";
import type { ActionResult } from "@/core/action";
import { DateField } from "./date-field";
import { LinesField, type LineColumn } from "./lines-field";
import { isNumberKind, NumberField, type NumberKind } from "./number-field";
import { SheetActions, useInSheet } from "./sheet";
import { focusNext, focusSubmit } from "./focus";
import { PhoneField } from "./phone-field";
import { SearchField } from "./search-field";
import { LeaveWarning } from "./leave-warning";
import { TagsField } from "./tags-field";

export type Option = { value: string; label: string };

export type Field<T extends FieldValues> = {
  name: Path<T>;
  label: string;
  /** Título que abre una sección a partir de este campo. */
  section?: string;
  /** Puede ser una función para mostrar algo calculado con los demás campos. */
  help?: string | ((form: UseFormReturn<T>) => ReactNode);
  /** Solo aparece mientras se cumpla con lo capturado. */
  when?: (form: UseFormReturn<T>) => boolean;
  /** Se muestra sin poder editarse; el servidor también debe ignorarlo. */
  disabled?: boolean;
} & (
  | { type?: "text" | "email" | "password" | "checkbox"; autoComplete?: string }
  | { type: "date" | "phone" }
  /** Clave corta de números. */
  | { type: "pin" }
  /** `tab` lo pone en su propia pestaña, junto a las líneas. */
  | { type: "textarea"; tab?: boolean }
  /** `places` cambia los decimales que admite el tipo. */
  | { type: NumberKind; places?: number }
  /** Pocas opciones fijas. Para elegir un registro, `search`. */
  | { type: "select"; options: Option[] }
  | { type: "tags"; options: Option[] }
  /** Registros que ya trae la página; se buscan sin consultar al servidor. */
  | {
      type: "search";
      /** Puede depender de los demás campos. */
      options: Option[] | ((form: UseFormReturn<T>) => Option[]);
      onChoose?: (value: string, form: UseFormReturn<T>) => void;
    }
  | {
      type: "search";
      search: (q: string) => Promise<Option[]>;
      /** Campo que guarda el nombre del registro elegido. */
      labelName?: Path<T>;
      onChoose?: (value: string, form: UseFormReturn<T>) => void;
    }
  | { type: "lines"; columns: LineColumn<T>[]; emptyRow: object; ordered?: boolean }
  | { type: "custom"; render: (form: UseFormReturn<T>) => ReactNode }
);

type Props<T extends FieldValues> = {
  schema: z.ZodType<unknown, T>;
  defaultValues: DefaultValues<T>;
  /** Cada sección forma un recuadro; las líneas van en pestañas al final. */
  fields: Field<T>[];
  /** `confirmed` indica que el usuario aceptó el aviso `confirm` del intento anterior. */
  onSubmit: (values: T, confirmed: boolean) => Promise<ActionResult>;
  /** A dónde ir al guardar. Sin valor, se queda en la página y avisa. */
  successHref?: string | ((id: string, values: T) => string | undefined);
  /** Al guardar, en lugar de ir a otra página. */
  onSaved?: () => void;
  submitLabel?: string;
  /** El botón cuando pide aceptar un aviso. */
  acceptLabel?: string;
  /** Permite guardar sin haber cambiado nada. */
  submitClean?: boolean;
  readOnly?: boolean;
  /** Botones extra en el encabezado. Recibe si hay cambios sin guardar. */
  actions?: (isDirty: boolean) => ReactNode;
};

type TabField<T extends FieldValues> = Extract<Field<T>, { type: "lines" | "textarea" }>;
const isTab = <T extends FieldValues>(field: Field<T>): field is TabField<T> =>
  field.type === "lines" || (field.type === "textarea" && !!field.tab);

const isInvalid = (errors: FieldErrors, name: string) => !!get(errors, name);

/** Formulario común. Dentro de una `Sheet`, sus botones van en el encabezado. */
export function Form<T extends FieldValues>({
  schema,
  defaultValues,
  fields,
  onSubmit,
  successHref,
  onSaved,
  submitLabel = "Guardar",
  acceptLabel = "Guardar de todos modos",
  submitClean,
  readOnly,
  actions,
}: Props<T>) {
  const router = useRouter();
  const id = useId();
  const inSheet = useInSheet();
  const [saved, setSaved] = useState(false);
  const [confirm, setConfirm] = useState<string>();
  // Cambia al descartar, para reiniciar también los campos con estado propio.
  const [version, setVersion] = useState(0);
  const form = useForm<T>({
    // `raw` envía lo que escribió el usuario; el servidor vuelve a validar y transformar.
    resolver: zodResolver(schema, undefined, { raw: true }),
    defaultValues,
    // Los buscadores no le dan su campo a react-hook-form; el foco se lleva abajo.
    shouldFocusError: false,
  });
  const { register, handleSubmit, setError, formState } = form;
  const { errors, isSubmitting, isDirty } = formState;
  // Tras guardar, el servidor devuelve los datos ya normalizados: folios, mayúsculas, ids de líneas.
  const fresh = JSON.stringify(defaultValues);
  const [shown, setShown] = useState(fresh);
  if (fresh !== shown && !isDirty && !isSubmitting) {
    setShown(fresh);
    setVersion(version + 1);
  }
  const loaded = useRef(shown);
  useLayoutEffect(() => {
    if (loaded.current === shown) return;
    loaded.current = shown;
    form.reset(JSON.parse(shown) as DefaultValues<T>);
  }, [shown, form]);

  const element = useRef<HTMLFormElement>(null);
  const creating = inSheet && !!successHref && !readOnly;
  useEffect(() => {
    if (!creating) return;
    const first = element.current?.querySelector<HTMLElement>("input:enabled, select:enabled");
    first?.focus();
    // En una copia, escribir reemplaza el nombre propuesto.
    if (first instanceof HTMLInputElement) first.select();
  }, [creating]);
  // Tras un intento fallido, el foco va al primer error o regresa al botón.
  const { submitCount } = formState;
  useEffect(() => {
    if (!submitCount || !element.current) return;
    const wrong = [
      ...element.current.querySelectorAll<HTMLElement>(
        ":is(input, select, textarea)[aria-invalid=true]",
      ),
    ].find((e) => e.checkVisibility());
    if (wrong) wrong.focus();
    else if (document.activeElement === document.body) focusSubmit(element.current);
  }, [submitCount]);

  const tabs = fields.filter(isTab).filter((t) => !t.when || t.when(form));
  const [chosen, setTab] = useState(tabs[0]?.name);
  const tab = tabs.some((t) => t.name === chosen) ? chosen : tabs[0]?.name;
  const groups: Field<T>[][] = [];
  for (const field of fields) {
    if (isTab(field)) continue;
    if (!groups.length || field.section || field.type === "custom") groups.push([field]);
    else groups[groups.length - 1].push(field);
  }

  const submit = handleSubmit(
    async (values) => {
      setSaved(false);
      let id = "";
      try {
        const result = await onSubmit(values, !!confirm);
        setConfirm(result.confirm);
        if (result.confirm) return;
        if (result.error) return setError("root", { message: result.error });
        id = result.id ?? "";
      } catch {
        return setError("root", {
          message: "No se pudo guardar. Inténtalo de nuevo.",
        });
      }
      const href = typeof successHref === "function" ? successHref(id, values) : successHref;
      if (href) router.push(href);
      else if (onSaved) onSaved();
      else {
        form.reset(values);
        setSaved(true);
      }
    },
    // Abre la pestaña del error, que de otro modo quedaría oculto.
    (invalid) => {
      const current = tabs.find((t) => t.name === tab);
      if (current && isInvalid(invalid, current.name)) return;
      const failed = tabs.find((t) => isInvalid(invalid, t.name));
      if (failed) setTab(failed.name);
    },
  );

  function renderField(field: Exclude<Field<T>, { type: "lines" }>) {
    if (field.when && !field.when(form)) return null;
    const { name, label, help } = field;
    const helpText = typeof help === "function" ? help(form) : help;
    const message = (get(errors, name) as { message?: string } | undefined)?.message;
    // Único aunque haya otro formulario en la página.
    const fieldId = `${id}-${name}`;
    const describe = {
      "aria-invalid": !!message,
      "aria-describedby": message || help ? `${fieldId}-info` : undefined,
    };
    const info = (message || help) && (
      <p id={`${fieldId}-info`} className={`text-xs ${message ? "text-error" : "opacity-70"}`}>
        {message ?? helpText}
      </p>
    );
    if (field.type === "custom")
      return (
        <div
          key={name}
          role="group"
          aria-label={label}
          className="flex min-w-0 flex-col gap-2"
          {...describe}
        >
          {field.render(form)}
          {info}
        </div>
      );
    const size = inSheet ? "sm" : "md";
    const inputClass = `input w-full ${size === "sm" ? "input-sm" : ""}`;
    const control =
      field.type === "checkbox" ? (
        <input
          id={fieldId}
          type="checkbox"
          role="switch"
          className="toggle toggle-primary"
          {...describe}
          {...register(name)}
        />
      ) : field.type === "tags" ? (
        <TagsField
          form={form}
          name={name}
          id={fieldId}
          options={field.options}
          readOnly={readOnly}
        />
      ) : field.type === "date" ? (
        <DateField
          form={form}
          name={name}
          id={fieldId}
          invalid={!!message}
          describedBy={describe["aria-describedby"]}
          disabled={field.disabled}
        />
      ) : field.type === "phone" ? (
        <PhoneField
          form={form}
          name={name}
          id={fieldId}
          invalid={!!message}
          describedBy={describe["aria-describedby"]}
          disabled={field.disabled}
          className={inputClass}
        />
      ) : isNumberKind(field.type) ? (
        <NumberField
          form={form}
          name={name}
          kind={field.type}
          places={(field as { places?: number }).places}
          id={fieldId}
          invalid={!!message}
          describedBy={describe["aria-describedby"]}
          disabled={field.disabled}
          className={inputClass}
        />
      ) : field.type === "search" ? (
        <SearchField
          form={form}
          name={name}
          id={fieldId}
          {...("options" in field
            ? {
                options: typeof field.options === "function" ? field.options(form) : field.options,
              }
            : { search: field.search, labelName: field.labelName })}
          onChoose={(value) => field.onChoose?.(value, form)}
          disabled={field.disabled}
          invalid={!!message}
          describedBy={describe["aria-describedby"]}
        />
      ) : field.type === "textarea" ? (
        <textarea
          id={fieldId}
          rows={3}
          disabled={field.disabled}
          className={`textarea w-full ${size === "sm" ? "textarea-sm" : ""}`}
          {...describe}
          {...register(name)}
        />
      ) : field.type === "select" ? (
        <select
          id={fieldId}
          className={`select w-full ${size === "sm" ? "select-sm" : ""}`}
          disabled={field.disabled}
          {...describe}
          {...register(name)}
        >
          <option value="">Elige una opción</option>
          {field.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      ) : (
        <input
          id={fieldId}
          type={field.type === "pin" ? "password" : (field.type ?? "text")}
          // Así el navegador no ofrece guardarla.
          {...(field.type === "pin" && { inputMode: "numeric" })}
          autoComplete={
            field.type === "pin"
              ? "one-time-code"
              : ("autoComplete" in field && field.autoComplete) || "off"
          }
          disabled={field.disabled}
          className={inputClass}
          {...describe}
          {...register(name)}
        />
      );
    // La etiqueta va al lado del control, salvo en interruptores y fuera de una hoja.
    const inline = inSheet && field.type !== "checkbox";
    return (
      <div
        key={name}
        className={
          inline
            ? "grid min-w-0 gap-x-2 gap-y-1 sm:grid-cols-[8rem_minmax(0,1fr)]"
            : "flex min-w-0 flex-col gap-1"
        }
      >
        <label
          htmlFor={fieldId}
          className={`text-sm font-medium ${inline ? "sm:flex sm:min-h-8 sm:items-center sm:self-start" : ""}`}
        >
          {label}
        </label>
        <div className="flex min-w-0 flex-col gap-1">
          {control}
          {info}
        </div>
      </div>
    );
  }

  /** Los interruptores seguidos comparten renglón. */
  function renderGroup(group: Field<T>[]) {
    const rows: Field<T>[][] = [];
    for (const field of group) {
      const last = rows[rows.length - 1];
      if (field.type === "checkbox" && last?.[0].type === "checkbox") last.push(field);
      else rows.push([field]);
    }
    return rows.map((row) =>
      row[0].type === "checkbox" ? (
        <div key={row[0].name} className="grid grid-cols-[repeat(auto-fit,minmax(8rem,1fr))] gap-3">
          {row.map((f) => f.type !== "lines" && renderField(f))}
        </div>
      ) : (
        row.map((f) => f.type !== "lines" && renderField(f))
      ),
    );
  }

  return (
    // Cualquier cambio descarta el aviso: habría que revisarlo de nuevo.
    <form
      ref={element}
      id={id}
      // En una hoja, Enter avanza al siguiente campo en lugar de guardar.
      onKeyDown={(e) => {
        const field = e.target as HTMLElement;
        if (!(inSheet || onSaved) || e.key !== "Enter" || e.defaultPrevented) return;
        if (!field.matches("input, select")) return;
        e.preventDefault();
        if (!e.repeat) focusNext(field);
      }}
      onSubmit={submit}
      onChange={() => {
        setConfirm(undefined);
        setSaved(false);
      }}
      noValidate
      autoComplete="off"
      className={inSheet ? "flex flex-1 flex-col" : ""}
    >
      <fieldset
        key={version}
        disabled={readOnly}
        className={`min-w-0 ${inSheet ? "grid flex-1 content-start items-start gap-3 bg-base-200/65 p-3 lg:grid-cols-2" : "flex flex-col gap-4"}`}
      >
        {groups.map((group) => {
          if (group.every((field) => field.when && !field.when(form))) return null;
          const title = group[0].section ?? (group[0].type === "custom" ? group[0].label : null);
          return (
            <fieldset
              key={group[0].name}
              className={`flex min-w-0 flex-col ${inSheet ? "surface gap-2 p-3" : "gap-4"} ${group[0].type === "custom" ? "col-span-full" : ""}`}
            >
              {title && (
                <legend className="rounded-field bg-primary px-2.5 py-0.5 text-xs font-semibold text-primary-content">
                  {title}
                </legend>
              )}
              {renderGroup(group)}
            </fieldset>
          );
        })}
        {tabs.length > 0 && (
          // De borde a borde de la hoja.
          <section
            className={
              inSheet
                ? "col-span-full -mx-3 -mb-3 min-w-0 border-y border-base-300 bg-base-100"
                : "surface min-w-0"
            }
          >
            <div
              role="tablist"
              className="tabs-border tabs overflow-x-auto border-b border-base-300 px-2"
              onKeyDown={(e) => {
                const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
                const next = tabs[tabs.findIndex((t) => t.name === tab) + (step ?? 0)];
                if (!step || !next) return;
                e.preventDefault();
                setTab(next.name);
                document.getElementById(`${id}-${next.name}-tab`)?.focus();
              }}
            >
              {tabs.map((t) => (
                // No es <button>: el fieldset de solo lectura lo deshabilitaría.
                <a
                  key={t.name}
                  href={`#${id}-${t.name}-panel`}
                  role="tab"
                  id={`${id}-${t.name}-tab`}
                  aria-selected={t.name === tab}
                  // Tab entra a la pestaña abierta; las flechas cambian de pestaña.
                  tabIndex={t.name === tab ? 0 : -1}
                  aria-controls={`${id}-${t.name}-panel`}
                  className={`tab font-medium ${t.name === tab ? "tab-active text-primary" : ""}`}
                  onClick={(e) => {
                    e.preventDefault();
                    setTab(t.name);
                  }}
                >
                  {t.label}
                  {isInvalid(errors, t.name) && (
                    <span className="ml-2 badge badge-xs badge-error">Revisa</span>
                  )}
                </a>
              ))}
            </div>
            {tabs.map((t) => (
              <div
                key={t.name}
                id={`${id}-${t.name}-panel`}
                role="tabpanel"
                aria-labelledby={`${id}-${t.name}-tab`}
                hidden={t.name !== tab}
              >
                {t.type === "lines" ? (
                  <LinesField
                    form={form}
                    name={t.name}
                    columns={t.columns}
                    emptyRow={t.emptyRow}
                    ordered={t.ordered}
                    help={typeof t.help === "function" ? t.help(form) : t.help}
                    readOnly={readOnly}
                  />
                ) : (
                  <div className="p-3">{renderField(t)}</div>
                )}
              </div>
            ))}
          </section>
        )}
      </fieldset>
      {isDirty && !readOnly && (inSheet || onSaved) && (
        <LeaveWarning place={inSheet ? "page" : "window"} />
      )}
      <SheetActions>
        {!readOnly && (
          <button
            form={id}
            className={`btn btn-primary ${inSheet ? "btn-sm" : "mt-5 w-full"}`}
            disabled={isSubmitting || (inSheet && !isDirty && !submitClean)}
          >
            {inSheet && <Save size={15} aria-hidden="true" />}
            {isSubmitting ? "Guardando…" : confirm ? acceptLabel : submitLabel}
          </button>
        )}
        {!readOnly && inSheet && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={isSubmitting || !isDirty}
            onClick={() => {
              form.reset();
              setConfirm(undefined);
              setVersion(version + 1);
            }}
          >
            <RotateCcw size={15} aria-hidden="true" />
            Descartar
          </button>
        )}
        {actions?.(isDirty)}
        {errors.root && (
          <p role="alert" className="mt-2 alert w-full basis-full alert-error">
            {errors.root.message}
          </p>
        )}
        {confirm && (
          <p role="alert" className="mt-2 alert w-full basis-full alert-warning">
            {confirm}
          </p>
        )}
      </SheetActions>
      {inSheet && (
        <footer className="sticky bottom-0 z-10 rounded-b-box border-t border-base-300 bg-base-200 px-4 py-2 text-xs">
          <p role="status">
            {readOnly
              ? "Solo lectura"
              : saved
                ? "Cambios guardados."
                : isDirty
                  ? "Tienes cambios sin guardar"
                  : "Sin cambios pendientes"}
          </p>
        </footer>
      )}
    </form>
  );
}
