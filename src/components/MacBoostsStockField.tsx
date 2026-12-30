import { Check, Gem } from "lucide-react";
import { MACBOOSTS_MAX_AMOUNT, type MacBoostsType } from "../../shared/macboosts.mjs";
import { formatMacBoostsPrice, type MacBoostsStock } from "../lib/macboosts";
import { Button } from "./ui/button";
import { Skeleton } from "./ui/skeleton";

export function MacBoostsStockField({ stock, loading, error, selected, disabled, onSelect, onRefresh, onOpenReceipt }: {
  stock: MacBoostsStock | null; loading: boolean; error: string; selected?: MacBoostsType; disabled?: boolean;
  onSelect: (type: MacBoostsType) => void; onRefresh: () => void; onOpenReceipt?: () => void;
}) {
  return <fieldset className="service-selector md:col-span-2" aria-busy={loading}>
    <legend className="sr-only">Boost stock source</legend>
    <div className="service-selector-heading"><div><span className="field-label">Boost stock source</span><p className="service-selector-copy">MacBoosts stock · up to {MACBOOSTS_MAX_AMOUNT} boosts per order.</p></div></div>
    {loading && !stock ? <div className="service-grid boost-duration-grid" role="status" aria-label="Loading MacBoosts stock"><Skeleton className="h-32 w-full" /><Skeleton className="h-32 w-full" /></div> : null}
    {stock?.configured ? <>
      {stock.products.length ? <div className="service-grid boost-duration-grid">
        {stock.products.map((product, index) => <div className="community-category-choice boost-stock-choice" key={product.id}>
          <label className={`service-option${selected === product.id ? " is-selected" : ""}`} data-service="boost-duration-1">
            <input className="sr-only" type="radio" name="macBoostType" value={product.id} checked={selected === product.id}
              disabled={disabled || loading || Boolean(error) || stock.blocked || !product.stockBoosts} onChange={() => onSelect(product.id)} />
            <span className="service-option-head" aria-hidden="true"><span className="service-option-icon"><Gem className="h-4 w-4" /></span><span className="service-option-state">{selected === product.id ? <><Check className="h-3 w-3" />Selected</> : String(index + 1).padStart(2, "0")}</span></span>
            <span className="service-option-title">{product.label}</span>
            <span className="service-option-description">{formatMacBoostsPrice(product.pricePerBoost)} per boost</span>
            <span className="service-option-code service-option-code-badge">{product.stockBoosts} boosts</span>
          </label>
        </div>)}
      </div> : <p className="settings-field-note">No MacBoosts packages are available.</p>}
      {stock.blocked ? <p className="settings-field-note" role="alert">The MacBoosts reseller account is blocked.</p> : null}
      {!error ? <p className="settings-field-note">Balance {formatMacBoostsPrice(stock.balanceUsd)} <Button type="button" variant="link" size="xs" disabled={loading} onClick={onRefresh}>Refresh stock</Button></p> : null}
    </> : null}
    {error ? <div className="settings-load-error app-panel-soft mt-3" role="alert"><span>{error}</span><Button type="button" variant="secondary" size="xs" disabled={loading} onClick={onRefresh}>Retry stock</Button></div> : null}
    {onOpenReceipt ? <Button type="button" variant="link" size="xs" onClick={onOpenReceipt}>View latest MacBoosts order</Button> : null}
  </fieldset>;
}
