"use client";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { leave } from "@/ui/leave-warning";
import { switchCompany } from "../actions";

type Props = { companies: { id: string; name: string }[]; current: string };

export function CompanySwitcher({ companies, current }: Props) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <select
      aria-label="Empresa activa"
      className="select select-sm w-auto max-w-48"
      value={current}
      disabled={pending}
      onChange={(e) => {
        const id = e.target.value;
        leave(() =>
          start(async () => {
            await switchCompany(id);
            router.push("/");
          }),
        );
      }}
    >
      {companies.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
        </option>
      ))}
    </select>
  );
}
