import { RotateCcw, TriangleAlert } from "lucide-react";
import type { CommunityInviteRestrictionCopy } from "../../shared/community-invite-restriction.mjs";
import { Button } from "./ui/button";

export function CommunityInviteRestrictionAlert({ copy, variant, checking = false, disabled = false, onCheck }: {
  copy: CommunityInviteRestrictionCopy;
  variant: "admin" | "orders";
  checking?: boolean;
  disabled?: boolean;
  onCheck: () => void;
}) {
  const admin = variant === "admin";
  const action = (
    <Button type="button" variant="destructive" size={admin ? "sm" : "xs"} disabled={disabled || checking} onClick={onCheck}>
      <RotateCcw className={`${admin ? "h-4 w-4" : "h-3 w-3"}${checking ? " animate-spin" : ""}`} aria-hidden="true" />
      {checking ? "Checking…" : copy.action}
    </Button>
  );

  if (admin) {
    return (
      <section className="lookup-invites-warning" role="alert">
        <span className="lookup-invites-warning-icon" aria-hidden="true"><TriangleAlert className="h-4 w-4" /></span>
        <div>
          <p className="app-kicker">Delivery paused</p>
          <strong>{copy.title}</strong>
          <span>{copy.details}</span>
        </div>
        {action}
      </section>
    );
  }

  return (
    <div className="od-order-alert" data-tone="danger">
      <TriangleAlert aria-hidden="true" />
      <div className="od-alert-copy"><strong>{copy.title}</strong><span>{copy.details}</span></div>
      <div className="od-alert-actions">{action}</div>
    </div>
  );
}
