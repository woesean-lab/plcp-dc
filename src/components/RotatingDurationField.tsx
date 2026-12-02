import { useId } from "react";
import { Input } from "./ui/input";
import { ROTATING_MIN_DAYS, ROTATING_MAX_DAYS, isValidRotatingDurationDays } from "../../shared/rotating-duration.mjs";

export function RotatingDurationField({ value, onChange, disabled = false }: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const id = useId();
  const valid = isValidRotatingDurationDays(Number(value));
  return <div className="boost-order-panel mt-3">
    <div className="grid min-w-0 gap-3 sm:grid-cols-2">
      <div className="grid min-w-0 gap-2">
        <label className="boost-order-label" htmlFor={id}>Rotating duration (days)</label>
        <Input id={id} type="number" inputMode="numeric" min={ROTATING_MIN_DAYS} max={ROTATING_MAX_DAYS} step={1} required
          value={value} disabled={disabled} aria-invalid={!valid} aria-describedby={`${id}-note`}
          onChange={event => onChange(event.target.value)} />
      </div>
      <div className="flex min-w-0 flex-wrap items-end">
        <div className="stock-duration-filter flex-wrap" role="group" aria-label="Rotating duration presets">
          {[7, 14, 30].map(days => <button key={days} type="button" disabled={disabled}
            className={`${Number(value) === days ? "is-active " : ""}disabled:pointer-events-none disabled:opacity-45`}
            aria-pressed={Number(value) === days} onClick={() => onChange(String(days))}>{days} days</button>)}
        </div>
      </div>
    </div>
    <p id={`${id}-note`} className="service-selector-copy">{valid
      ? `${ROTATING_MIN_DAYS}–${ROTATING_MAX_DAYS} whole days. Starts when boosts are delivered.`
      : `Enter a whole number between ${ROTATING_MIN_DAYS} and ${ROTATING_MAX_DAYS} days.`}</p>
  </div>;
}
