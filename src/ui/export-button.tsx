"use client";
import { FileSpreadsheet } from "lucide-react";
import { useState } from "react";
import { today } from "@/core/dates";
import { excelCell } from "@/core/excel";
import { EXPORT_LIMIT, listHref, type ListParams } from "@/core/list";

type Props = { path: string; params: ListParams; total: number };

/** Abre la lista completa en un marco oculto: React termina de acomodar sus filas al cargar. */
async function loadTable(href: string) {
  const frame = document.createElement("iframe");
  frame.hidden = true;
  frame.src = href;
  try {
    await new Promise((resolve) => {
      frame.onload = resolve;
      document.body.append(frame);
    });
    const table = frame.contentDocument?.querySelector<HTMLTableElement>("table[data-export]");
    if (!table?.tHead) throw new Error("La respuesta no trae la lista");
    const headers = [...table.tHead.rows[0].cells].map((cell) => ({
      label: cell.textContent,
      numeric: cell.dataset.numeric === "true",
    }));
    const rows = [...table.tBodies[0].rows].map((row) =>
      [...row.cells].map((cell, i) => excelCell(cell.textContent, headers[i].numeric)),
    );
    // Antes un error que un archivo al que le falten registros.
    if (rows.length < Number(table.dataset.export)) throw new Error("La lista llegó incompleta");
    return { headers, rows };
  } finally {
    frame.remove();
  }
}

/** Descarga en Excel todo lo filtrado: pide la misma lista completa y lee su tabla. */
export function ExportButton({ path, params, total }: Props) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function download() {
    if (loading) return;
    setError("");
    if (total > EXPORT_LIMIT) {
      setError(
        `Se exportan hasta ${EXPORT_LIMIT.toLocaleString("es-MX")} registros: usa la búsqueda o los filtros`,
      );
      return;
    }
    setLoading(true);
    try {
      const { headers, rows } = await loadTable(listHref(path, { ...params, page: 1, all: true }));
      // Una fecha se escribe en 16 caracteres, aunque su valor sea más largo.
      const length = (cell: (typeof rows)[number][number]) =>
        cell?.value instanceof Date ? 16 : String(cell?.value ?? "").length;
      const columns = headers.map((header, i) => ({
        width: Math.min(
          60,
          rows.reduce((max, row) => Math.max(max, length(row[i])), header.label.length) + 4,
        ),
      }));
      // Se carga solo al exportar.
      const { default: writeExcelFile } = await import("write-excel-file/browser");
      const name = document.title.replace(/ · Lite ERP$/, "").replace(/[\\/:*?"<>|]/g, "-");
      await writeExcelFile(
        [
          headers.map((header) => ({
            type: String,
            value: header.label,
            fontWeight: "bold" as const,
          })),
          ...rows,
        ],
        { sheet: "Lista", columns, stickyRowsCount: 1 },
      ).toFile(`${name} ${today()}.xlsx`);
    } catch (cause) {
      console.error(cause);
      setError("No se pudo exportar; intenta de nuevo");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="ml-auto flex items-center gap-2">
      <span role="alert" className="text-xs text-error">
        {error}
      </span>
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        title="Descargar en Excel todo lo filtrado"
        disabled={!total}
        aria-busy={loading}
        onClick={download}
      >
        {loading ? (
          <span aria-hidden="true" className="loading loading-xs loading-spinner" />
        ) : (
          <FileSpreadsheet size={15} aria-hidden="true" />
        )}
        Excel
      </button>
    </div>
  );
}
