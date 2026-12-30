import { Cable, Check, Gem, Globe2 } from "lucide-react";
import { BOOST_ORDER_SERVICES, BOOST_SERVICES, MACBOOSTS_SERVICE, SOLARIX_SERVICE } from "../../shared/boost-providers.mjs";
import type { BoostProvider, CommunityDirectProvider } from "../types";
export type BoostServiceChoice = BoostProvider | typeof SOLARIX_SERVICE.id | typeof MACBOOSTS_SERVICE.id;

type BoostServiceFieldProps = {
  disabled?: boolean;
  useProxy?: boolean;
  rotating?: boolean;
} & (
  | { purpose?: "boost"; value: BoostServiceChoice; onChange: (value: BoostServiceChoice) => void }
  | { purpose: "join"; value: CommunityDirectProvider; onChange: (value: CommunityDirectProvider) => void }
);

export function BoostServiceField(props: BoostServiceFieldProps) {
  const { value, disabled = false, useProxy = true, rotating = false, purpose = "boost" } = props;
  const selected = rotating ? "salta7" : value;
  const joining = purpose === "join";
  const renderProvider = ({ id, name }: { id: BoostServiceChoice; name: string }) => {
    const external = id === SOLARIX_SERVICE.id || id === MACBOOSTS_SERVICE.id;
    const Icon = id === "dcord" ? Cable : external ? Gem : Globe2;
    const unavailable = rotating && id !== "salta7";
    const detail = unavailable ? "Unavailable for Rotating" : external ? `${name} stock`
      : id === "dcord" && useProxy ? joining ? "Assigned Onliner proxy" : "Uses your proxy" : "No proxy required";
    return <button key={id} type="button" className={`${selected === id ? "is-selected " : ""}disabled:pointer-events-none disabled:opacity-45`}
      aria-pressed={selected === id} disabled={disabled || unavailable} onClick={() => {
        if (props.purpose !== "join") props.onChange(id);
        else if (id === "dcord" || id === "salta7") props.onChange(id);
      }}>
      <Icon className="h-4 w-4" aria-hidden="true" />
      <span className="community-speed-option-copy"><strong>{name}</strong><small>{detail}</small></span>
      <Check className={`h-3.5 w-3.5${selected === id ? "" : " invisible"}`} aria-hidden="true" />
    </button>;
  };

  return <div className={`community-speed-profile-field${joining ? "" : " boost-service-field"}`}>
    <div className="community-speed-profile-copy">
      <span className="boost-order-label">{joining ? "Join service" : "Boost service"}</span>
      <small>Delivery provider.</small>
    </div>
    <div className={`community-speed-profile-options boost-service-options${joining ? "" : " is-boost-order"}`} role="group" aria-label={joining ? "Join service" : "Boost service"}>
      {joining ? BOOST_SERVICES.map(renderProvider) : <>
        <div className="boost-service-group" role="group" aria-label="Panel boost stock">{BOOST_ORDER_SERVICES.map(renderProvider)}</div>
        <div className="boost-service-group is-external" role="group" aria-label="External boost services">{[SOLARIX_SERVICE, MACBOOSTS_SERVICE].map(renderProvider)}</div>
      </>}
    </div>
  </div>;
}
