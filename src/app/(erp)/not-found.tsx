import { SearchX } from "lucide-react";
import Link from "next/link";
import { Notice } from "@/ui/notice";

export default function NotFound() {
  return (
    <Notice
      icon={<SearchX size={24} />}
      title="No se encontró"
      action={
        <Link href="/" className="btn btn-primary btn-sm">
          Ir al inicio
        </Link>
      }
    >
      La página o el registro no existe, es de otra empresa o no tienes permiso para verlo.
    </Notice>
  );
}
