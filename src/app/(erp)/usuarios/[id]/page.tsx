import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { can } from "@/core/permissions";
import { branchOptions, getMember, MemberForm, roleOptions, HistoryButton } from "@/modules/admin";
import { Sheet } from "@/ui/sheet";

export default async function UserPage({ params }: PageProps<"/usuarios/[id]">) {
  const ctx = await pageContext("user.write");
  const member = await getMember(ctx, (await params).id);
  if (!member) notFound();
  return (
    <Sheet
      create={can(ctx.permissions, "user.write") && "/usuarios/nuevo"}
      trail={[{ href: "/usuarios", label: "Usuarios" }]}
      tools={
        can(ctx.permissions, "audit.read") && <HistoryButton entity="user" id={member.userId} />
      }
      title={member.user.name}
    >
      <p className="border-b border-base-300 px-4 py-2 text-sm">{member.user.email}</p>
      {member.userId === ctx.userId ? (
        <p className="p-4 text-sm">No puedes cambiar tu propio acceso.</p>
      ) : (
        <MemberForm
          id={member.id}
          member={{
            roleId: member.roleId,
            active: member.active,
            allBranches: member.allBranches,
            branchIds: member.branches.map((b) => b.id),
          }}
          branches={await branchOptions(
            ctx,
            member.branches.map((b) => b.id),
          )}
          roles={await roleOptions(ctx)}
        />
      )}
    </Sheet>
  );
}
