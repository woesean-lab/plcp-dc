import { ArrowRightLeft, ExternalLink } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "./ui/button";
import type { OrderStatusResponse, OrderTransferRecord } from "../types";
import "./OrderTransferHistory.css";

export function OrderTransferHistory({ order, formatTime }: {
  order: Pick<OrderStatusResponse, "transferredFrom" | "remainingTransfer">;
  formatTime: (value: string) => string;
}) {
  const entries: Array<{ incoming: boolean; transfer: OrderTransferRecord }> = [];
  if (order.transferredFrom?.orderId?.trim()) entries.push({ incoming: true, transfer: order.transferredFrom });
  if (order.remainingTransfer?.orderId?.trim()) entries.push({ incoming: false, transfer: order.remainingTransfer });
  if (!entries.length) return null;

  return <section className="order-transfer-history" aria-label="Order transfer history">
    {entries.map(({ incoming, transfer }) => {
      const channel = transfer.requestedVia === "monitor" ? "Customer monitor"
        : transfer.requestedVia === "admin" ? "Admin console" : "Not recorded";
      const amount = Number.isInteger(transfer.amount) && Number(transfer.amount) > 0
        ? transfer.amount!.toLocaleString("en-US") : "Not recorded";
      return <article key={`${incoming ? "from" : "to"}:${transfer.orderId}`}>
        <header className="order-transfer-history-heading">
          <span className="monitor-panel-icon" aria-hidden="true"><ArrowRightLeft className="h-4 w-4" /></span>
          <div><p className="app-kicker">{incoming ? "Order origin" : "Delivery transfer"}</p>
            <h3>{incoming ? "Created from a waiting-member transfer" : "Waiting members transferred"}</h3>
            <p>{incoming ? "These members were moved from another order." : "Waiting members were moved to another order."}</p>
          </div>
          <Button asChild variant="secondary" size="sm"><Link to={`/orders?uniqid=${encodeURIComponent(transfer.orderId)}&provider=community`} target="_blank" rel="noopener noreferrer">
            {incoming ? "Open source order" : "Open destination order"}<ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </Link></Button>
        </header>
        <div className="lookup-technical-grid order-transfer-history-fields">
          <div><span>{incoming ? "Source order" : "Destination order"}</span><strong className="is-mono" title={transfer.orderId}>{transfer.orderId}</strong></div>
          <div><span>{incoming ? "Source server" : "Destination server"}</span><strong title={transfer.serverName}>{transfer.serverName || "Not recorded"}</strong></div>
          <div><span>Transferred members</span><strong>{amount}</strong></div>
          <div><span>Transferred at</span><strong>{transfer.transferredAt ? formatTime(transfer.transferredAt) : "Not recorded"}</strong></div>
          <div><span>Request channel</span><strong>{channel}</strong></div>
        </div>
      </article>;
    })}
  </section>;
}
