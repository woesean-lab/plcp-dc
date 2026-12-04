import { useEffect, useId, useRef, useState } from "react";
import { Input } from "./ui/input";
import { Button } from "./ui/button";
import { DIRECT_JOIN_MAX_WORKERS, directJoinConcurrency, parseDirectJoinConcurrency } from "../../shared/community-direct-concurrency.mjs";

export function DirectJoinConcurrencyControl({ value, disabled = false, onSave }: {
  value?: number;
  disabled?: boolean;
  onSave: (workers: number) => Promise<void>;
}) {
  const id = useId();
  const saved = directJoinConcurrency(value);
  const [draft, setDraft] = useState(String(saved));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const dirty = useRef(false), busy = useRef(false);
  useEffect(() => { if (!dirty.current) setDraft(String(saved)); }, [saved]);
  async function apply() {
    if (busy.current || disabled) return;
    const workers = draft.trim() ? parseDirectJoinConcurrency(Number(draft)) : null;
    if (workers === null) { setError("Choose from 1 to 5 join threads."); return; }
    busy.current = true; setPending(true); setError("");
    try { await onSave(workers); dirty.current = false; }
    catch (failure) { setError(failure instanceof Error ? failure.message : "Join threads could not be updated."); }
    finally { busy.current = false; setPending(false); }
  }
  return <div className="settings-field">
    <label className="field-label" htmlFor={id}>Threads · {saved} parallel jobs</label>
    <div className="lookup-delay-actions"><Input id={id} type="number" min={1} max={DIRECT_JOIN_MAX_WORKERS} step={1} value={draft}
      disabled={disabled || pending} aria-describedby={`${id}-hint`} aria-invalid={Boolean(error)} onChange={event => { dirty.current = true; setDraft(event.target.value); setError(""); }} />
      <Button type="button" variant="secondary" size="sm" disabled={disabled || pending} onClick={() => void apply()}>{pending ? "Updating..." : "Apply threads"}</Button></div>
    <small id={`${id}-hint`} className="app-copy">Up to 5 members at once. The next job starts when a thread becomes available.</small>
    {error ? <p role="alert" className="app-copy">{error}</p> : null}
  </div>;
}
