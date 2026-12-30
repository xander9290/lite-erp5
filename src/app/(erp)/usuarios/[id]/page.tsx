import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { getMember, MemberForm, roleOptions } from "@/modules/admin";
import { Sheet } from "@/ui/sheet";

export default async function UserPage({ params }: PageProps<"/usuarios/[id]">) {
  const ctx = await pageContext("user.write");
  const member = await getMember(ctx, (await params).id);
  if (!member) notFound();
  return (
    <Sheet trail={[{ href: "/usuarios", label: "Usuarios" }]} title={member.user.name}>
      <p className="border-b border-base-300 px-4 py-2 text-sm">{member.user.email}</p>
      {member.userId === ctx.userId ? (
        <p className="p-4 text-sm">No puedes cambiar tu propio acceso.</p>
      ) : (
        <MemberForm
          id={member.id}
          member={{ roleId: member.roleId, active: member.active }}
          roles={await roleOptions(ctx)}
        />
      )}
    </Sheet>
  );
}
