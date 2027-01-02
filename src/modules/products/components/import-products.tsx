"use client";
import { Download, FileUp } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Rows } from "@/ui/document-view";
import { SheetActions } from "@/ui/sheet";
import { importProducts } from "../actions";
import type { ImportColumn, ImportResult, ImportRow } from "../import";
import { IMPORT_LIMIT } from "../schemas";

const LIMIT = IMPORT_LIMIT.toLocaleString("es-MX");
const STATUSES = {
  new: { label: "Nuevo", badge: "badge-success" },
  update: { label: "Se actualiza", badge: "badge-primary" },
  same: { label: "Sin cambios", badge: "badge-ghost" },
};

const products = (n: number) => `${n} ${n === 1 ? "producto" : "productos"}`;
const width = (texts: string[]) => ({ width: Math.max(...texts.map((t) => t.length)) + 4 });

/** Los encabezados y, en otra hoja, lo que se puede escribir en cada columna. */
async function downloadTemplate(columns: ImportColumn[]) {
  const { default: writeExcelFile } = await import("write-excel-file/browser");
  const bold = (value: string) => ({ type: String, value, fontWeight: "bold" as const });
  const headers = columns.map((c) => bold(c.label));
  const blank = columns.map((c) => (c.text ? { type: String, format: "@" } : null));
  const choices = columns.filter((c) => c.options.length);
  const longest = Math.max(...choices.map((c) => c.options.length));
  await writeExcelFile([
    {
      sheet: "Productos",
      data: [headers, ...Array.from({ length: IMPORT_LIMIT }, () => blank)],
      columns: columns.map((c) => width([c.label, "Código de barras"])),
      stickyRowsCount: 1,
    },
    {
      sheet: "Opciones",
      data: [
        choices.map((c) => bold(c.label)),
        ...Array.from({ length: longest }, (_, i) => choices.map((c) => c.options[i] ?? null)),
      ],
      columns: choices.map((c) => width([c.label, ...c.options])),
      stickyRowsCount: 1,
    },
  ]).toFile("Plantilla de productos.xlsx");
}

/** La primera hoja, como texto y sin las filas vacías del final. */
async function readRows(file: File) {
  const { readSheet } = await import("read-excel-file/browser");
  const rows = (await readSheet(file)).map((row) =>
    row.map((cell) => {
      if (cell === null) return "";
      if (cell instanceof Date) return cell.toISOString().slice(0, 10);
      if (typeof cell === "boolean") return cell ? "Sí" : "No";
      // Como Excel, 15 cifras: 0.1 + 0.2 es 0.3.
      return typeof cell === "number" ? String(Number(cell.toPrecision(15))) : cell;
    }),
  );
  return rows.slice(0, rows.findLastIndex((row) => row.some((text) => text.trim())) + 1);
}

