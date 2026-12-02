import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, CircleUserRound, LoaderCircle, LogIn, Rocket, RotateCcw, ShieldCheck, Sparkles, Upload, WandSparkles, X } from "lucide-react";
import toast from "react-hot-toast";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Badge } from "./ui/badge";
import { FilterDropdown } from "./ui/filter-dropdown";
import { Skeleton } from "./ui/skeleton";
import { StatusField } from "./ui/status-field";
import { PaginatedList } from "./ListPagination";
import { BoostTokenResultRow } from "./BoostTokenResultRow";
import { getPublicHumanizerPackages, startPublicHumanizer, type CustomHumanizerProfile, type PublicHumanizerInput, type PublicHumanizerPackage, type PublicHumanizerState, type PublicBoostToken } from "../lib/public-humanizer";
import type { OrderStatusResponse } from "../types";
import "./MonitorHumanizer.css";

const fieldNames: Record<string, string> = { displayName: "Display name", bio: "Bio", pronouns: "Pronouns", avatar: "Avatar", hypesquad: "HypeSquad" };
const houses = [{ value: "none", label: "Keep current house" }, { value: "random", label: "Random house" }, { value: "bravery", label: "Bravery" }, { value: "brilliance", label: "Brilliance" }, { value: "balance", label: "Balance" }];
const countNames: Record<string, string> = { displayName: "names", bio: "bios", pronouns: "pronouns", avatar: "images", hypesquad: "HypeSquad option" };
const packageFieldLabel = (item: PublicHumanizerPackage, field: string) => item.counts?.[field] === undefined ? fieldNames[field] ?? field : `${item.counts[field]} ${countNames[field] ?? field}`;

