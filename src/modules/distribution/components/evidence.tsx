import { Camera, MapPin, PenLine } from "lucide-react";
import type { EvidenceOf } from "../queries";

/** Enlaces a lo que el chofer capturó al entregar. */
export function Evidence({ id, photo, signature, location }: EvidenceOf) {
  const items = [
    photo && { label: "Foto", icon: Camera, href: `/descargar/entregas/${id}/foto` },
    signature && { label: "Firma", icon: PenLine, href: `/descargar/entregas/${id}/firma` },
    location && {
      label: "Ubicación",
      icon: MapPin,
      href: `https://www.google.com/maps/search/?api=1&query=${location.lat},${location.lng}`,
    },
  ].filter((i) => !!i);
  return (
    <span className="flex flex-wrap gap-x-3 gap-y-1">
      {items.map(({ label, icon: Icon, href }) => (
        <a
          key={label}
          href={href}
          target="_blank"
          rel="noreferrer"
          className="flex items-center gap-1 link text-sm font-normal link-hover"
        >
          <Icon size={14} aria-hidden="true" />
          {label}
        </a>
      ))}
    </span>
  );
}
