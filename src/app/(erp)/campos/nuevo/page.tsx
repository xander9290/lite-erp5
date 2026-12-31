import { pageContext } from "@/core/context";
import { CustomFieldForm } from "@/modules/admin";
import { Sheet } from "@/ui/sheet";

export default async function NewCustomFieldPage() {
  await pageContext("customField.write");
  return (
    <Sheet
      trail={[{ href: "/campos", label: "Campos personalizados" }]}
      title="Nuevo campo personalizado"
    >
      <CustomFieldForm />
    </Sheet>
  );
}
