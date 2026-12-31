"use client";
import { Printer } from "lucide-react";
import { useEffect, useRef, useState } from "react";

/** Genera el documento al momento y abre el diálogo de imprimir, sin salir de la página. */
export function PrintLink({ href, name }: { href: string; name: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    const element = frame.current;
    return () => element?.remove();
  }, []);

  function print() {
    frame.current?.remove();
    const element = document.createElement("iframe");
    element.title = name;
    // Fuera de la vista, pero con tamaño: oculto del todo no se imprimiría.
    element.style.cssText = "position:fixed;left:-200vw;width:100vw;height:100vh;border:0";
    element.src = href;
    element.onload = () => {
      setLoading(false);
      const page = element.contentWindow;
      if (!page) return;
      // El navegador propone el título como nombre del PDF.
      const { title } = document;
      document.title = name;
      page.addEventListener("afterprint", () => (document.title = title), { once: true });
      page.focus();
      page.print();
    };
    frame.current = element;
    setLoading(true);
    document.body.append(element);
  }

  return (
    <button type="button" className="btn btn-ghost btn-sm" disabled={loading} onClick={print}>
      <Printer size={15} aria-hidden="true" />
      Imprimir
    </button>
  );
}
