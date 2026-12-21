import type { CommunityJoinFailureDiagnostics } from "../types";

const inviteCheckLabels = {
  valid: "Valid",
  invalid: "Invalid",
  rate_limited: "Rate limited",
  unknown: "Unknown"
};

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

  return <>
    <p className="monitor-progress-summary">
      <span className="block">Invite check: <strong>{inviteCheckLabels[diagnostics?.inviteCheck ?? "unknown"] ?? "Unknown"}</strong></span>
      <span className="block">Last checked: <strong>{formattedDate ? <time dateTime={checkedAt ?? undefined}>{formattedDate}</time> : "Unavailable"}</strong></span>
      <span className="block">Consecutive failures: <strong>{diagnostics?.consecutiveFailures ?? "Unavailable"}</strong></span>
    </p>
    {repeatedPause ? <p className="monitor-progress-summary">
      Your server may be blocking new members. Please check its invite and member access settings before resuming delivery.
    </p> : null}
  </>;
}
