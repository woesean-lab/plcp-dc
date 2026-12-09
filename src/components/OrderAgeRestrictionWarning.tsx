import { DISCORD_AGE_RESTRICTION_MESSAGE, DISCORD_AGE_RESTRICTION_UNKNOWN_MESSAGE } from "../../shared/discord-age-restriction.mjs";
import { OrderConfirmationDialog } from "./OrderConfirmationDialog";

export function OrderAgeRestrictionWarning({ unknown = false, service, amount, invite, busy = false, onClose, onConfirm }: {
  unknown?: boolean; service: string; amount: number; invite: string; busy?: boolean;
  onClose: () => void; onConfirm: () => void;
}) {
  return <OrderConfirmationDialog tone="warning" title={unknown ? "Age restriction could not be checked" : "This server is age-restricted"}
    description={unknown ? DISCORD_AGE_RESTRICTION_UNKNOWN_MESSAGE : DISCORD_AGE_RESTRICTION_MESSAGE}
    confirmLabel="Continue anyway" service={service} amount={amount} invite={invite} busy={busy} onClose={onClose} onConfirm={onConfirm} />;
}
