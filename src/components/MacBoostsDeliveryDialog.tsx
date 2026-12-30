import { BotSettingsDialog } from "./BotSettingsDialog";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import type { MacBoostsReceipt } from "../lib/macboosts";

const labels = { running: "Processing", completed: "Completed", partial: "Partially delivered", failed: "Failed", uncertain: "Needs review" };

export function MacBoostsDeliveryDialog({ receipt, error, onClose, onCheck }: {
  receipt: MacBoostsReceipt | null; error: string; onClose: () => void; onCheck: () => void;
}) {
  return <BotSettingsDialog title="MacBoosts · Delivery" onClose={onClose}>
    <div className="settings-card-body" aria-live="polite">
      {receipt ? <>
        <div className="flex flex-wrap items-center gap-2"><strong>{receipt.itemLabel}</strong><Badge variant={receipt.status === "completed" ? "success" : "secondary"}>{labels[receipt.status]}</Badge></div>
        <p className="settings-field-note">{receipt.message}</p>
        <p className="settings-field-note">{receipt.added} of {receipt.input.amount} boosts delivered</p>
        {receipt.orderId ? <p className="settings-field-note break-all">Order ID <code>{receipt.orderId}</code></p> : null}
      </> : !error ? <p role="status" className="settings-field-note">Checking the saved MacBoosts order…</p> : null}
      {error ? <p role="alert" className="settings-field-note">{error}</p> : null}
    </div>
    <footer className="settings-card-footer"><Button type="button" variant="secondary" size="sm" onClick={onClose}>Close</Button>
      {error || (receipt?.orderId && receipt.status === "uncertain") ? <Button type="button" variant="secondary" size="sm" onClick={onCheck}>Check result</Button> : null}
    </footer>
  </BotSettingsDialog>;
}
