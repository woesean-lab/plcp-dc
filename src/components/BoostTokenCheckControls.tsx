import { LoaderCircle, ShieldCheck } from "lucide-react";
import type { BoostTokenCheck } from "../types";
import { BoostStockStatus, BoostTokenSubmissionBadge } from "./BoostStockStatus";
import { Button } from "./ui/button";

const labels: Record<BoostTokenCheck["status"], string> = {
  submitting: "Checking…",
  running: "Checking…",
  valid: "Valid",
  locked: "Locked",
  invalid: "Invalid",
  error: "Check failed",
  unknown: "Unconfirmed"
};

export function isBoostTokenCheckPending(check?: BoostTokenCheck) {
  return check?.status === "submitting" || check?.status === "running";
}

export function boostTokenCheckLabel(check?: BoostTokenCheck) {
  return check ? labels[check.status] : "Not checked";
}

export function BoostTokenCheckBadge({ check }: { check?: BoostTokenCheck }) {
  const pending = isBoostTokenCheckPending(check);
  const tone = pending ? "accent" : check?.status === "valid" ? "success"
    : ["invalid", "locked", "error"].includes(check?.status ?? "") ? "danger" : "neutral";
  const details = [
    check?.message,
    check?.checkedAt && `Checked ${new Date(check.checkedAt).toLocaleString()}`,
    check?.nitro != null && `Nitro: ${check.nitro ? "Active" : "None"}`,
    check?.nitroDays != null && `${check.nitroDays} days left`,
    check?.boostFree != null && `Free boost slots: ${check.boostFree}`,
    check?.lockType && `Verification: ${check.lockType}`
  ].filter(Boolean).join(" · ");
  return <span className="boost-token-check-status">
    <span title={details || "Salta7 token check"}>
      <BoostStockStatus tone={tone}>{pending ? <LoaderCircle className="h-3 w-3 animate-spin" aria-hidden="true" /> : <ShieldCheck className="h-3 w-3" aria-hidden="true" />}{boostTokenCheckLabel(check)}</BoostStockStatus>
    </span>
    {check?.submittedTokenPreview ? <BoostTokenSubmissionBadge preview={check.submittedTokenPreview} provider="Salta7" /> : null}
  </span>;
}

export function BoostTokenCheckSelectedButton({ count, busy, disabled, onCheck }: {
  count: number;
  busy?: boolean;
  disabled?: boolean;
  onCheck: () => void;
}) {
  return <Button type="button" size="xs" variant="secondary" disabled={busy || disabled || !count} onClick={onCheck}>
    {busy ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />}
    Check selected ({count})
  </Button>;
}
