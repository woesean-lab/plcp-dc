import { ExternalLink, Timer } from "lucide-react";
import { Link } from "react-router-dom";
import { COMMUNITY_SERVER_QUEUE_MESSAGE } from "../../shared/community-server-queue.mjs";
import { Button } from "./ui/button";
import "./OrdersWorkspace.css";

export function CommunityServerQueueNotice({ variant = "monitor", activeOrderId }: { variant?: "monitor" | "admin" | "orders"; activeOrderId?: string | null }) {
  const monitorPath = activeOrderId ? `/monitor/${encodeURIComponent(activeOrderId)}` : null;
  if (variant === "monitor") return <>
    <p className="monitor-progress-summary" role="status">Delivery will continue automatically after the active order finishes.</p>
    {monitorPath ? <Button asChild variant="link" size="sm"><Link to={monitorPath} target="_blank" rel="noopener noreferrer">Open active monitor<ExternalLink className="h-3.5 w-3.5" aria-hidden="true" /></Link></Button> : null}
  </>;
  if (variant === "admin") return <section className="lookup-order-note" role="status">
    <span className="lookup-note-icon" aria-hidden="true"><Timer className="h-4 w-4" /></span>
    <div className="min-w-0"><p className="app-kicker">Delivery queue</p><p>{COMMUNITY_SERVER_QUEUE_MESSAGE}</p></div>
  </section>;
  return <div className="od-order-alert" data-tone="waiting" role="status">
    <Timer aria-hidden="true" /><div className="od-alert-copy"><strong>Queued for this server</strong><span>{COMMUNITY_SERVER_QUEUE_MESSAGE}</span></div>
  </div>;
}
