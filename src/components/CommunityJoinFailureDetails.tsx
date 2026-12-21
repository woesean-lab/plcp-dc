import { TriangleAlert } from "lucide-react";
import type { CommunityJoinFailureDiagnostics } from "../types";

const inviteCheckLabels = {
  valid: "Valid",
  invalid: "Invalid",
  rate_limited: "Rate limited",
  unknown: "Unknown"
};

export function CommunityJoinFailureAlert({ variant, diagnostics }: {
  variant: "admin" | "monitor";
  diagnostics?: CommunityJoinFailureDiagnostics | null;
}) {
  const admin = variant === "admin";
  const title = "Your server may be blocking new members";
  const guidance = "Please check its invite and member access settings before resuming delivery.";

  return <section className={admin ? "lookup-invites-warning" : "monitor-restart-warning"} data-tone="warning" role="alert">
    <span className={admin ? "lookup-invites-warning-icon" : "monitor-warning-icon"} aria-hidden="true">
      <TriangleAlert className={admin ? "h-4 w-4" : "h-5 w-5"} />
    </span>
    <div>
      <p className="app-kicker">Repeated join failures</p>
      {admin ? <><strong>{title}</strong><span>{guidance}</span></> : <><h2>{title}</h2><p>{guidance}</p></>}
    </div>
    <CommunityJoinFailureDetails diagnostics={diagnostics} repeatedPause />
  </section>;
}

export function CommunityJoinFailureDetails({ diagnostics, repeatedPause = false }: {
  diagnostics?: CommunityJoinFailureDiagnostics | null;
  repeatedPause?: boolean;
}) {
  if (!repeatedPause && (!diagnostics || diagnostics.consecutiveFailures < 3)) return null;

  const checkedAt = diagnostics?.checkedAt;
  const checkedDate = checkedAt ? new Date(checkedAt) : null;
  const formattedDate = checkedDate && Number.isFinite(checkedDate.getTime())
    ? new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" }).format(checkedDate)
    : null;

  return <p className="monitor-progress-summary">
    <span className="block">Invite check: <strong>{inviteCheckLabels[diagnostics?.inviteCheck ?? "unknown"] ?? "Unknown"}</strong></span>
    <span className="block">Last checked: <strong>{formattedDate ? <time dateTime={checkedAt ?? undefined}>{formattedDate}</time> : "Unavailable"}</strong></span>
    <span className="block">Consecutive failures: <strong>{diagnostics?.consecutiveFailures ?? "Unavailable"}</strong></span>
  </p>;
}
