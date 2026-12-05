import { useRef, useState } from "react";
import { LoaderCircle, UserRound, Users } from "lucide-react";
import { DIRECT_JOIN_MAX_WORKERS, directJoinConcurrency, parseDirectJoinConcurrency } from "../../shared/community-direct-concurrency.mjs";

export function JoinThreadOptions({ value, disabled = false, pending = null, creation = false, onChange }: {
  value?: number;
  disabled?: boolean;
  pending?: number | null;
  creation?: boolean;
  onChange: (threads: number) => void;
}) {
  const selected = pending ?? directJoinConcurrency(value);
  return <div className={`${creation ? "community-speed-profile-options" : "monitor-speed-profile-options"} join-thread-options`} role="group" aria-label="Join threads" aria-busy={pending !== null}>
    {Array.from({ length: DIRECT_JOIN_MAX_WORKERS }, (_, index) => index + 1).map(threads => <button key={threads} type="button"
      className={selected === threads ? "is-selected" : ""} aria-pressed={selected === threads} aria-label={`${threads} join ${threads === 1 ? "thread" : "threads"}`}
      disabled={disabled || pending !== null} onClick={() => onChange(threads)}>
      {pending === threads ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" /> : threads === 1 ? <UserRound className="h-4 w-4" aria-hidden="true" /> : <Users className="h-4 w-4" aria-hidden="true" />}
      <span className={creation ? "community-speed-option-copy" : undefined}><strong>{threads} {threads === 1 ? "thread" : "threads"}</strong><small>{threads === 1 ? "Sequential joins" : "Parallel joins"}</small></span>
    </button>)}
  </div>;
}

export function DirectJoinConcurrencyControl({ value, disabled = false, onSave }: {
  value?: number;
  disabled?: boolean;
  onSave: (workers: number) => Promise<void>;
}) {
  const saved = directJoinConcurrency(value);
  const [pending, setPending] = useState<number | null>(null);
  const [error, setError] = useState("");
  const busy = useRef(false);
  async function apply(threads: number) {
    if (busy.current || disabled || threads === saved || parseDirectJoinConcurrency(threads) === null) return;
    busy.current = true; setPending(threads); setError("");
    try { await onSave(threads); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "Join threads could not be updated."); }
    finally { busy.current = false; setPending(null); }
  }
  return <div className="join-thread-control">
    <JoinThreadOptions value={saved} pending={pending} disabled={disabled} onChange={threads => void apply(threads)} />
    <span className="sr-only" role="status">{pending === null ? "" : `Saving ${pending} join threads`}</span>
    {error ? <p role="alert" className="service-selector-copy text-[var(--app-danger)]">{error}</p> : null}
  </div>;
}