export function MonitorHumanizerPanel({ state, packages, tokenIndex, loading = false, pending = false, error = "", catalogError = "", onReload, onApply, onClose }: {
  state: PublicHumanizerState; packages: PublicHumanizerPackage[]; loading?: boolean; pending?: boolean; error?: string; catalogError?: string;
  tokenIndex?: number;
  onReload: () => void; onApply: (input: PublicHumanizerInput) => void;
  onClose: () => void;
}) {
  const id = useId();
  const [allMode, setAllMode] = useState<"package" | "custom-all">("package");
  const mode = tokenIndex === undefined ? allMode : "custom";
  const isCustom = mode !== "package";
  const [packageId, setPackageId] = useState("");
  const [draft, setDraft] = useState<CustomHumanizerProfile>({ displayName: "", bio: "", pronouns: "", hypesquad: "none" });
  const selected = packages.find(item => item.id === packageId) ?? packages[0];
  const busy = pending || state.running;
  const [avatarError, setAvatarError] = useState("");
  const [readingAvatar, setReadingAvatar] = useState(false);
  const [avatarName, setAvatarName] = useState("");
  const avatarInput = useRef<HTMLInputElement>(null);
  const avatarReader = useRef<FileReader | null>(null);
  useEffect(() => () => avatarReader.current?.abort(), []);
  const customValid = Boolean(draft.displayName.trim() || draft.bio.trim() || draft.pronouns.trim() || draft.hypesquad !== "none" || draft.avatar);
  const job = (state.job?.tokenIndex ?? undefined) === tokenIndex ? state.job : null;
  const progress = job?.total ? Math.min(100, Math.round(job.completed / job.total * 100)) : 0;
  const update = (field: keyof CustomHumanizerProfile, value: string) => setDraft(current => ({ ...current, [field]: value }));
  function chooseAvatar(file?: File) {
    if (!file) return;
    setAvatarError("");
    if (!["image/png", "image/jpeg", "image/webp", "image/gif"].includes(file.type) || file.size > 1024 * 1024 || !file.size) { setAvatarError("Choose a PNG, JPG, WEBP or GIF image up to 1 MB."); return; }
    avatarReader.current?.abort();
    const reader = new FileReader(); avatarReader.current = reader; setReadingAvatar(true);
    reader.onload = () => { update("avatar", String(reader.result)); setAvatarName(file.name); setReadingAvatar(false); };
    reader.onerror = () => { setAvatarError("This image could not be read. Choose another file."); setReadingAvatar(false); };
    reader.readAsDataURL(file);
  }
  return <section className="monitor-humanizer" aria-labelledby={`${id}-title`}>
    <header className="monitor-humanizer-heading">
      <div className="monitor-panel-heading"><span className="monitor-panel-icon"><WandSparkles className="h-5 w-5" aria-hidden="true" /></span>
        <div><p className="app-kicker">{tokenIndex === undefined ? "Humanize all" : `Token ${String(tokenIndex + 1).padStart(2, "0")}`}</p><h2 id={`${id}-title`}>{mode === "package" ? "Choose a package" : mode === "custom-all" ? "Custom all" : "Custom humanize"}</h2></div>
      </div>
      <div className="monitor-humanizer-heading-actions"><Badge variant={busy ? "default" : "secondary"}>{busy ? <LoaderCircle className="h-3 w-3 animate-spin" aria-hidden="true" /> : <Sparkles className="h-3 w-3" aria-hidden="true" />}{busy ? "Updating profiles" : "Profile studio"}</Badge><span className="community-member-row-actions"><Button type="button" variant="ghost" size="icon-sm" aria-label="Close profile studio" autoFocus disabled={pending} onClick={onClose}><X className="h-4 w-4" /></Button></span></div>
    </header>
    <p className="monitor-humanizer-intro">{mode === "package" ? "Apply one ready-made look to every profile in your order." : mode === "custom-all" ? "Create one custom profile for every token in your order." : "Make this profile your own. Your other profiles stay as they are."}</p>
    {tokenIndex === undefined ? <div className="stock-duration-filter monitor-humanizer-modes" role="group" aria-label="Humanize all mode"><button type="button" className={mode === "package" ? "is-active" : ""} aria-pressed={mode === "package"} disabled={busy} onClick={() => setAllMode("package")}>Choose pack</button><button type="button" className={mode === "custom-all" ? "is-active" : ""} aria-pressed={mode === "custom-all"} disabled={busy} onClick={() => setAllMode("custom-all")}>Custom all</button></div> : null}
    <div className="monitor-humanizer-layout">
      <div className="monitor-humanizer-editor">
        {mode === "package" ? <div className="monitor-humanizer-package-area">
          {loading ? <div className="boost-humanizer-package-grid" role="status" aria-label="Loading profile packages">{[0, 1, 2, 3].map(index => <Skeleton key={index} className="h-20 rounded-xl" />)}</div>
            : packages.length ? <div className="boost-humanizer-package-grid" role="group" aria-label="Profile packages">{packages.map(item => <button type="button" key={item.id} disabled={busy} aria-pressed={item.id === selected?.id} className={item.id === selected?.id ? "is-selected" : ""} onClick={() => setPackageId(item.id)}>
              <span><Sparkles className="h-4 w-4" aria-hidden="true" /><strong>{item.name}</strong></span>
              <small>{item.fields.map(field => packageFieldLabel(item, field)).join(" · ")}</small>
              {item.id === selected?.id ? <Check className="h-4 w-4" aria-hidden="true" /> : null}
            </button>)}</div> : <div className="boost-humanizer-package-empty">No packages available.</div>}
        </div> : <div className="monitor-humanizer-fields">
          <label className="boost-order-field"><span className="boost-order-label">Display name <small>{draft.displayName.length}/32</small></span><Input aria-label="Display name" value={draft.displayName} maxLength={32} placeholder="Your community name" disabled={busy} onChange={event => update("displayName", event.target.value)} /></label>
          <label className="boost-order-field"><span className="boost-order-label">Pronouns <small>{draft.pronouns.length}/40</small></span><Input aria-label="Pronouns" value={draft.pronouns} maxLength={40} placeholder="e.g. they/them" disabled={busy} onChange={event => update("pronouns", event.target.value)} /></label>
          <label className="boost-order-field monitor-humanizer-bio"><span className="boost-order-label">Bio <small>{draft.bio.length}/190</small></span><textarea aria-label="Bio" className="onliner-game-textarea" value={draft.bio} maxLength={190} rows={3} placeholder="A little personality goes a long way." disabled={busy} onChange={event => update("bio", event.target.value)} /></label>
          <div className="monitor-humanizer-bio"><FilterDropdown label="HypeSquad" value={draft.hypesquad} options={houses} portal disabled={busy} onChange={value => update("hypesquad", value)} /></div>
          <div className="monitor-humanizer-upload monitor-humanizer-bio">
            <span className="boost-order-label">Profile avatar</span>
            <input ref={avatarInput} type="file" accept="image/png,image/jpeg,image/webp,image/gif" aria-label={tokenIndex === undefined ? "Avatar for all tokens" : `Avatar for token ${tokenIndex + 1}`} hidden onChange={event => { chooseAvatar(event.target.files?.[0]); event.target.value = ""; }} />
            <div className="monitor-humanizer-upload-controls"><Button type="button" variant="secondary" size="sm" disabled={busy || readingAvatar} onClick={() => avatarInput.current?.click()}>{readingAvatar ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}{draft.avatar ? "Change avatar" : "Upload avatar"}</Button>
              {draft.avatar ? <Button type="button" variant="ghost" size="sm" disabled={busy || readingAvatar} onClick={() => { update("avatar", ""); setAvatarName(""); setAvatarError(""); }}>Remove</Button> : null}
              <small>{avatarName || "PNG, JPG, WEBP or GIF · Up to 1 MB"}</small></div>
            {avatarError ? <p className="monitor-humanizer-error" role="alert">{avatarError}</p> : null}
          </div>
          <p className="monitor-humanizer-hint monitor-humanizer-bio">Leave a field blank to keep it unchanged.</p>
        </div>}
      </div>
      <aside className="monitor-humanizer-preview" aria-label={isCustom ? "Profile preview" : "Package overview"}>
        <div className="monitor-humanizer-preview-banner"><span>{isCustom ? "Live preview" : "Curated for you"}</span><Sparkles className="h-5 w-5" aria-hidden="true" /></div>
        <div className="monitor-humanizer-preview-content">
          <span className="monitor-humanizer-avatar">{isCustom && draft.avatar ? <img src={draft.avatar} alt="Selected avatar preview" /> : <CircleUserRound className="h-8 w-8" aria-hidden="true" />}</span>
          <strong>{isCustom ? draft.displayName.trim() || "Your community" : selected?.name || "Your next look"}</strong>
          <small>{isCustom ? draft.pronouns.trim() || "Your profile, your style" : "Ready-made profile package"}</small>
          <div className="monitor-humanizer-preview-divider" />
          {isCustom ? <><span className="app-kicker">About me</span><p>{draft.bio.trim() || "Your story starts here."}</p>{draft.hypesquad !== "none" ? <Badge>{houses.find(house => house.value === draft.hypesquad)?.label}</Badge> : null}</>
            : <><span className="app-kicker">Included in this look</span><div className="monitor-humanizer-included">{selected?.fields.map(field => <span key={field}><Check className="h-3.5 w-3.5" aria-hidden="true" />{packageFieldLabel(selected, field)}</span>)}</div></>}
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
      <p>{state.reason ?? (mode === "custom" ? `Changes apply only to token ${tokenIndex! + 1}.` : mode === "custom-all" ? "These profile fields and avatar apply to every token in this order." : "Choose a look. We’ll take care of the rest.")}</p>
      <div className="monitor-humanizer-actions">
        {job?.canRetry ? <Button type="button" variant="secondary" disabled={busy || !state.canStart} onClick={() => onApply({ retryFailed: true, jobId: job.id })}><RotateCcw className="h-4 w-4" aria-hidden="true" />Retry failed ({job.failed})</Button> : null}
        <Button type="button" disabled={busy || readingAvatar || !state.canStart || (mode === "package" ? loading || !selected : !customValid)} onClick={() => onApply(mode === "custom" ? { mode, custom: draft, tokenIndex: tokenIndex!, jobId: state.job?.id ?? "" } : mode === "custom-all" ? { mode, custom: draft, jobId: state.job?.id ?? "" } : { mode, packageId: selected!.id, jobId: state.job?.id ?? "" })}>
          {busy ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" /> : <WandSparkles className="h-4 w-4" aria-hidden="true" />}{busy ? "Updating profiles…" : mode === "package" ? "Humanize all" : mode === "custom-all" ? "Apply to all tokens" : "Apply to this token"}
        </Button>
      </div>
    </footer>
  </section>;
}

function MonitorHumanizerDialog(props: Parameters<typeof MonitorHumanizerPanel>[0]) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialog.current?.showModal();
    return () => { document.body.style.overflow = overflow; previous?.focus(); };
  }, []);
  return createPortal(<dialog ref={dialog} className="confirm-modal monitor-humanizer-dialog"
    aria-label={props.tokenIndex === undefined ? "Humanize all" : `Custom humanize token ${props.tokenIndex + 1}`}
    onClose={props.onClose} onCancel={event => { if (props.pending) event.preventDefault(); }}
    onClick={event => {
      if (props.pending || event.target !== event.currentTarget) return;
      const rect = event.currentTarget.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.current?.close();
    }}>
    <MonitorHumanizerPanel {...props} onClose={() => dialog.current?.close()} />
  </dialog>, document.body);
}

