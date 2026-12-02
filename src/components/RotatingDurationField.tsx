import { useId } from "react";
import { ChevronDown } from "lucide-react";
import { Input } from "./ui/input";
import { ROTATING_MIN_DAYS, ROTATING_MAX_DAYS, isValidRotatingDurationDays } from "../../shared/rotating-duration.mjs";

export function RotatingDurationField({ value, onChange, disabled = false }: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const id = useId();
  const valid = isValidRotatingDurationDays(Number(value));
  return <>
    <label className="community-category-drawer" htmlFor={id}>
      <span>
        <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
        <span><strong>Duration</strong><small id={`${id}-note`}>{ROTATING_MIN_DAYS}–{ROTATING_MAX_DAYS} days</small></span>
      </span>
      <Input id={id} className="h-auto w-[76px]" aria-label="Rotating duration (days)" type="number" inputMode="numeric"
        min={ROTATING_MIN_DAYS} max={ROTATING_MAX_DAYS} step={1} required value={value} disabled={disabled}
        aria-invalid={!valid} aria-describedby={`${id}-note${valid ? "" : ` ${id}-error`}`}
        onChange={event => onChange(event.target.value)} />
    </label>
    {!valid ? <p id={`${id}-error`} role="alert" className="service-selector-copy text-[var(--app-danger)]">Enter {ROTATING_MIN_DAYS}–{ROTATING_MAX_DAYS} whole days.</p> : null}
  </>;
}
