import { useId, useState } from "react";
import { ChevronDown } from "lucide-react";
import { Input } from "./ui/input";
import { FilterDropdown } from "./ui/filter-dropdown";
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
    <div className="community-category-drawer">
      <span>
        <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
        <span><strong>Duration</strong><small id={`${id}-note`}>{ROTATING_MIN_DAYS}–{ROTATING_MAX_DAYS} days</small></span>
      </span>
      <div className="grid shrink-0 justify-items-end gap-2">
        <FilterDropdown label="Rotating duration" showLabel={false} size="compact" portal className="w-[120px]"
          value={customSelected ? "custom" : value} disabled={disabled}
          options={[{ value: "7", label: "7 days" }, { value: "14", label: "14 days" }, { value: "30", label: "30 days" }, { value: "custom", label: "Custom" }]}
          onChange={next => { setCustom(next === "custom"); if (next !== "custom") onChange(next); }} />
        {customSelected ? <Input id={id} className="h-auto w-[76px]" aria-label="Rotating duration (days)" type="number" inputMode="numeric"
          min={ROTATING_MIN_DAYS} max={ROTATING_MAX_DAYS} step={1} required autoFocus value={value} disabled={disabled}
          aria-invalid={!valid} aria-describedby={`${id}-note${valid ? "" : ` ${id}-error`}`}
          onChange={event => onChange(event.target.value)} /> : null}
      </div>
    </div>
    {!valid ? <p id={`${id}-error`} role="alert" className="service-selector-copy text-[var(--app-danger)]">Enter {ROTATING_MIN_DAYS}–{ROTATING_MAX_DAYS} whole days.</p> : null}
  </>;
}