export function MonitorHumanizerTokens({ state, tokens, packages, loading = false, pending = false, error = "", catalogError = "", onLoadPackages, onApply }: {
  state: PublicHumanizerState; tokens: PublicBoostToken[]; packages: PublicHumanizerPackage[]; loading?: boolean; pending?: boolean;
  error?: string; catalogError?: string; onLoadPackages: () => void; onApply: (input: PublicHumanizerInput) => void;
}) {
  const [modalTarget, setModalTarget] = useState<"all" | number | null>(null);
  const id = useId();
  const busy = pending || state.running;
  return <section className="monitor-token-panel monitor-humanizer-tokens" aria-labelledby={`${id}-heading`}>
    <header className="monitor-token-heading">
      <div><p className="app-kicker">Token results</p><h2 id={`${id}-heading`}>Per-token boost log</h2></div>
      <div className="public-secure-mark max-w-full flex-wrap gap-2">
        {state.job?.canRetry ? <Button type="button" variant="secondary" size="xs" disabled={busy} onClick={() => onApply({ retryFailed: true, jobId: state.job!.id })}><RotateCcw className="h-3.5 w-3.5" />Retry failed ({state.job.failed})</Button> : null}
        {state.available ? <Button className="member-log-action-button" type="button" variant="secondary" size="xs" aria-haspopup="dialog" aria-expanded={modalTarget === "all"} disabled={pending} onClick={() => { setModalTarget(current => current === "all" ? null : "all"); onLoadPackages(); }}><Sparkles className="h-3.5 w-3.5" aria-hidden="true" />Humanize all</Button> : null}
        <span className="inline-flex items-center gap-1 whitespace-nowrap"><ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />{tokens.filter(row => row.boostStatus === "boosted").length}/{tokens.length} completed</span>
      </div>
    </header>
    {modalTarget !== null ? <MonitorHumanizerDialog key={modalTarget} tokenIndex={typeof modalTarget === "number" ? modalTarget : undefined} state={state} packages={packages} loading={loading} pending={pending} error={error} catalogError={catalogError} onReload={onLoadPackages} onApply={onApply} onClose={() => setModalTarget(null)} /> : null}
    {modalTarget === null && error ? <p className="monitor-humanizer-error" role="alert">{error}</p> : null}
    <div className="public-token-results-list">
      {tokens.length ? <PaginatedList items={tokens} label="Token result pages">{pageItems => <>{pageItems.map(row => {
        const open = modalTarget === row.index;
        const toggle = () => { if (!pending && state.available) setModalTarget(current => current === row.index ? null : row.index); };
        const hState = row.humanizerState;
        return <div key={row.index}>
          <BoostTokenResultRow replacementKey="" state={row.boostStatus === "boosted" ? "success" : ["failed", "blocked"].includes(row.boostStatus) ? "error" : "pending"}>
            <span className="public-token-result-index">{String(row.index + 1).padStart(2, "0")}</span>
            <span className="public-token-result-main"><strong>***</strong><small>Provider: ***</small></span>
            <span className="monitor-token-statuses">
              {hState ? <StatusField label="Humanizer" state={hState} value={hState === "success" ? "Humanized" : hState === "running" ? "Humanizing" : hState === "partial" ? "Partial" : hState === "failed" ? "Failed" : "Waiting"} icon={<Sparkles aria-hidden="true" />} /> : null}
              <StatusField label="Join" state={row.joinStatus} value={row.joinStatus} icon={<LogIn aria-hidden="true" />} />
              <StatusField label="Boost" state={row.boostStatus} value={row.boostStatus} icon={<Rocket aria-hidden="true" />} />
              <span className="public-token-result-slots">{row.slots > 0 ? `+${row.slots}` : "-"}</span>
              <span className="monitor-token-custom-control" onClick={toggle} data-disabled={pending || !state.available}>
                <span>Custom humanize</span><span className="community-member-row-actions"><Button type="button" variant="accentGhost" size="icon-sm" aria-label={`Custom humanize token ${row.index + 1}`} title="Custom humanize" aria-haspopup="dialog" aria-expanded={open} disabled={pending || !state.available}>{open ? <X className="h-4 w-4" /> : <WandSparkles className="h-4 w-4" />}</Button></span>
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
      onUpdate(order); toast.success("Your profile update has started.");
    } catch (err) { if (mounted.current) setError(err instanceof Error ? err.message : "Your profile update could not start."); }
    finally { inFlight.current = false; if (mounted.current) setPending(false); }
  }
  return <MonitorHumanizerTokens state={state} tokens={tokens} packages={packages} loading={loading} pending={pending} error={error} catalogError={catalogError} onLoadPackages={() => void loadPackages()} onApply={input => void apply(input)} />;
}
