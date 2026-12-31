"use client";
import { Camera, Eraser, MapPin, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { useWatch, type UseFormReturn } from "react-hook-form";
import type { VisitValues } from "../schemas";

type FormOf = UseFormReturn<VisitValues>;

/** Lado mayor de la foto, en pixeles: se lee bien una etiqueta y pesa poco. */
const PHOTO_SIDE = 1280;
const PHOTO_MAX = 700_000;

/** La foto de la cámara, reducida y sin los datos ocultos que trae el archivo. */
async function shrink(file: File) {
  const image = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, PHOTO_SIDE / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  for (const quality of [0.75, 0.5, 0.3]) {
    const url = canvas.toDataURL("image/jpeg", quality);
    if (url.length <= PHOTO_MAX) return url;
  }
  throw new Error("La foto no se pudo reducir");
}

/** Foto, firma y ubicación; todas opcionales, para no detener una entrega. */
export function EvidenceFields({ form, images }: { form: FormOf; images: boolean }) {
  // `useWatch` y no `form.watch`: React Compiler no volvería a pintar estos componentes.
  const result = useWatch({ control: form.control, name: "result" });
  return (
    <>
      {images && (
        <>
          <PhotoField form={form} />
          {/* Se oculta en lugar de quitarse, para no perder lo que ya se firmó. */}
          <div hidden={result !== "DELIVERED"}>
            <SignatureField form={form} />
          </div>
        </>
      )}
      <LocationField form={form} />
    </>
  );
}

function PhotoField({ form }: { form: FormOf }) {
  const photo = useWatch({ control: form.control, name: "photo" });
  const [state, setState] = useState<"busy" | "failed">();
  async function take(file: File | undefined) {
    if (!file) return;
    setState("busy");
    try {
      form.setValue("photo", await shrink(file), { shouldDirty: true });
      setState(undefined);
    } catch {
      setState("failed");
    }
  }
  return (
    <div className="flex flex-col gap-2">
      {photo && (
        // eslint-disable-next-line @next/next/no-img-element -- aún no está en el servidor
        <img src={photo} alt="Foto de la entrega" className="max-h-64 rounded-box object-contain" />
      )}
      <div className="flex gap-2">
        <label className="btn flex-1 btn-secondary focus-within:outline-2">
          <Camera size={18} aria-hidden="true" />
          {state === "busy" ? "Preparando…" : photo ? "Tomar otra" : "Tomar foto"}
          <input
            type="file"
            accept="image/*"
            capture="environment"
            className="sr-only"
            disabled={state === "busy"}
            onChange={(e) => {
              void take(e.target.files?.[0]);
              // Para poder elegir la misma otra vez.
              e.target.value = "";
            }}
          />
        </label>
        {photo && (
          <button
            type="button"
            className="btn btn-square btn-ghost"
            aria-label="Quitar foto"
            onClick={() => form.setValue("photo", "", { shouldDirty: true })}
          >
            <Trash2 size={18} aria-hidden="true" />
          </button>
        )}
      </div>
      {state === "failed" && (
        <p role="alert" className="text-sm text-error">
          No se pudo leer la foto. Toma otra.
        </p>
      )}
    </div>
  );
}

function SignatureField({ form }: { form: FormOf }) {
  const signature = useWatch({ control: form.control, name: "signature" });
  const canvas = useRef<HTMLCanvasElement>(null);
  /** Hay un trazo en curso y si ya pintó algo. */
  const stroke = useRef<"started" | "drawn">(undefined);

  function draw(e: PointerEvent<HTMLCanvasElement>, start = false) {
    const { currentTarget: pad } = e;
    const pen = pad.getContext("2d")!;
    const box = pad.getBoundingClientRect();
    const x = ((e.clientX - box.left) * pad.width) / box.width;
    const y = ((e.clientY - box.top) * pad.height) / box.height;
    if (start) {
      pad.setPointerCapture(e.pointerId);
      stroke.current = "started";
      pen.strokeStyle = getComputedStyle(pad).color;
      pen.lineWidth = 3;
      pen.lineCap = "round";
      pen.lineJoin = "round";
      pen.beginPath();
      pen.moveTo(x, y);
    } else if (stroke.current) {
      stroke.current = "drawn";
      pen.lineTo(x, y);
      pen.stroke();
    }
  }
  function finish() {
    if (stroke.current === "drawn") {
      const pad = canvas.current!;
      const pen = pad.getContext("2d")!;
      // Fondo detrás del trazo: transparente no se vería en un visor oscuro.
      pen.globalCompositeOperation = "destination-over";
      pen.fillStyle = getComputedStyle(pad).backgroundColor;
      pen.fillRect(0, 0, pad.width, pad.height);
      pen.globalCompositeOperation = "source-over";
      form.setValue("signature", pad.toDataURL("image/png"), { shouldDirty: true });
    }
    stroke.current = undefined;
  }
  function clear() {
    const pad = canvas.current!;
    pad.getContext("2d")!.clearRect(0, 0, pad.width, pad.height);
    form.setValue("signature", "", { shouldDirty: true });
  }

  return (
    <div className="flex flex-col gap-1">
      <div className="flex min-h-8 items-center justify-between">
        <span className="text-sm font-medium">Firma de quien recibe</span>
        {signature && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={clear}>
            <Eraser size={15} aria-hidden="true" />
            Borrar
          </button>
        )}
      </div>
      <canvas
        ref={canvas}
        // Siempre clara, como una hoja de papel.
        data-theme="zephyr"
        width={640}
        height={256}
        role="img"
        aria-label="Espacio para firmar con el dedo"
        // Sin `touch-none` el dedo desplazaría la pantalla.
        className="aspect-5/2 w-full touch-none rounded-field border border-base-300 bg-base-100 text-base-content"
        onPointerDown={(e) => draw(e, true)}
        onPointerMove={(e) => draw(e)}
        onPointerUp={finish}
        onPointerCancel={finish}
      />
    </div>
  );
}

function LocationField({ form }: { form: FormOf }) {
  const location = useWatch({ control: form.control, name: "location" });
  const [failed, setFailed] = useState(false);
  const { setValue } = form;
  useEffect(() => {
    let open = true;
    // Sin conexión segura el navegador no la da.
    navigator.geolocation?.getCurrentPosition(
      ({ coords }) => {
        if (!open) return;
        setValue("location", {
          lat: coords.latitude,
          lng: coords.longitude,
          accuracy: Math.round(coords.accuracy),
        });
      },
      () => open && setFailed(true),
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 30_000 },
    );
    return () => {
      open = false;
    };
  }, [setValue]);
  return (
    <p role="status" className="flex items-center gap-2 text-sm">
      <MapPin size={16} aria-hidden="true" className="shrink-0" />
      {location
        ? `Se guardará tu ubicación (± ${location.accuracy} m).`
        : failed
          ? "Sin ubicación: revisa el permiso del navegador. Puedes registrar sin ella."
          : "Buscando tu ubicación…"}
    </p>
  );
}
