"use client";
import { LogOut } from "lucide-react";
import { authClient } from "@/core/auth-client";
import { leave } from "./leave-warning";

export function SignOut() {
  return (
    <button
      className="btn btn-ghost btn-sm"
      onClick={() =>
        leave(async () => {
          await authClient.signOut();
          // Recarga completa para vaciar los datos en memoria del usuario anterior.
          // eslint-disable-next-line @next/next/no-location-assign-relative-destination
          window.location.assign("/login");
        })
      }
    >
      <LogOut size={16} aria-hidden="true" />
      Salir
    </button>
  );
}
