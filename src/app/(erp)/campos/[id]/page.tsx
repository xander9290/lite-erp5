import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { CustomFieldForm, getCustomField } from "@/modules/admin";
import { Sheet } from "@/ui/sheet";

export default async function CustomFieldPage({ params }: PageProps<"/campos/[id]">) {
  const ctx = await pageContext("customField.write");
  const { id } = await params;
  const field = await getCustomField(ctx, id);
  if (!field) notFound();
  return (
    <Sheet trail={[{ href: "/campos", label: "Campos personalizados" }]} title={field.label}>
      <CustomFieldForm id={id} field={field} />
    </Sheet>
  );
}
