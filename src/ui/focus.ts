/** Lleva el foco al campo que sigue; tras el último, a una línea nueva o al botón de guardar. */
export function focusNext(from: HTMLElement) {
  const form = from.closest("form");
  if (!form) return;
  const fields = [...form.querySelectorAll<HTMLInputElement>("input, select, textarea")].filter(
    (f) => f === from || (!f.matches(":disabled") && !f.readOnly && f.checkVisibility()),
  );
  const next = fields[fields.indexOf(from as HTMLInputElement) + 1];
  const row = from.closest(".lines tr");
  if (row && !row.nextElementSibling && !row.contains(next ?? null)) {
    const add = row.closest("[data-lines]")?.querySelector<HTMLElement>("[data-add-line]");
    if (add) return add.click();
  }
  if (next) next.focus();
  else focusSubmit(form);
}

/** El botón de guardar puede estar fuera del formulario, en el encabezado de la hoja. */
export function focusSubmit(form: HTMLFormElement) {
  for (const e of form.elements)
    if (e instanceof HTMLButtonElement && e.type === "submit") return e.focus();
}
