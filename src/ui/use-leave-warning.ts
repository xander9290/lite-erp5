"use client";
import { useEffect } from "react";

const MESSAGE = "Tienes cambios sin guardar. ¿Salir y perderlos?";

/** Mientras `active`, pregunta antes de abandonar la página. */
export function useLeaveWarning(active: boolean) {
  useEffect(() => {
    if (!active) return;
    // Cerrar, recargar o salir del sitio: el texto lo pone el navegador.
    const unload = (e: BeforeUnloadEvent) => e.preventDefault();
    // Enlaces dentro de la aplicación, antes de que Next los siga.
    const click = (e: MouseEvent) => {
      const link = (e.target as Element).closest?.("a");
      if (!link?.href || link.target === "_blank" || e.button || e.metaKey || e.ctrlKey || e.shiftKey)
        return;
      const to = new URL(link.href);
      if (to.origin !== location.origin) return;
      if (to.pathname + to.search === location.pathname + location.search) return;
      if (confirm(MESSAGE)) return;
      e.preventDefault();
      e.stopPropagation();
    };
    // Atrás y adelante, en los navegadores que permiten detenerlos.
    const navigate = (e: Event) => {
      const { navigationType } = e as Event & { navigationType?: string };
      if (navigationType === "traverse" && e.cancelable && !confirm(MESSAGE)) e.preventDefault();
    };
    const { navigation } = window as { navigation?: EventTarget };
    window.addEventListener("beforeunload", unload);
    document.addEventListener("click", click, true);
    navigation?.addEventListener("navigate", navigate);
    return () => {
      window.removeEventListener("beforeunload", unload);
      document.removeEventListener("click", click, true);
      navigation?.removeEventListener("navigate", navigate);
    };
  }, [active]);
}
