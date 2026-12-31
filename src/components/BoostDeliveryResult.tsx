import { CheckCircle2, Copy, History, LoaderCircle, Server, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import toast from "react-hot-toast";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import "./BoostDeliveryResult.css";

const statusCopy = {
  restoring: { title: "Restoring saved result", badge: "Pending", message: "Checking the saved request." },
  running: { title: "Delivering your boosts", badge: "Pending", message: "Waiting for the delivery result." },
  completed: { title: "All boosts delivered", badge: "Completed" },
  partial: { title: "Partially delivered", badge: "Partially delivered" },
  failed: { title: "Delivery failed", badge: "Delivery failed" },
  rejected: { title: "Request rejected", badge: "Request rejected" },
  uncertain: { title: "Result not confirmed", badge: "Result not confirmed" },
};

export type BoostDeliveryStatus = keyof typeof statusCopy;
export type BoostDeliveryTarget = { invite: string; amount: number; packageLabel: string; guildName?: string; guildId?: string };

export function BoostDeliveryResult({ provider, status, target, delivered, orderId, orderIdLabel = "Order ID", message, warning, children }: {
  provider: string; status: BoostDeliveryStatus; target?: BoostDeliveryTarget; delivered?: number;
  orderId?: string; orderIdLabel?: "Order ID" | "Order reference"; message?: string; warning?: string; children?: ReactNode;
}) {
  const pending = status === "restoring" || status === "running";
  const complete = status === "completed";
  const outcome = pending ? "pending" : complete ? "success" : "warning";
  const confirmed = delivered !== undefined;
  const copy = statusCopy[status];
  const copyLabel = orderIdLabel === "Order ID" ? "order ID" : "order reference";
  const description = message ?? (target && confirmed ? `${delivered} of ${target.amount} requested boosts delivered.` : "message" in copy ? copy.message : undefined);

  async function copyOrderId() {
    if (!orderId) return;
    try {
      await navigator.clipboard.writeText(orderId);
      toast.success(`${provider} ${copyLabel} copied.`);
    } catch { toast.error(`Could not copy. Select the ${copyLabel} manually.`); }
  }

  return <section className="boost-delivery-result" data-outcome={outcome} aria-live="polite" aria-label={`${provider} delivery result`}>
    <div className="boost-delivery-result-heading">
      <span className="boost-delivery-result-icon" aria-hidden="true">
        <span className="boost-delivery-status-spinner"><LoaderCircle className="h-6 w-6" /></span>
        <svg className="boost-delivery-status-check" width="28" height="28" viewBox="0 0 28 28" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="14" cy="14" r="11" pathLength="1" /><path d="m9 14 3.5 3.5L19 11" pathLength="1" /></svg>
        <span className="boost-delivery-status-warning"><TriangleAlert className="h-6 w-6" /></span>
      </span>
      <div className="boost-delivery-result-copy" key={outcome}>
        <span className="app-kicker">{provider} delivery</span><h4>{copy.title}</h4>{description ? <p>{description}</p> : null}
      </div>
      <Badge key={`${outcome}-badge`} className="boost-delivery-result-badge" variant={pending ? "secondary" : complete ? "success" : "destructive"}>
        {complete ? <CheckCircle2 className="h-3 w-3" aria-hidden="true" /> : null}{copy.badge}
      </Badge>
    </div>
    {target ? <div className="app-panel-soft boost-delivery-result-server">
      <span className="boost-delivery-server-icon" aria-hidden="true"><Server className="h-5 w-5" /></span>
      <div><strong>{target.guildName || "Discord server"}</strong><span>{target.invite.includes("/") ? target.invite : `discord.gg/${target.invite}`}</span>
        {target.guildId ? <small>Server ID · {target.guildId}</small> : null}</div>
      <Badge variant="secondary"><History className="h-3 w-3" />{target.packageLabel}</Badge>
    </div> : null}
    {children}
    {target && (confirmed || pending) ? <>
      <dl className="boost-delivery-result-counts">
        <div className="app-panel-soft"><dt>Requested</dt><dd><span className="boost-delivery-metric-value">{target.amount}</span><small>boosts</small></dd></div>
        <div className="app-panel-soft" data-delivered="true"><dt>Delivered</dt><dd><span className="boost-delivery-metric-value">{delivered ?? "—"}</span><small>{confirmed ? "boosts" : "Awaiting result"}</small></dd></div>
        <div className="app-panel-soft"><dt>Remaining</dt><dd><span className="boost-delivery-metric-value">{confirmed ? Math.max(0, target.amount - delivered) : "—"}</span><small>{confirmed ? "boosts" : "Awaiting result"}</small></dd></div>
      </dl>
      <div className="boost-delivery-total" data-pending={!confirmed}>
        <div><span>{pending ? "Delivery in progress" : "Delivery result"}</span><strong>{confirmed ? `${Math.round(delivered / target.amount * 100)}%` : "Awaiting result"}</strong></div>
        <div className="monitor-live-progress-track" role="progressbar" aria-label={confirmed ? "Delivered boosts" : `Waiting for ${provider} delivery result`}
          aria-valuenow={delivered} aria-valuemin={0} aria-valuemax={target.amount}>
          <span style={confirmed ? { width: `${Math.min(100, delivered / target.amount * 100)}%` } : undefined} />
        </div>
      </div>
    </> : null}
    {warning ? <div className="boost-delivery-result-note"><TriangleAlert className="h-4 w-4" aria-hidden="true" /><p>{warning}</p></div> : null}
    {orderId ? <div className="boost-delivery-result-identity"><div><small>{orderIdLabel}</small><code>{orderId}</code></div>
      <span className="community-member-row-actions"><Button type="button" variant="secondary" size="icon-sm" aria-label={`Copy ${provider} ${copyLabel}`} title={`Copy ${copyLabel}`} onClick={() => void copyOrderId()}><Copy className="h-3.5 w-3.5" /></Button></span>
    </div> : null}
    {status === "running" ? <p className="settings-field-note">You can close this window. Your delivery continues in the background.</p> : null}
  </section>;
}
