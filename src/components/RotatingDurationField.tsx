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
  return <div className="grid w-fit max-w-full gap-2">
    <div className="flex items-center justify-between gap-4">
      <label className="boost-order-label" htmlFor={id}>Duration (days)</label>
      <span id={`${id}-note`} className="text-[10px] text-[var(--app-subtle)]">{ROTATING_MIN_DAYS}–{ROTATING_MAX_DAYS} days</span>
    </div>
    <div className="flex min-w-0 items-center gap-2">
      <div className="w-[72px] shrink-0">
        <Input id={id} className="h-10" aria-label="Rotating duration (days)" type="number" inputMode="numeric" min={ROTATING_MIN_DAYS} max={ROTATING_MAX_DAYS} step={1} required
          value={value} disabled={disabled} aria-invalid={!valid} aria-describedby={`${id}-note`}
          onChange={event => onChange(event.target.value)} />
      </div>
      <div className="stock-duration-filter" role="group" aria-label="Rotating duration presets">
        {[7, 14, 30].map(days => <button key={days} type="button" disabled={disabled}
          className={`${Number(value) === days ? "is-active " : ""}disabled:pointer-events-none disabled:opacity-45`}
          aria-label={`${days} days`} aria-pressed={Number(value) === days} onClick={() => onChange(String(days))}>{days}</button>)}
      </div>
    </div>
    {!valid ? <p role="alert" className="m-0 text-xs text-[var(--app-danger)]">Enter {ROTATING_MIN_DAYS}–{ROTATING_MAX_DAYS} whole days.</p> : null}
  </div>;
}
