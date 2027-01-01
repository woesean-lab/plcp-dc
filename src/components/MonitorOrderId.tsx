import { Copy } from "lucide-react";
import toast from "react-hot-toast";
import { Button } from "./ui/button";

export async function copyMonitorOrderId(orderId: string) {
  try {
    await navigator.clipboard.writeText(orderId);
    toast.success("Order ID copied.");
  } catch {
    toast.error("Order ID could not be copied.");
  }
}

export function MonitorOrderId({ orderId }: { orderId: string }) {
  return <div className="monitor-order-id">
    <div>
      <small>Order ID</small>
      <code>{orderId}</code>
    </div>
    <span className="community-member-row-actions">
      <Button type="button" variant="secondary" size="icon-sm" title="Copy order ID" aria-label="Copy order ID"
        onClick={() => void copyMonitorOrderId(orderId)}>
        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
      </Button>
    </span>
  </div>;
}
