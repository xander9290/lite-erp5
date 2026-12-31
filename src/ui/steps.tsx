import { Check, X } from "lucide-react";

type Props = {
  steps: string[];
  /** Índice de la etapa actual. */
  current: number;
  /** La etapa actual es una cancelación. */
  cancelled?: boolean;
};

/** Etapas de un documento, con la actual resaltada. */
export function Steps({ steps, current, cancelled }: Props) {
  return (
    <ol aria-label="Etapas" className="steps-bar">
      {steps.map((label, i) => (
        <li
          key={label}
          aria-current={i === current ? "step" : undefined}
          data-done={i < current || undefined}
          data-cancelled={(cancelled && i === current) || undefined}
        >
          <span aria-hidden="true">
            {i < current ? (
              <Check size={13} />
            ) : cancelled && i === current ? (
              <X size={13} />
            ) : (
              i + 1
            )}
          </span>
          {label}
        </li>
      ))}
    </ol>
  );
}
