"use client";

export function PrintButton() {
  return (
    <button className="btn mb-4 btn-primary btn-sm print:hidden" onClick={() => window.print()}>
      Imprimir
    </button>
  );
}
