import { Check, Globe2, RadioTower } from "lucide-react";
import { COMMUNITY_DIRECT_PROVIDERS, type CommunityDirectProvider } from "../../shared/community-direct-providers.mjs";

export function CommunityDirectProviderField({ value, onChange, disabled = false }: {
  value: CommunityDirectProvider;
  onChange: (value: CommunityDirectProvider) => void;
  disabled?: boolean;
}) {
  return <div className="community-speed-profile-field">
    <div className="community-speed-profile-copy"><span className="boost-order-label">Join service</span><small>Directly delivery provider.</small></div>
    <div className="community-speed-profile-options boost-service-options" role="group" aria-label="Join service">
      {COMMUNITY_DIRECT_PROVIDERS.map(({ id, name }) => {
        const Icon = id === "pulcip" ? RadioTower : Globe2;
        return <button key={id} type="button" className={`${value === id ? "is-selected " : ""}disabled:pointer-events-none disabled:opacity-45`}
          aria-pressed={value === id} disabled={disabled} onClick={() => onChange(id)}>
          <Icon className="h-4 w-4" aria-hidden="true" />
          <span className="community-speed-option-copy"><strong>{name}</strong><small>{id === "pulcip" ? "Your Onliner Gateway" : "Salta7 Join API"}</small></span>
          <Check className={`h-3.5 w-3.5${value === id ? "" : " invisible"}`} aria-hidden="true" />
        </button>;
      })}
    </div>
  </div>;
}
