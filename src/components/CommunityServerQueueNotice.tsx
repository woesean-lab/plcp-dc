import { Timer } from "lucide-react";
import { COMMUNITY_SERVER_QUEUE_MESSAGE } from "../../shared/community-server-queue.mjs";

export function CommunityServerQueueNotice({ compact = false }: { compact?: boolean }) {
  if (compact) return <div className="od-order-alert" data-tone="waiting" role="status">
    <Timer aria-hidden="true" /><div className="od-alert-copy"><strong>Queued for this server</strong><span>{COMMUNITY_SERVER_QUEUE_MESSAGE}</span></div>
  </div>;
  return <div className="monitor-control-panel" role="status">
    <div className="monitor-panel-heading"><span className="monitor-panel-icon" aria-hidden="true"><Timer className="h-4 w-4" /></span>
      <div><p className="app-kicker">Delivery queue</p><h2>Waiting for another order</h2></div>
    </div>
    <p className="settings-field-note">{COMMUNITY_SERVER_QUEUE_MESSAGE}</p>
  </div>;
}
