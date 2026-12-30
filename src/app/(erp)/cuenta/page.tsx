import { pageContext } from "@/core/context";
import { PasswordForm } from "@/modules/admin";
import { Sheet } from "@/ui/sheet";

export default async function AccountPage() {
  await pageContext();
  return (
    <Sheet title="Cambiar contraseña">
      <PasswordForm />
    </Sheet>
  );
}
