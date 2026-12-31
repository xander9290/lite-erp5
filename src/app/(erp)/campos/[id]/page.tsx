import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { can } from "@/core/permissions";
import { CustomFieldForm, getCustomField, HistoryButton } from "@/modules/admin";
import { Sheet } from "@/ui/sheet";

export default async function CustomFieldPage({ params }: PageProps<"/campos/[id]">) {
  const ctx = await pageContext("customField.write");
  const { id } = await params;
  const field = await getCustomField(ctx, id);
  if (!field) notFound();
  return (
    <Sheet
      create="/campos/nuevo"
      trail={[{ href: "/campos", label: "Campos personalizados" }]}
      tools={can(ctx.permissions, "audit.read") && <HistoryButton entity="customField" id={id} />}
      title={field.label}
    >
      <CustomFieldForm id={id} field={field} />
    </Sheet>
  );
}
