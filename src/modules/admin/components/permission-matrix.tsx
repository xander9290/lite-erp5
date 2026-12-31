"use client";
import type { UseFormReturn } from "react-hook-form";
import { ACTIONS, MODULES, SPECIAL, withImplied, type Permission } from "@/core/permissions";

type Values = { name: string; permissions: Permission[] };

const actions = Object.entries(ACTIONS);

export function PermissionMatrix({ form }: { form: UseFormReturn<Values> }) {
  const checkbox = (value: string, label: string) => (
    <input
      type="checkbox"
      className="checkbox checkbox-sm checkbox-primary"
      value={value}
      aria-label={label}
      {...form.register("permissions", {
        // Marcar "Editar" marca también "Ver".
        onChange: () =>
          form.setValue("permissions", withImplied(form.getValues("permissions")), {
            shouldDirty: true,
          }),
      })}
    />
  );
  return (
    <>
      <div className="overflow-x-auto rounded-box border border-base-300">
        <table className="table table-sm">
          <thead>
            <tr>
              <th>Módulo</th>
              {actions.map(([key, label]) => (
                <th key={key}>{label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {MODULES.map((m) => (
              <tr key={m.key}>
                <td>{m.label}</td>
                {actions.map(([action, label]) => (
                  <td key={action}>
                    {(m.actions as readonly string[]).includes(action)
                      ? checkbox(`${m.key}.${action}`, `${label} ${m.label.toLowerCase()}`)
                      : "–"}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h2 className="mt-2 text-sm font-semibold">Permisos especiales</h2>
      {Object.entries(SPECIAL).map(([key, { label }]) => (
        <label key={key} className="flex items-center gap-2 text-sm">
          {checkbox(key, label)}
          {label}
        </label>
      ))}
    </>
  );
}
