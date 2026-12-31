"use client";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import type { ActionResult } from "@/core/action";
import { leave } from "@/ui/leave-warning";
import { switchBranch, switchCompany } from "../actions";

type Item = { id: string; name: string };
type Props = { items: Item[]; current: string };

function Switcher({
  label,
  items,
  current,
  run,
}: Props & { label: string; run: (id: string) => Promise<ActionResult> }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <select
      aria-label={label}
      className="select select-sm w-auto max-w-48"
      value={current}
      disabled={pending}
      onChange={(e) => {
        const id = e.target.value;
        leave(() =>
          start(async () => {
            await run(id);
            router.push("/");
          }),
        );
      }}
    >
      {items.map((i) => (
        <option key={i.id} value={i.id}>
          {i.name}
        </option>
      ))}
    </select>
  );
}

export const CompanySwitcher = (props: Props) => (
  <Switcher {...props} label="Empresa activa" run={switchCompany} />
);

export const BranchSwitcher = (props: Props) => (
  <Switcher {...props} label="Sucursal activa" run={switchBranch} />
);