export function ImportProducts({ template }: { template: ImportColumn[] }) {
  const [file, setFile] = useState<{ name: string; rows: string[][] }>();
  const [result, setResult] = useState<ImportResult>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run(task: () => Promise<void>, failed: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await task();
    } catch (cause) {
      console.error(cause);
      setError(failed);
    } finally {
      setBusy(false);
    }
  }

  async function send(rows: string[][], save: boolean) {
    const answer = await importProducts({ rows, save });
    if ("error" in answer) setError(answer.error);
    else setResult(answer);
  }

  const choose = (chosen: File | undefined) =>
    chosen &&
    run(async () => {
      setResult(undefined);
      setFile(undefined);
      const rows = await readRows(chosen);
      if (rows.length > IMPORT_LIMIT + 1) {
        setError(`Se importan hasta ${LIMIT} productos por archivo: divídelo en varios.`);
        return;
      }
      setFile({ name: chosen.name, rows });
      await send(rows, false);
    }, "No se pudo leer el archivo. Debe ser de Excel, .xlsx.");

  const count = (status: ImportRow["status"]) =>
    result?.rows.filter((r) => r.status === status && !r.error).length ?? 0;
  const errors = result?.rows.filter((r) => r.error).length ?? 0;
  const pending = count("new") + count("update");
  const order = (r: ImportRow) => (r.error ? 0 : r.warning ? 1 : r.status === "same" ? 3 : 2);
  return (
    <>
      <SheetActions>
        {file && result && !result.saved && !errors && pending > 0 && (
          <button
            type="button"
            autoFocus
            className="btn btn-primary btn-sm"
            aria-busy={busy}
            onClick={() =>
              run(
                () => send(file.rows, true),
                "No se pudo guardar; no entró ningún producto. Intenta de nuevo.",
              )
            }
          >
            {busy ? "Guardando…" : `Guardar ${products(pending)}`}
          </button>
        )}
        {result?.saved && (
          <Link
            href="/productos"
            ref={(link) => link?.focus()}
            className="btn btn-primary btn-sm"
          >
            Ver productos
          </Link>
        )}
      </SheetActions>
      <div className="flex flex-col gap-3 border-b border-base-300 px-4 py-3 text-sm">
        <p>
          Llena la plantilla, o una lista de productos exportada, y elige el archivo: lo revisas
          antes de guardar. Si el SKU ya existe, el producto se actualiza; una celda vacía no cambia
          nada. El precio va sin impuestos. Hasta {LIMIT} por archivo.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <label className="btn btn-secondary btn-sm focus-within:outline-2">
            <FileUp size={15} aria-hidden="true" />
            {file ? "Elegir otro archivo" : "Elegir archivo"}
            <input
              type="file"
              accept=".xlsx"
              autoFocus
              className="sr-only"
              onChange={(e) => {
                void choose(e.target.files?.[0]);
                // Para poder elegir el mismo, ya corregido.
                e.target.value = "";
              }}
            />
          </label>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() =>
              run(() => downloadTemplate(template), "No se pudo crear la plantilla.")
            }
          >
            <Download size={15} aria-hidden="true" />
            Descargar plantilla
          </button>
          {busy && (
            <span role="status" aria-label="Trabajando" className="loading loading-sm loading-spinner" />
          )}
          {file && <span className="opacity-70">{file.name}</span>}
        </div>
        {error && (
          <p role="alert" className="text-error">
            {error}
          </p>
        )}
        {result && (
          <p role="status" className="font-medium">
            {result.saved ? "Guardado: " : ""}
            {count("new")} {count("new") === 1 ? "nuevo" : "nuevos"}, {count("update")} con cambios y{" "}
            {count("same")} sin cambios.
            {errors > 0 && (
              <span className="text-error">
                {" "}
                {errors} con error: corrige el archivo y elígelo de nuevo. No se ha guardado nada.
              </span>
            )}
          </p>
        )}
        {!!result?.unused.length && (
          <p className="text-warning">Columnas que no se usan: {result.unused.join(", ")}.</p>
        )}
      </div>
      {!!result?.rows.length && (
        <Rows
          rows={result.rows.toSorted((a, b) => order(a) - order(b))}
          dimmed={(r) => r.status === "same"}
          columns={[
            { label: "Fila", render: (r) => r.line, numeric: true },
            { label: "Producto", render: (r) => r.name },
            {
              label: "Resultado",
              render: (r) => (
                <span
                  className={`badge badge-soft badge-sm ${r.error ? "badge-error" : STATUSES[r.status].badge}`}
                >
                  {r.error ? "Error" : STATUSES[r.status].label}
                </span>
              ),
            },
            {
              label: "Detalle",
              render: (r) =>
                r.error ? (
                  <span className="text-error">{r.error}</span>
                ) : (
                  <>
                    {r.changes.join(", ")}
                    {r.warning && (
                      <span className="text-warning">
                        {r.changes.length > 0 && " · "}
                        {r.warning}
                      </span>
                    )}
                  </>
                ),
            },
          ]}
        />
      )}
    </>
  );
}
