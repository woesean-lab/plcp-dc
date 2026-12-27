import { Cable, Check, Globe2 } from "lucide-react";
import { BOOST_SERVICES, BOOSTS_PANEL_SERVICE } from "../../shared/boost-providers.mjs";
import type { BoostProvider, CommunityDirectProvider } from "../types";

type BoostServiceFieldProps = {
  disabled?: boolean;
  useProxy?: boolean;
  rotating?: boolean;
} & (
  | { purpose?: "boost"; value: BoostProvider; onChange: (value: BoostProvider) => void }
  | { purpose: "join"; value: CommunityDirectProvider; onChange: (value: CommunityDirectProvider) => void }
);

export function BoostServiceField(props: BoostServiceFieldProps) {
  const { value, onChange, disabled = false, useProxy = true, rotating = false, purpose = "boost" } = props;
  const selected = rotating ? "salta7" : value;
  const showBoostsPanel = props.purpose !== "join";
  return <div className="community-speed-profile-field">
    <div className="community-speed-profile-copy">
      <span className="boost-order-label">{purpose === "join" ? "Join service" : "Boost service"}</span>
      <small>Delivery provider.</small>
    </div>
    <div className={`community-speed-profile-options boost-service-options${showBoostsPanel ? " has-boostspanel" : ""}`} role="group" aria-label={purpose === "join" ? "Join service" : "Boost service"}>
      {BOOST_SERVICES.map(({ id: key, name }) => {
        const Icon = key === "dcord" ? Cable : Globe2;
        const unavailable = rotating && key === "dcord";
        const detail = unavailable ? "Unavailable for Rotating" : key === "dcord" && useProxy ? purpose === "join" ? "Assigned Onliner proxy" : "Uses your proxy" : "No proxy required";
        return <button
        key={key} type="button" className={`${selected === key ? "is-selected " : ""}disabled:pointer-events-none disabled:opacity-45`}
        aria-pressed={selected === key} disabled={disabled || unavailable} onClick={() => onChange(key)}>
        <Icon className="h-4 w-4" aria-hidden="true" />
        <span className="community-speed-option-copy"><strong>{name}</strong><small>{detail}</small></span>
        <Check className={`h-3.5 w-3.5${selected === key ? "" : " invisible"}`} aria-hidden="true" />
      </button>; })}
      {showBoostsPanel ? <button type="button" className={`${selected === "boostspanel" ? "is-selected " : ""}disabled:pointer-events-none disabled:opacity-45`}
        aria-pressed={selected === "boostspanel"} disabled={disabled || rotating} onClick={() => props.onChange("boostspanel")}>
        <Globe2 className="h-4 w-4" aria-hidden="true" />
        <span className="community-speed-option-copy"><strong>{BOOSTS_PANEL_SERVICE.name}</strong><small>{rotating ? "Unavailable for Rotating" : "No proxy required"}</small></span>
        <Check className={`h-3.5 w-3.5${selected === "boostspanel" ? "" : " invisible"}`} aria-hidden="true" />
      </button> : null}
    </div>
  </div>;
}
