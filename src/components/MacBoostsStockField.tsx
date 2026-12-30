import { Check, Gem } from "lucide-react";
import { MACBOOSTS_SERVICE } from "../../shared/boost-providers.mjs";
import { MACBOOSTS_MAX_AMOUNT, MACBOOSTS_TYPES, type MacBoostsType } from "../../shared/macboosts.mjs";
import type { MacBoostsStock } from "../lib/macboosts";
import { BoostStockCounts } from "./BoostStockCounts";
import { Button } from "./ui/button";

const packageLabels: Record<MacBoostsType, string> = { "1m": "1 Month", "3m": "3 Month", "2weeks": "2 Weeks", serverboost: "Server Boosts" };
const loadingPackages = MACBOOSTS_TYPES.map(id => ({ id, label: packageLabels[id], stockBoosts: undefined }));

export function MacBoostsStockField({ stock, loading, error, selected, disabled, onSelect, onRefresh, onOpenReceipt }: {
  stock: MacBoostsStock | null; loading: boolean; error: string; selected?: MacBoostsType; disabled?: boolean;
  onSelect: (type: MacBoostsType) => void; onRefresh: () => void; onOpenReceipt?: () => void;
}) {
  const stockPackages = stock?.configured ? stock.products : [];
  const packages = loading && !stockPackages.length ? loadingPackages : stockPackages;
  return <fieldset className="service-selector md:col-span-2" aria-busy={loading}>
    <legend className="sr-only">Boost stock source</legend>
    <div className="service-selector-heading"><div><span className="field-label">Boost stock source</span><p className="service-selector-copy">{MACBOOSTS_SERVICE.name} stock · up to {MACBOOSTS_MAX_AMOUNT} boosts per order.</p></div></div>
    {loading ? <span className="sr-only" role="status">Loading {MACBOOSTS_SERVICE.name} stock</span> : null}
    {packages.length ? <div className="service-grid boost-duration-grid">
      {packages.map((product, index) => {
        const soldOut = product.stockBoosts === 0;
        const isSelected = !soldOut && selected === product.id && product.stockBoosts !== undefined;
        return <div className="community-category-choice boost-stock-choice" key={product.id}>
          <label className={`service-option${isSelected ? " is-selected" : ""}`} data-service="boost-duration-1" data-sold-out={soldOut && !loading ? "" : undefined}>
            <input className="sr-only" type="radio" name="macBoostType" value={product.id} checked={isSelected}
              disabled={disabled || loading || Boolean(error) || (stock?.configured && stock.blocked) || soldOut} onChange={() => onSelect(product.id)} />
            <span className="service-option-head" aria-hidden="true"><span className="service-option-icon"><Gem className="h-4 w-4" /></span><span className="service-option-state">{isSelected ? <><Check className="h-3 w-3" />Selected</> : String(index + 1).padStart(2, "0")}</span></span>
            <span className="service-option-title">{product.label}</span>
            <BoostStockCounts loading={loading} boosts={product.stockBoosts} />
          </label>
        </div>;
      })}
    </div> : stock?.configured && !loading ? <p className="settings-field-note">No {MACBOOSTS_SERVICE.name} packages are available.</p> : null}
    {stock?.configured ? <>
      {stock.blocked ? <p className="settings-field-note" role="alert">The {MACBOOSTS_SERVICE.name} reseller account is blocked.</p> : null}
      {!error ? <p className="settings-field-note">
        Stock checked at <time dateTime={stock.checkedAt}>{new Date(stock.checkedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</time>.{" "}
        <Button type="button" variant="link" size="xs" disabled={loading} onClick={onRefresh}>Refresh stock</Button>
      </p> : null}
    </> : null}
    {error ? <div className="settings-load-error app-panel-soft mt-3" role="alert"><span>{error}</span><Button type="button" variant="secondary" size="xs" disabled={loading} onClick={onRefresh}>Retry stock</Button></div> : null}
    {onOpenReceipt ? <Button type="button" variant="link" size="xs" onClick={onOpenReceipt}>View latest {MACBOOSTS_SERVICE.name} order</Button> : null}
  </fieldset>;
}
