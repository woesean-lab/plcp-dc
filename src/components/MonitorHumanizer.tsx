import { useEffect, useId, useRef, useState } from "react";
import { Check, CircleUserRound, LoaderCircle, LogIn, Rocket, RotateCcw, ShieldCheck, Sparkles, WandSparkles, X } from "lucide-react";
import toast from "react-hot-toast";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Badge } from "./ui/badge";
import { HumanizerAvatarUpload } from "./HumanizerAvatarUpload";
import { FilterDropdown } from "./ui/filter-dropdown";
import { Skeleton } from "./ui/skeleton";
import { StatusField } from "./ui/status-field";
import { PaginatedList } from "./ListPagination";
import { BoostTokenResultRow } from "./BoostTokenResultRow";
import { BotSettingsDialog } from "./BotSettingsDialog";
import "./SettingsWorkspace.css";
import { getPublicHumanizerPackages, startPublicHumanizer, type CustomHumanizerProfile, type PublicHumanizerInput, type PublicHumanizerPackage, type PublicHumanizerState, type PublicBoostToken } from "../lib/public-humanizer";
import type { OrderStatusResponse } from "../types";
import "./MonitorHumanizer.css";

const fieldNames: Record<string, string> = { displayName: "Display name", bio: "Bio", pronouns: "Pronouns", avatar: "Avatar", hypesquad: "HypeSquad" };
const houses = [{ value: "none", label: "Keep current house" }, { value: "random", label: "Random house" }, { value: "bravery", label: "Bravery" }, { value: "brilliance", label: "Brilliance" }, { value: "balance", label: "Balance" }];
const countNames: Record<string, string> = { displayName: "names", bio: "bios", pronouns: "pronouns", avatar: "images", hypesquad: "HypeSquad option" };
const packageFieldLabel = (item: PublicHumanizerPackage, field: string) => item.counts?.[field] === undefined ? fieldNames[field] ?? field : `${item.counts[field]} ${countNames[field] ?? field}`;

