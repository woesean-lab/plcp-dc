import { Skeleton } from "./ui/skeleton";
import "./OrderStatusIndicator.css";

export function OrderStatusIndicator({ status = "New", label, loading = false }: { status?: string; label?: string; loading?: boolean }) {
  const normalized = status.trim().toLowerCase();
  const tone = normalized.includes("completed") ? "success"
    : ["error", "invalid", "terminated", "canceled", "cancelled", "failed", "invites paused"].some((value) => normalized.includes(value)) ? "danger"
    : normalized.includes("paused") ? "paused"
    : normalized.includes("partial") ? "partial"
    : ["new", "pending", "unknown", "unavailable"].includes(normalized) || normalized.includes("waiting") ? "waiting"
    : "active";
  const statusLabel = normalized.replace(/[_-]+/g, " ");
  return <span className="lookup-status order-status-indicator" data-tone={tone} aria-busy={loading}>
    <small>Status</small>
    <strong className="order-status-value">
      {loading ? <Skeleton className="h-3 w-16" /> : <span>{label ?? (statusLabel ? statusLabel.charAt(0).toUpperCase() + statusLabel.slice(1) : "Unknown")}</span>}
    </strong>
  </span>;
}
