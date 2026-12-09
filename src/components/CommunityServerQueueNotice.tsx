import { Timer } from "lucide-react";
import { COMMUNITY_SERVER_QUEUE_MESSAGE } from "../../shared/community-server-queue.mjs";
import "./OrdersWorkspace.css";

export function CommunityServerQueueNotice({ variant = "monitor" }: { variant?: "monitor" | "admin" | "orders" }) {
  if (variant === "monitor") return <p className="monitor-progress-summary" role="status">Delivery will continue automatically after the active order finishes.</p>;
  if (variant === "admin") return <section className="lookup-order-note" role="status">
    <span className="lookup-note-icon" aria-hidden="true"><Timer className="h-4 w-4" /></span>
    <div className="min-w-0"><p className="app-kicker">Delivery queue</p><p>{COMMUNITY_SERVER_QUEUE_MESSAGE}</p></div>
  </section>;
  return <div className="od-order-alert" data-tone="waiting" role="status">
    <Timer aria-hidden="true" /><div className="od-alert-copy"><strong>Queued for this server</strong><span>{COMMUNITY_SERVER_QUEUE_MESSAGE}</span></div>
  </div>;
}
