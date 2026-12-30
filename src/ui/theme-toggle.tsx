"use client";
import { SunMoon } from "lucide-react";

/** Cambia entre claro y oscuro y lo recuerda en este navegador; al inicio sigue al sistema. */
export function ThemeToggle() {
  return (
    <button
      type="button"
      className="btn btn-square btn-ghost btn-sm"
      aria-label="Cambiar entre modo claro y oscuro"
      title="Cambiar entre modo claro y oscuro"
      onClick={() => {
        const root = document.documentElement;
        const dark = getComputedStyle(root).colorScheme === "dark";
        const theme = dark ? "zephyr" : "zephyr-dark";
        root.dataset.theme = theme;
        document.cookie = `theme=${theme}; path=/; max-age=31536000; samesite=lax`;
      }}
    >
      <SunMoon size={18} aria-hidden="true" />
    </button>
  );
}
