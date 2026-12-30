import { BotSettingsDialog } from "./BotSettingsDialog";
import { MACBOOSTS_SERVICE } from "../../shared/boost-providers.mjs";
import { BoostDeliveryResult, type BoostDeliveryStatus, type BoostDeliveryTarget } from "./BoostDeliveryResult";
import { Button } from "./ui/button";
import type { MacBoostsReceipt } from "../lib/macboosts";

export function MacBoostsDeliveryDialog({ receipt, submittedTarget, error, onClose, onCheck }: {
  receipt: MacBoostsReceipt | null; submittedTarget?: BoostDeliveryTarget;
  error: string; onClose: () => void; onCheck: () => void;
}) {
  const status: BoostDeliveryStatus = !receipt ? error ? "uncertain" : "restoring"
    : receipt.status === "failed" && !receipt.orderId ? "rejected" : receipt.status;
  const target = receipt ? { ...submittedTarget, invite: receipt.input.invite, amount: receipt.input.amount, packageLabel: receipt.itemLabel } : submittedTarget;
  const confirmed = receipt && (status === "completed" || status === "partial" || status === "failed" || (status === "running" && receipt.added > 0));

  return <BotSettingsDialog title={`${MACBOOSTS_SERVICE.name} · Delivery`} onClose={onClose}>
    <div className="settings-card-body grid min-w-0 gap-4">
      <BoostDeliveryResult provider={MACBOOSTS_SERVICE.name} status={status} target={target} delivered={confirmed ? receipt.added : undefined}
        orderId={receipt?.orderId} message={confirmed ? undefined : receipt?.message?.replace(/\bMacBoosts\b/g, MACBOOSTS_SERVICE.name)} />
      {error ? <div role="alert" className="settings-load-error app-panel-soft m-0">{error}</div> : null}
    </div>
    <footer className="settings-card-footer"><Button type="button" variant="secondary" size="sm" onClick={onClose}>Close</Button>
      {error || (receipt?.orderId && receipt.status === "uncertain") ? <Button type="button" variant="secondary" size="sm" onClick={onCheck}>Check result</Button> : null}
    </footer>
  </BotSettingsDialog>;
}
