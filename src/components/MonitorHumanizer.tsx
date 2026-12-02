import { useEffect, useId, useRef, useState } from "react";
import { Check, CircleUserRound, LoaderCircle, Package, RotateCcw, Sparkles, WandSparkles } from "lucide-react";
import toast from "react-hot-toast";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Badge } from "./ui/badge";
import { FilterDropdown } from "./ui/filter-dropdown";
import { Skeleton } from "./ui/skeleton";
import { getPublicHumanizerPackages, startPublicHumanizer, type CustomHumanizerProfile, type PublicHumanizerInput, type PublicHumanizerPackage, type PublicHumanizerState } from "../lib/public-humanizer";
import type { OrderStatusResponse } from "../types";
import "./MonitorHumanizer.css";

const fieldNames: Record<string, string> = { displayName: "Display name", bio: "Bio", pronouns: "Pronouns", avatar: "Avatar", hypesquad: "HypeSquad" };
const houses = [{ value: "none", label: "Keep current house" }, { value: "random", label: "Random house" }, { value: "bravery", label: "Bravery" }, { value: "brilliance", label: "Brilliance" }, { value: "balance", label: "Balance" }];

export function MonitorHumanizerPanel({ state, packages, loading = false, pending = false, error = "", catalogError = "", onReload, onApply }: {
  state: PublicHumanizerState; packages: PublicHumanizerPackage[]; loading?: boolean; pending?: boolean; error?: string; catalogError?: string;
  onReload: () => void; onApply: (input: PublicHumanizerInput) => void;
}) {
  const id = useId();
  const [mode, setMode] = useState<"package" | "custom">("package");
  const [packageId, setPackageId] = useState("");
  const [draft, setDraft] = useState<CustomHumanizerProfile>({ displayName: "", bio: "", pronouns: "", hypesquad: "none" });
  const selected = packages.find(item => item.id === packageId) ?? packages[0];
  const busy = pending || state.running;
  const customValid = Boolean(draft.displayName.trim() || draft.bio.trim() || draft.pronouns.trim() || draft.hypesquad !== "none");
  const job = state.job;
  const progress = job?.total ? Math.min(100, Math.round(job.completed / job.total * 100)) : 0;
  const update = (field: keyof CustomHumanizerProfile, value: string) => setDraft(current => ({ ...current, [field]: value }));
  return <section className="monitor-control-panel monitor-humanizer" aria-labelledby={`${id}-title`}>
    <header className="monitor-humanizer-heading">
      <div className="monitor-panel-heading"><span className="monitor-panel-icon"><WandSparkles className="h-5 w-5" aria-hidden="true" /></span>
        <div><p className="app-kicker">Humanizer</p><h2 id={`${id}-title`}>Make it yours.</h2></div>
      </div>
      <Badge variant={busy ? "default" : "secondary"}>{busy ? <LoaderCircle className="h-3 w-3 animate-spin" aria-hidden="true" /> : <Sparkles className="h-3 w-3" aria-hidden="true" />}{busy ? "Updating profiles" : "Profile studio"}</Badge>
    </header>
    <p className="monitor-humanizer-intro">A fresh look for the profiles behind your boosts.</p>
    <div className="monitor-humanizer-layout">
      <div className="monitor-humanizer-editor">
        <div className="stock-duration-filter monitor-humanizer-modes" role="group" aria-label="Profile source">
          <button type="button" aria-pressed={mode === "package"} className={mode === "package" ? "is-active" : ""} disabled={busy} onClick={() => setMode("package")}><Package className="h-3.5 w-3.5" aria-hidden="true" />Choose a package</button>
          <button type="button" aria-pressed={mode === "custom"} className={mode === "custom" ? "is-active" : ""} disabled={busy} onClick={() => setMode("custom")}><WandSparkles className="h-3.5 w-3.5" aria-hidden="true" />Custom profile</button>
        </div>
        {mode === "package" ? <div className="monitor-humanizer-package-area">
          {loading ? <div className="boost-humanizer-package-grid" role="status" aria-label="Loading profile packages">{[0, 1, 2, 3].map(index => <Skeleton key={index} className="h-20 rounded-xl" />)}</div>
            : packages.length ? <div className="boost-humanizer-package-grid" role="group" aria-label="Profile packages">{packages.map(item => <button type="button" key={item.id} disabled={busy} aria-pressed={item.id === selected?.id} className={item.id === selected?.id ? "is-selected" : ""} onClick={() => setPackageId(item.id)}>
              <span><Sparkles className="h-4 w-4" aria-hidden="true" /><strong>{item.name}</strong></span>
              <small>{item.fields.map(field => fieldNames[field] ?? field).join(" · ")}</small>
              {item.id === selected?.id ? <Check className="h-4 w-4" aria-hidden="true" /> : null}
            </button>)}</div> : <div className="boost-humanizer-package-empty">No packages available. Create a custom profile instead.</div>}
        </div> : <div className="monitor-humanizer-fields">
          <label className="boost-order-field"><span className="boost-order-label">Display name <small>{draft.displayName.length}/32</small></span><Input aria-label="Display name" value={draft.displayName} maxLength={32} placeholder="Your community name" disabled={busy} onChange={event => update("displayName", event.target.value)} /></label>
          <label className="boost-order-field"><span className="boost-order-label">Pronouns <small>{draft.pronouns.length}/40</small></span><Input aria-label="Pronouns" value={draft.pronouns} maxLength={40} placeholder="e.g. they/them" disabled={busy} onChange={event => update("pronouns", event.target.value)} /></label>
          <label className="boost-order-field monitor-humanizer-bio"><span className="boost-order-label">Bio <small>{draft.bio.length}/190</small></span><textarea aria-label="Bio" className="onliner-game-textarea" value={draft.bio} maxLength={190} rows={3} placeholder="A little personality goes a long way." disabled={busy} onChange={event => update("bio", event.target.value)} /></label>
          <div className="monitor-humanizer-bio"><FilterDropdown label="HypeSquad" value={draft.hypesquad} options={houses} disabled={busy} onChange={value => update("hypesquad", value)} /></div>
          <p className="monitor-humanizer-hint monitor-humanizer-bio">Leave a field blank to keep it unchanged.</p>
        </div>}
      </div>
      <aside className="monitor-humanizer-preview" aria-label={mode === "custom" ? "Profile preview" : "Package overview"}>
        <div className="monitor-humanizer-preview-banner"><span>{mode === "custom" ? "Live preview" : "Curated for you"}</span><Sparkles className="h-5 w-5" aria-hidden="true" /></div>
        <div className="monitor-humanizer-preview-content">
          <span className="monitor-humanizer-avatar" aria-hidden="true"><CircleUserRound className="h-8 w-8" /></span>
          <strong>{mode === "custom" ? draft.displayName.trim() || "Your community" : selected?.name || "Your next look"}</strong>
          <small>{mode === "custom" ? draft.pronouns.trim() || "Your profile, your style" : "Ready-made profile package"}</small>
          <div className="monitor-humanizer-preview-divider" />
          {mode === "custom" ? <><span className="app-kicker">About me</span><p>{draft.bio.trim() || "Your story starts here."}</p>{draft.hypesquad !== "none" ? <Badge>{houses.find(house => house.value === draft.hypesquad)?.label}</Badge> : null}</>
            : <><span className="app-kicker">Included in this look</span><div className="monitor-humanizer-included">{selected?.fields.map(field => <span key={field}><Check className="h-3.5 w-3.5" aria-hidden="true" />{fieldNames[field] ?? field}</span>)}</div></>}
        </div>
      </aside>
    </div>
    {job ? <div className="monitor-humanizer-progress" role="status" aria-live="polite">
      <div className="monitor-humanizer-progress-heading"><strong>{busy ? "Bringing your profiles to life" : "Your latest update"}</strong><span>{job.completed}/{job.total} profiles</span></div>
      <div className="monitor-live-progress-track" role="progressbar" aria-label="Profile update progress" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${progress}%` }} /></div>
      <div className="monitor-humanizer-result-counts"><span><i className="is-success" />{job.succeeded} updated</span>{job.partial ? <span><i className="is-partial" />{job.partial} partial</span> : null}{job.failed ? <span><i className="is-failed" />{job.failed} failed</span> : null}</div>
      {job.skippedUsername ? <p className="monitor-humanizer-hint">Username changes in the package were skipped. Other supported fields were applied.</p> : null}
    </div> : null}
    {error || (mode === "package" && catalogError) ? <div className="monitor-humanizer-error" role="alert"><p>{error || catalogError}</p>{mode === "package" && catalogError ? <Button type="button" variant="link" size="xs" disabled={busy || loading} onClick={onReload}>Reload packages</Button> : null}</div> : null}
    <footer className="monitor-humanizer-footer">
      <p>{state.reason ?? (mode === "custom" ? "Your changes apply to all profiles in this order." : "Choose a look. We’ll take care of the rest.")}</p>
      <div className="monitor-humanizer-actions">
        {job?.canRetry ? <Button type="button" variant="secondary" disabled={busy || !state.canStart} onClick={() => onApply({ retryFailed: true, jobId: job.id })}><RotateCcw className="h-4 w-4" aria-hidden="true" />Retry failed ({job.failed})</Button> : null}
        <Button type="button" disabled={busy || !state.canStart || (mode === "package" ? loading || !selected : !customValid)} onClick={() => onApply(mode === "custom" ? { mode, custom: draft, jobId: job?.id ?? "" } : { mode, packageId: selected!.id, jobId: job?.id ?? "" })}>
          {busy ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" /> : <WandSparkles className="h-4 w-4" aria-hidden="true" />}{busy ? "Updating profiles…" : "Apply to profiles"}
        </Button>
      </div>
    </footer>
  </section>;
}

export function MonitorHumanizer({ uniqid, state, onUpdate }: { uniqid: string; state: PublicHumanizerState; onUpdate: (order: OrderStatusResponse) => void }) {
  const [packages, setPackages] = useState<PublicHumanizerPackage[]>([]);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [catalogError, setCatalogError] = useState("");
  const [revision, setRevision] = useState(0);
  const inFlight = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setCatalogError("");
    void getPublicHumanizerPackages(uniqid, controller.signal).then(data => { if (!controller.signal.aborted) setPackages(data.packages); })
      .catch(err => { if (!controller.signal.aborted) setCatalogError(err instanceof Error ? err.message : "Packages could not be loaded."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [uniqid, revision]);
  async function apply(input: PublicHumanizerInput) {
    if (inFlight.current || !state.canStart) return;
    inFlight.current = true; setPending(true); setError("");
    try {
      const order = await startPublicHumanizer(uniqid, input);
      if (!mounted.current) return;
      onUpdate(order); toast.success("Your profile update has started.");
    } catch (err) { if (mounted.current) setError(err instanceof Error ? err.message : "Your profile update could not start."); }
    finally { inFlight.current = false; if (mounted.current) setPending(false); }
  }
  return <MonitorHumanizerPanel state={state} packages={packages} loading={loading} pending={pending} error={error} catalogError={catalogError} onReload={() => setRevision(value => value + 1)} onApply={input => void apply(input)} />;
}
