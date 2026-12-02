import { useId, useState } from "react";
import { ChevronDown } from "lucide-react";
import { Input } from "./ui/input";
import { ROTATING_MIN_DAYS, ROTATING_MAX_DAYS, isValidRotatingDurationDays } from "../../shared/rotating-duration.mjs";

export function RotatingDurationField({ value, onChange, disabled = false }: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const id = useId();
  const [custom, setCustom] = useState(false);
  const customSelected = custom || !["7", "14", "30"].includes(value);
  const valid = isValidRotatingDurationDays(Number(value));
  return <>
    <div className="community-category-drawer flex-wrap">
      <span className="w-full">
        <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
        <strong className="flex-1">Duration</strong>
        <small id={`${id}-note`}>{ROTATING_MIN_DAYS}–{ROTATING_MAX_DAYS} days</small>
      </span>
      <div className="grid w-full min-w-0 gap-2">
        <div className="stock-duration-filter" role="group" aria-label="Rotating duration" aria-describedby={`${id}-note`} aria-disabled={disabled}>
          {["7", "14", "30"].map(option => <button key={option} type="button" disabled={disabled}
            className={`${!customSelected && option === value ? "is-active " : ""}flex-1 justify-center disabled:pointer-events-none disabled:opacity-45`}
            aria-label={`${option} days`} aria-pressed={!customSelected && option === value}
            onClick={() => { setCustom(false); onChange(option); }}>
            {option}
          </button>)}
          <Input id={id} className={`stock-duration-custom${customSelected ? " is-active" : ""}`} aria-label="Custom duration (days)"
            type="number" inputMode="numeric" placeholder="Custom" min={ROTATING_MIN_DAYS} max={ROTATING_MAX_DAYS} step={1}
            required={customSelected} value={customSelected ? value : ""} disabled={disabled}
            aria-invalid={customSelected && !valid} aria-describedby={`${id}-note${valid ? "" : ` ${id}-error`}`}
            onChange={event => { setCustom(true); onChange(event.target.value); }} />
        </div>
      </div>
    </div>
    {!valid ? <p id={`${id}-error`} role="alert" className="service-selector-copy text-[var(--app-danger)]">Enter {ROTATING_MIN_DAYS}–{ROTATING_MAX_DAYS} whole days.</p> : null}
  </>;
}
