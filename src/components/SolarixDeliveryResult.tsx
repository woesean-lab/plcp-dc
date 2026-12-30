import { Copy } from "lucide-react";
import { BoostDeliveryResult, type BoostDeliveryStatus } from "./BoostDeliveryResult";
import { Button } from "./ui/button";
import { copyBoostBypassInviteMessage } from "../lib/boost-invite-message";
import type { SolarixInput, SolarixReceipt } from "../lib/solarix-aio";

export function SolarixDeliveryResult({ receipt, submittedInput, error }: {
  receipt: SolarixReceipt | null; submittedInput?: SolarixInput | null; error: string;
}) {
  const result = receipt?.result;
  const fullyDelivered = Boolean(result && receipt?.status === "completed" && result.boosted === receipt.input.amount);
  const showInviteHelp = receipt?.status === "failed" && !result && /invite|join application/i.test(receipt.message);
  const status: BoostDeliveryStatus = !receipt ? error ? "uncertain" : "restoring" : receipt.status === "running" ? "running"
    : result ? fullyDelivered ? "completed" : result.boosted > 0 ? "partial" : "failed"
    : receipt.status === "uncertain" ? "uncertain" : receipt.status === "failed" ? "rejected" : "running";
  const input = receipt?.input || submittedInput;
  return <BoostDeliveryResult provider="SolarixAIO" status={status}
    target={input ? { invite: input.invite, amount: input.amount, packageLabel: input.duration === "3m" ? "3 Months" : "1 Month", guildName: result?.guildName, guildId: result?.guildId } : undefined}
    delivered={result?.boosted} orderId={result?.orderId} message={result ? undefined : receipt?.message}
    warning={result && result.failed > 0 ? `SolarixAIO reported ${result.failedAccounts ?? result.failed / 2} unsuccessful accounts.${fullyDelivered ? " All requested boosts were delivered." : " These are separate from remaining boosts."}` : undefined}>
    {showInviteHelp ? <div className="app-panel-soft boost-delivery-invite-help" role="group" aria-label="Invite help"><div><strong>Need a bypass invite?</strong><p>If the server uses a join application, request a new invite with <b>Bypass Join Application</b> enabled.</p></div><Button type="button" variant="secondary" size="sm" onClick={() => void copyBoostBypassInviteMessage()}><Copy className="h-3.5 w-3.5" aria-hidden="true" />Copy message</Button></div> : null}
  </BoostDeliveryResult>;
}