function ProfileUpdateProgress({ job, running }: { job: NonNullable<PublicHumanizerState["job"]>; running: boolean }) {
  const progress = job.total ? Math.min(100, Math.round(job.completed / job.total * 100)) : 0;
  return <div className="monitor-humanizer-progress" role="status" aria-live="polite">
    <div className="monitor-humanizer-progress-heading"><strong>{running ? "Updating profiles" : "Profile update finished"}</strong><span>{job.completed}/{job.total} profiles</span></div>
    <div className="monitor-live-progress-track" role="progressbar" aria-label="Profile update progress" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${progress}%` }} /></div>
    <div className="monitor-humanizer-result-counts"><span><i className="is-success" />{job.succeeded} updated</span>{job.partial ? <span><i className="is-partial" />{job.partial} partial</span> : null}{job.failed ? <span><i className="is-failed" />{job.failed} failed</span> : null}</div>
    {job.skippedUsername ? <p className="monitor-humanizer-hint">Username changes in the package were skipped. Other supported fields were applied.</p> : null}
  </div>;
}

export function MonitorHumanizerPanel({ state, packages, tokenIndex, loading = false, pending = false, processing = pending || state.running, error = "", catalogError = "", onReload, onApply, onClose }: {
  state: PublicHumanizerState; packages: PublicHumanizerPackage[]; loading?: boolean; pending?: boolean; error?: string; catalogError?: string;
  processing?: boolean;
  tokenIndex?: number;
  onReload: () => void; onApply: (input: PublicHumanizerInput) => void;
  onClose: () => void;
}) {
  const [allMode, setAllMode] = useState<"package" | "custom-all">("package");
  const mode = tokenIndex === undefined ? allMode : "custom";
  const [packageId, setPackageId] = useState("");
  const [draft, setDraft] = useState<CustomHumanizerProfile>({ displayName: "", bio: "", pronouns: "", hypesquad: "none" });
  const selected = packages.find(item => item.id === packageId) ?? packages[0];
  const busy = pending || state.running;
  const canApply = state.canStart && (tokenIndex !== undefined || (state.canStartAll ?? state.canStart));
  const [readingAvatar, setReadingAvatar] = useState(false);
  const customValid = Boolean(draft.displayName.trim() || draft.bio.trim() || draft.pronouns.trim() || draft.hypesquad !== "none" || draft.avatar);
  const job = (state.job?.tokenIndex ?? undefined) === tokenIndex ? state.job : null;
  const update = (field: keyof CustomHumanizerProfile, value: string) => setDraft(current => ({ ...current, [field]: value }));
  if (processing) {
    const activeJob = pending && !state.running ? null : state.job;
    return <BotSettingsDialog title={pending ? "Starting profile update" : "Updating profiles"} busy={pending} onClose={onClose}>
      <div className="settings-card-body monitor-humanizer">
        <p className="settings-field-note">{pending ? "Submitting your profile update…" : "Your profiles are being updated. You can close this window; the update will continue."}</p>
        {activeJob ? <ProfileUpdateProgress job={activeJob} running={state.running} /> : <div className="monitor-humanizer-progress" role="status"><div className="monitor-humanizer-progress-heading"><strong className="inline-flex items-center gap-2"><LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />Starting profile update…</strong></div></div>}
      </div>
      <footer className="settings-card-footer"><div><Button type="button" variant="secondary" size="sm" autoFocus disabled={pending} onClick={onClose}>Close</Button></div></footer>
    </BotSettingsDialog>;
  }
  return <BotSettingsDialog title={tokenIndex === undefined ? "Humanize all" : `Custom humanize · Token ${String(tokenIndex + 1).padStart(2, "0")}`} busy={pending} onClose={onClose}>
    <div className="settings-card-body monitor-humanizer">
    <p className="settings-field-note monitor-humanizer-intro">{mode === "package" ? "Apply one ready-made look to every profile in your order." : mode === "custom-all" ? "Create one custom profile for every token in your order." : "Make this profile your own. Your other profiles stay as they are."}</p>
    {tokenIndex === undefined ? <div className="stock-duration-filter monitor-humanizer-modes" role="group" aria-label="Humanize all mode"><button type="button" className={mode === "package" ? "is-active" : ""} aria-pressed={mode === "package"} disabled={busy || readingAvatar} onClick={() => setAllMode("package")}>Choose pack</button><button type="button" className={mode === "custom-all" ? "is-active" : ""} aria-pressed={mode === "custom-all"} disabled={busy || readingAvatar} onClick={() => setAllMode("custom-all")}>Custom all</button></div> : null}
    <div className={`monitor-humanizer-layout${mode === "package" ? " is-package" : ""}`}>
    <div className="monitor-humanizer-editor">
        {mode === "package" ? <div className="monitor-humanizer-package-area">
          {loading ? <div className="boost-humanizer-package-grid" role="status" aria-label="Loading profile packages">{[0, 1, 2, 3].map(index => <Skeleton key={index} className="h-20 rounded-xl" />)}</div>
            : packages.length ? <div className="boost-humanizer-package-grid" role="group" aria-label="Profile packages">{packages.map(item => <button type="button" key={item.id} disabled={busy} aria-pressed={item.id === selected?.id} className={item.id === selected?.id ? "is-selected" : ""} onClick={() => setPackageId(item.id)}>
              <span><Sparkles className="h-4 w-4" aria-hidden="true" /><strong>{item.name}</strong></span>
              <small>{item.fields.map(field => packageFieldLabel(item, field)).join(" · ")}</small>
              {item.id === selected?.id ? <Check className="h-4 w-4" aria-hidden="true" /> : null}
            </button>)}</div> : <div className="boost-humanizer-package-empty">No packages available.</div>}
        </div> : <div className="settings-field-grid monitor-humanizer-fields">
          <label className="settings-field"><span className="field-label">Display name <small>{draft.displayName.length}/32</small></span><Input aria-label="Display name" value={draft.displayName} maxLength={32} placeholder="Your community name" disabled={busy} onChange={event => update("displayName", event.target.value)} /></label>
          <label className="settings-field"><span className="field-label">Pronouns <small>{draft.pronouns.length}/40</small></span><Input aria-label="Pronouns" value={draft.pronouns} maxLength={40} placeholder="e.g. they/them" disabled={busy} onChange={event => update("pronouns", event.target.value)} /></label>
          <label className="settings-field monitor-humanizer-bio"><span className="field-label">Bio <small>{draft.bio.length}/190</small></span><textarea aria-label="Bio" className="onliner-game-textarea" value={draft.bio} maxLength={190} rows={3} placeholder="A little personality goes a long way." disabled={busy} onChange={event => update("bio", event.target.value)} /></label>
          <div className="settings-field monitor-humanizer-bio"><FilterDropdown label="HypeSquad" value={draft.hypesquad} options={houses} portal disabled={busy} onChange={value => update("hypesquad", value)} /></div>
          <HumanizerAvatarUpload value={draft.avatar} disabled={busy} inputLabel={tokenIndex === undefined ? "Avatar for all tokens" : `Avatar for token ${tokenIndex + 1}`} onChange={value => update("avatar", value)} onReading={setReadingAvatar} />
          <p className="monitor-humanizer-hint monitor-humanizer-bio">Leave a field blank to keep it unchanged.</p>
        </div>}
      </div>
    {mode !== "package" ? <aside className="monitor-humanizer-preview" aria-label="Profile preview">
      <div className="monitor-humanizer-preview-banner"><span>Live preview</span><Sparkles className="h-5 w-5" aria-hidden="true" /></div>
      <div className="monitor-humanizer-preview-content">
        <span className="monitor-humanizer-avatar">{draft.avatar ? <img src={draft.avatar} alt="Profile avatar preview" /> : <CircleUserRound className="h-8 w-8" aria-hidden="true" />}</span>
        <strong>{draft.displayName.trim() || "Your community"}</strong>
        <small>{draft.pronouns.trim() || "Your profile, your style"}</small>
        <div className="monitor-humanizer-preview-divider" />
        <span className="app-kicker">About me</span><p>{draft.bio.trim() || "Your story starts here."}</p>
        {draft.hypesquad !== "none" ? <Badge>{houses.find(house => house.value === draft.hypesquad)?.label}</Badge> : null}
      </div>
    </aside> : null}
    </div>
    {error || (mode === "package" && catalogError) ? <div className="monitor-humanizer-error" role="alert"><p>{error || catalogError}</p>{mode === "package" && catalogError ? <Button type="button" variant="link" size="xs" disabled={busy || loading} onClick={onReload}>Reload packages</Button> : null}</div> : null}
    <p className="settings-field-note">{state.reason ?? (mode === "custom" ? `Changes apply only to token ${tokenIndex! + 1}.` : mode === "custom-all" ? "These profile fields and avatar apply to every token in this order." : "Choose a look. We’ll take care of the rest.")}</p>
    </div>
    <footer className="settings-card-footer"><div>
        <Button type="button" variant="secondary" size="sm" autoFocus disabled={pending} onClick={onClose}>Cancel</Button>
        {job?.canRetry ? <Button type="button" variant="secondary" size="sm" disabled={busy || !state.canStart} onClick={() => onApply({ retryFailed: true, jobId: job.id })}><RotateCcw className="h-4 w-4" aria-hidden="true" />Retry failed ({job.failed})</Button> : null}
        <Button type="button" size="sm" disabled={busy || readingAvatar || !canApply || (mode === "package" ? loading || !selected : !customValid)} onClick={() => onApply(mode === "custom" ? { mode, custom: draft, tokenIndex: tokenIndex!, jobId: state.job?.id ?? "" } : mode === "custom-all" ? { mode, custom: draft, jobId: state.job?.id ?? "" } : { mode, packageId: selected!.id, jobId: state.job?.id ?? "" })}>
          {busy ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" /> : <WandSparkles className="h-4 w-4" aria-hidden="true" />}{busy ? "Updating profiles…" : mode === "package" ? "Humanize all" : mode === "custom-all" ? "Apply to all tokens" : "Apply to this token"}
        </Button>
    </div></footer>
  </BotSettingsDialog>;
}

export function MonitorHumanizerTokens({ state, tokens, packages, loading = false, pending = false, error = "", catalogError = "", onLoadPackages, onApply }: {
  state: PublicHumanizerState; tokens: PublicBoostToken[]; packages: PublicHumanizerPackage[]; loading?: boolean; pending?: boolean;
  error?: string; catalogError?: string; onLoadPackages: () => void; onApply: (input: PublicHumanizerInput) => void;
}) {
  const [modalTarget, setModalTarget] = useState<"all" | number | null>(null);
  const activeUpdate = useRef<{ previousId: string | null; id: string | null } | null>(null);
  const id = useId();
  const busy = pending || state.running;
  const canStartAll = state.canStartAll ?? state.canStart;
  const tokenUsed = (index: number) => tokens.find(row => row.index === index)?.humanizerState === "success";
  function submit(input: PublicHumanizerInput) {
    if (busy || activeUpdate.current || !state.canStart) return;
    if ("mode" in input && (input.mode === "custom" ? tokenUsed(input.tokenIndex) : !canStartAll)) return;
    if ("retryFailed" in input && !state.job?.canRetry) return;
    activeUpdate.current = { previousId: state.job?.id ?? null, id: null };
    if (modalTarget === null) setModalTarget("mode" in input && input.mode === "custom" ? input.tokenIndex : state.job?.tokenIndex ?? "all");
    onApply(input);
  }
  useEffect(() => {
    if (error && !pending && !state.running) { activeUpdate.current = null; return; }
    const job = state.job;
    if (!job) return;
    if (!activeUpdate.current && modalTarget !== null && state.running) activeUpdate.current = { previousId: job.id, id: job.id };
    const active = activeUpdate.current;
    if (!active) return;
    if (!active.id && (state.running || job.id !== active.previousId)) active.id = job.id;
    if (active.id !== job.id || pending || state.running || !["completed", "failed", "cancelled", "stopped"].includes(job.status)) return;
    activeUpdate.current = null;
    setModalTarget(null);
    const counts = [`${job.succeeded} updated`, ...(job.partial ? [`${job.partial} partial`] : []), ...(job.failed ? [`${job.failed} failed`] : [])].join(" · ");
    const failed = job.failed > 0 || job.partial > 0 || job.status !== "completed";
    (failed ? toast.error : toast.success)(`Profile update ${failed ? "finished with issues" : "complete"} · ${counts}`, { id: `profile-update:${job.id}` });
  }, [state.job, state.running, pending, error, modalTarget]);
  const processing = busy || Boolean(!error && state.job && activeUpdate.current && (activeUpdate.current.id === state.job.id || activeUpdate.current.previousId !== state.job.id));
  return <section className="monitor-token-panel monitor-humanizer-tokens" aria-labelledby={`${id}-heading`}>
    <header className="monitor-token-heading">
      <div><p className="app-kicker">Token results</p><h2 id={`${id}-heading`}>Per-token boost log</h2></div>
      <div className="public-secure-mark max-w-full flex-wrap gap-2">
        {state.job?.canRetry ? <Button type="button" variant="secondary" size="xs" disabled={busy} onClick={() => submit({ retryFailed: true, jobId: state.job!.id })}><RotateCcw className="h-3.5 w-3.5" />Retry failed ({state.job.failed})</Button> : null}
        {state.available ? <Button className="member-log-action-button" type="button" variant="secondary" size="xs" aria-haspopup="dialog" aria-expanded={modalTarget === "all"} disabled={busy || !canStartAll} title={!canStartAll ? state.reason ?? "Some profiles have already been humanized. Use an unused profile or Retry failed." : undefined} onClick={() => { if (busy || !canStartAll) return; setModalTarget(current => current === "all" ? null : "all"); onLoadPackages(); }}><Sparkles className="h-3.5 w-3.5" aria-hidden="true" />Humanize all</Button> : null}
        <span className="inline-flex items-center gap-1 whitespace-nowrap"><ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />{tokens.filter(row => row.boostStatus === "boosted").length}/{tokens.length} completed</span>
      </div>
    </header>
    {modalTarget !== null ? <MonitorHumanizerPanel key={modalTarget} tokenIndex={typeof modalTarget === "number" ? modalTarget : undefined} state={typeof modalTarget === "number" && tokenUsed(modalTarget) ? { ...state, canStart: false, reason: "This profile has already been humanized." } : state} packages={packages} loading={loading} pending={pending} processing={processing} error={error} catalogError={catalogError} onReload={onLoadPackages} onApply={submit} onClose={() => setModalTarget(null)} /> : null}
    {modalTarget === null && error ? <p className="monitor-humanizer-error" role="alert">{error}</p> : null}
    <div className="public-token-results-list">
      {tokens.length ? <PaginatedList items={tokens} label="Token result pages">{pageItems => <>{pageItems.map(row => {
        const open = modalTarget === row.index;
        const hState = row.humanizerState;
        const customDisabled = busy || !state.canStart || tokenUsed(row.index);
        const toggle = () => { if (!customDisabled) setModalTarget(current => current === row.index ? null : row.index); };
        return <div key={row.index}>
          <BoostTokenResultRow replacementKey="" state={row.boostStatus === "boosted" ? "success" : ["failed", "blocked"].includes(row.boostStatus) ? "error" : "pending"}>
            <span className="public-token-result-index">{String(row.index + 1).padStart(2, "0")}</span>
            <span className="public-token-result-main"><strong>***</strong><small>Provider: ***</small></span>
            <span className="monitor-token-statuses">
              {hState ? <StatusField label="Humanizer" state={hState} value={hState === "success" ? "Humanized" : hState === "running" ? "Humanizing" : hState === "partial" ? "Partial" : hState === "failed" ? "Failed" : "Waiting"} icon={<Sparkles aria-hidden="true" />} /> : null}
              <StatusField label="Join" state={row.joinStatus} value={row.joinStatus} icon={<LogIn aria-hidden="true" />} />
              <StatusField label="Boost" state={row.boostStatus} value={row.boostStatus} icon={<Rocket aria-hidden="true" />} />
              <span className="public-token-result-slots">{row.slots > 0 ? `+${row.slots}` : "-"}</span>
              <span className="monitor-token-custom-control" onClick={toggle} data-disabled={customDisabled}>
                <span>Custom humanize</span><span className="community-member-row-actions"><Button type="button" variant="accentGhost" size="icon-sm" aria-label={`Custom humanize token ${row.index + 1}`} title={tokenUsed(row.index) ? "This profile has already been humanized." : "Custom humanize"} aria-haspopup="dialog" aria-expanded={open} disabled={customDisabled}>{open ? <X className="h-4 w-4" /> : <WandSparkles className="h-4 w-4" />}</Button></span>
              </span>
            </span>
          </BoostTokenResultRow>
        </div>;
      })}</>}</PaginatedList> : <p className="public-token-results-empty">Waiting for token results.</p>}
    </div>
  </section>;
}

export function MonitorHumanizer({ uniqid, state, tokens, onUpdate }: { uniqid: string; state: PublicHumanizerState; tokens: PublicBoostToken[]; onUpdate: (order: OrderStatusResponse) => void }) {
  const [packages, setPackages] = useState<PublicHumanizerPackage[]>([]);
  const [loading, setLoading] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [catalogError, setCatalogError] = useState("");
  const inFlight = useRef(false);
  const catalogInFlight = useRef(false);
  const controller = useRef<AbortController | null>(null);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; controller.current?.abort(); }; }, []);
  async function loadPackages() {
    if (catalogInFlight.current) return;
    catalogInFlight.current = true;
    controller.current = new AbortController();
    setLoading(true); setCatalogError("");
    try { const data = await getPublicHumanizerPackages(uniqid, controller.current.signal); if (mounted.current) setPackages(data.packages); }
    catch (err) { if (mounted.current) setCatalogError(err instanceof Error ? err.message : "Packages could not be loaded."); }
    finally { catalogInFlight.current = false; if (mounted.current) setLoading(false); }
  }
  async function apply(input: PublicHumanizerInput) {
    if (inFlight.current || !state.canStart) return;
    inFlight.current = true; setPending(true); setError("");
    try {
      const order = await startPublicHumanizer(uniqid, input);
      if (!mounted.current) return;
      onUpdate(order);
    } catch (err) { if (mounted.current) setError(err instanceof Error ? err.message : "Your profile update could not start."); }
    finally { inFlight.current = false; if (mounted.current) setPending(false); }
  }
  return <MonitorHumanizerTokens key={uniqid} state={state} tokens={tokens} packages={packages} loading={loading} pending={pending} error={error} catalogError={catalogError} onLoadPackages={() => void loadPackages()} onApply={input => void apply(input)} />;
}
