import { useId, useRef, useState, type FormEvent } from "react";
import { Link2, LoaderCircle, TriangleAlert } from "lucide-react";
import { BotSettingsDialog } from "./BotSettingsDialog";
import { CommunityJoinFailureDetails } from "./CommunityJoinFailureDetails";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import type { CommunityJoinFailureDiagnostics } from "../types";

export const COMMUNITY_INVALID_INVITE_TITLE = "Discord invite could not be found";
export const COMMUNITY_INVALID_INVITE_MESSAGE = "Delivery is paused. Enter a new invite for this Discord server to continue.";

export function isCommunityInviteMissing(order?: { status?: string | null; waitingCode?: string | null } | null) {
  return order?.waitingCode === "discord_invite_not_found"
    && ["PAUSED", "WAITING", "RECOVERING"].includes(String(order.status ?? "").toUpperCase());
}

export function CommunityInvalidInviteNotice({ variant = "monitor", onSubmit, disabled = false, joinFailureDiagnostics }: {
  variant?: "monitor" | "admin";
  onSubmit: (invite: string) => Promise<void>;
  disabled?: boolean;
  joinFailureDiagnostics?: CommunityJoinFailureDiagnostics | null;
}) {
  const [open, setOpen] = useState(false);
  const [invite, setInvite] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  const formId = useId();
  const hintId = `${formId}-hint`;
  const errorId = `${formId}-error`;
  const admin = variant === "admin";

  function close() {
    if (pending.current) return;
    setOpen(false);
    setInvite("");
    setError("");
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = invite.trim();
    if (!value || disabled || pending.current) return;
    pending.current = true;
    setSaving(true);
    setError("");
    try {
      await onSubmit(value);
      setOpen(false);
      setInvite("");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not update the Discord invite. Try again.");
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  return <>
    <section className={admin ? "lookup-invites-warning" : "monitor-restart-warning"} role="alert">
      <span className={admin ? "lookup-invites-warning-icon" : "monitor-warning-icon"} aria-hidden="true">
        <TriangleAlert className={admin ? "h-4 w-4" : "h-5 w-5"} />
      </span>
      <div>
        {admin ? <><strong>{COMMUNITY_INVALID_INVITE_TITLE}</strong><span>{COMMUNITY_INVALID_INVITE_MESSAGE}</span></>
          : <><h2>{COMMUNITY_INVALID_INVITE_TITLE}</h2><p>{COMMUNITY_INVALID_INVITE_MESSAGE}</p></>}
        <CommunityJoinFailureDetails diagnostics={joinFailureDiagnostics} />
      </div>
      <Button type="button" variant="destructive" size={admin ? "sm" : "default"} disabled={disabled || saving} onClick={() => setOpen(true)}>
        <Link2 className="h-4 w-4" aria-hidden="true" />Enter new invite
      </Button>
    </section>
    {open ? <BotSettingsDialog title="Replace Discord invite" busy={saving} onClose={close}>
      <form id={formId} className="settings-card-body" onSubmit={save} aria-busy={saving}>
        <label className="settings-field">
          <span className="field-label">New Discord invite</span>
          <Input value={invite} onChange={event => { setInvite(event.target.value); setError(""); }} placeholder="https://discord.gg/…"
            maxLength={256} autoComplete="off" autoCapitalize="none" spellCheck={false} autoFocus required disabled={saving || disabled}
            aria-invalid={error ? true : undefined} aria-describedby={error ? `${hintId} ${errorId}` : hintId} />
        </label>
        <p id={hintId} className="settings-field-note">Use a link or invite code for this server.</p>
        {error ? <div id={errorId} className="settings-load-error" role="alert">{error}</div> : null}
      </form>
      <footer className="settings-card-footer"><div>
        <Button type="button" variant="secondary" size="sm" disabled={saving} onClick={close}>Cancel</Button>
        <Button type="submit" form={formId} size="sm" disabled={saving || disabled || !invite.trim()}>
          {saving ? <><LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />Checking invite…</> : "Save invite and resume"}
        </Button>
      </div></footer>
    </BotSettingsDialog> : null}
  </>;
}
