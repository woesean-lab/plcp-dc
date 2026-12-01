import toast from "react-hot-toast";
import { useEffect, useId, useRef, useState } from "react";
import { Check, LoaderCircle, Users } from "lucide-react";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { getBoostConcurrencySettings, saveBoostConcurrencySettings, type BoostConcurrencySettings as ConcurrencySettings } from "../lib/integration";

export default function BoostConcurrencySettings({ preview = false }: { preview?: boolean }) {
  const id = useId();
  const [saved, setSaved] = useState<ConcurrencySettings | null>(preview ? { boosts: 4 } : null);
  const [draft, setDraft] = useState("4");
  const [loading, setLoading] = useState(!preview);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const mounted = useRef(false);
  const pending = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  async function load() {
    setLoading(true); setError("");
    try {
      const value = preview ? { boosts: 4 } : await getBoostConcurrencySettings();
      if (!mounted.current) return;
      setSaved(value); setDraft(String(value.boosts));
    } catch (err) { if (mounted.current) setError(err instanceof Error ? err.message : "Could not load boost concurrency."); }
    finally { if (mounted.current) setLoading(false); }
  }
  useEffect(() => { if (!preview) void load(); }, [preview]);
  const boosts = Number(draft);
  const valid = draft.trim() !== "" && Number.isInteger(boosts) && boosts >= 1 && boosts <= 15;
  const dirty = Boolean(saved && boosts !== saved.boosts);
  async function save() {
    if (!valid || !saved || !dirty || pending.current) return;
    pending.current = true; setSaving(true); setError("");
    try {
      const value = preview ? { boosts } : await saveBoostConcurrencySettings({ boosts });
      if (mounted.current) { setSaved(value); setDraft(String(value.boosts)); toast.success("Boost concurrency saved."); }
    } catch (err) { if (mounted.current) setError(err instanceof Error ? err.message : "Could not save boost concurrency."); }
    finally { pending.current = false; if (mounted.current) setSaving(false); }
  }
  return <section className="app-panel settings-card" aria-labelledby={`${id}-title`} aria-busy={loading || saving}>
    <header className="settings-card-heading"><span className="monitor-panel-icon" aria-hidden="true"><Users className="h-4 w-4" /></span>
      <div className="settings-card-title"><span className="app-kicker">Boost delivery</span><h3 id={`${id}-title`}>Boost concurrency</h3></div>
      <Badge variant="secondary">{loading ? "Loading…" : "Account limit"}</Badge>
    </header>
    <form className="settings-connection-form" aria-label="Boost concurrency settings" onSubmit={event => { event.preventDefault(); void save(); }}>
      <div className="settings-card-body">
        <label className="settings-field"><span className="field-label">Concurrent accounts</span>
          <Input type="number" min={1} max={15} step={1} required disabled={loading || saving || !saved} value={draft} onChange={event => setDraft(event.target.value)} />
        </label>
        <p className="settings-field-note">Used by new Boost orders. Small orders use fewer accounts. Maximum 15.</p>
        {error ? <p className="text-xs text-[var(--app-danger)]" role="alert">{error}</p> : null}
      </div>
      <footer className="settings-card-footer"><div>
        <Button type="submit" size="sm" disabled={loading || saving || !valid || !dirty}>{saving ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}{saving ? "Saving…" : "Save concurrency"}</Button>
        {error && !saved ? <Button type="button" size="sm" variant="secondary" disabled={loading} onClick={() => void load()}>Retry</Button> : null}
        {dirty ? <Button type="button" size="sm" variant="ghost" disabled={saving || loading} onClick={() => { if (saved) setDraft(String(saved.boosts)); }}>Reset</Button> : null}
      </div></footer>
    </form>
  </section>;
}
