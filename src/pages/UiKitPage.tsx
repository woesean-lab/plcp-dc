import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Activity, ArrowLeft, ArrowUpRight, Bot, CalendarDays, CheckCircle2, CircleHelp, Copy, ExternalLink, FileJson, Gem, Hash, Layers3, LoaderCircle, Pause, Play, Plus, Power, RadioTower, RefreshCw, Search, Server, ShieldCheck, Sparkles, Star, Timer, Trash2, TriangleAlert, Users, X } from "lucide-react";
import toast from "react-hot-toast";
import { Button, type ButtonProps } from "../components/ui/button";
import { Badge } from "../components/ui/badge";
import { StatusField } from "../components/ui/status-field";
import { OnlinerStatusField } from "../components/OnlinerStatusField";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../components/ui/card";
import { Input } from "../components/ui/input";
import { Switch } from "../components/ui/switch";
import { FilterDropdown } from "../components/ui/filter-dropdown";
import { Skeleton } from "../components/ui/skeleton";
import { BotDirectory } from "../components/BotDirectory";
import { ListPagination, paginate } from "../components/ListPagination";
import { AutoLeaveActionButton } from "../components/AutoLeaveActionButton";
import { ReactionPanel, REACTION_MIXED_VALUE, type ReactionPanelRequest } from "../components/ReactionPanel";
import { OrderReactionOption } from "../components/OrderReactionOption";
import { RotatingStockRemoveDialog } from "../components/RotatingStockRemoveDialog";
import { OrderAgeRestrictionWarning } from "../components/OrderAgeRestrictionWarning";
import { DiscordGuildChecks } from "../components/DiscordGuildChecks";
import { RotatingBoostStockPanel } from "../components/RotatingBoostStockPanel";
import { BoostServiceField, type BoostServiceChoice } from "../components/BoostServiceField";
import { SolarixProvider, SolarixStockSummary, useSolarix, type SolarixPreviewOutcome } from "../components/SolarixWorkspace";
import OrdersWorkspace from "../components/OrdersWorkspace";
import type { ExternalBoostOrder } from "../types";
import type { ExternalBoostReceipt } from "../components/ExternalBoostOrderDialog";
import { MacBoostsStockField } from "../components/MacBoostsStockField";
import { MacBoostsDeliveryDialog } from "../components/MacBoostsDeliveryDialog";
import type { MacBoostsReceipt } from "../lib/macboosts";
import type { MacBoostsType } from "../../shared/macboosts.mjs";
import { BoostStockCounts } from "../components/BoostStockCounts";
import { CommunityServerQueueNotice } from "../components/CommunityServerQueueNotice";
import { CommunityInvalidInviteNotice } from "../components/CommunityInvalidInviteNotice";
import { CommunityJoinFailureAlert } from "../components/CommunityJoinFailureDetails";
import { CommunityInviteRestrictionAlert } from "../components/CommunityInviteRestrictionAlert";
import { getCommunityInviteRestrictionCopy, type CommunityInviteRestriction } from "../../shared/community-invite-restriction.mjs";
import { BoostStockShuffleButton } from "../components/BoostStockShuffleButton";
import { BoostStockStatus, BoostTokenSubmissionBadge } from "../components/BoostStockStatus";
import { BoostTokenCheckBadge, BoostTokenCheckSelectedButton } from "../components/BoostTokenCheckControls";
import type { BoostTokenCheck, CommunityDirectProvider } from "../types";
import { RotatingDurationField } from "../components/RotatingDurationField";
import { CommunitySpeedProfileOptions } from "../components/CommunitySpeedProfileOptions";
import type { CommunitySpeedProfile } from "../../shared/community-speed.mjs";
import { OrderReactionAccessCard } from "../components/OrderReactionAccessCard";
import { MemberDeliveryAccordion, MemberDeliveryRow } from "../components/MemberDeliveryRow";
import { MemberDeliveryPanel } from "../components/MemberDeliveryPanel";
import { BoostTokenResultRow } from "../components/BoostTokenResultRow";
import { DownloadBoostOrderTokensButton } from "../components/DownloadBoostOrderTokensButton";
import { OrderDetailDisclosure } from "../components/OrderDetailDisclosure";
import { OrderDetailsLayout } from "../components/OrderDetailsLayout";
import { OrderBotField } from "../components/OrderBotField";
import { OrderTransferHistory } from "../components/OrderTransferHistory";
import { OrderStatusIndicator } from "../components/OrderStatusIndicator";
import { MonitorOrderId } from "../components/MonitorOrderId";
import { RemainingMembersTransferCard } from "../components/RemainingMembersTransferCard";
import DeliveryTransferSettings from "../components/DeliveryTransferSettings";
import { HumanizerRunHeader } from "../components/HumanizerRunHeader";
import { BoostHumanizerRetryButton } from "../components/BoostHumanizerRetryButton";
import { MonitorHumanizerTokens } from "../components/MonitorHumanizer";
import type { PublicHumanizerState } from "../lib/public-humanizer";
import { MemberActivityAvatar } from "../components/MemberActivityAvatar";
import SettingsWorkspace from "../components/SettingsWorkspace";
import BotPoolSettings, { PREVIEW_POOL_BOTS } from "../components/BotPoolSettings";
import { BotServersSkeleton } from "../components/BotServersDialog";
import { BotSyncCenter, showBotSyncToast, type BotSyncCenterItem } from "../components/BotSyncNotifications";
import { OAuthBotTargetField } from "../components/OAuthBotTargetField";
import { StockWorkspace } from "../components/StockWorkspace";
import { MembersStockBadges, MembersStockBulkActions, MembersStockHeader, MembersStockListSkeleton, MembersStockMetadata, MembersStockCategory, MembersStockImportDialog, MembersStockRow, MembersStockSecret, MembersStockSummary } from "../components/MembersStockWorkspace";
import { BotSyncProgress } from "../components/BotSyncProgress";
import { BotSettingsDialog } from "../components/BotSettingsDialog";
import { BotSyncSkeleton } from "../components/BotSyncDialog";
import { BotSyncProxyWarning } from "../components/BotSyncProxyWarning";
import type { BotSyncJob, BotSyncRoute, CommunityJoinRecord, CommunityStockCategory } from "../lib/community";
import { ProfileAvatarButton, ProfileDialog } from "../components/ProfileDialog";
import { ConsoleLoginCard } from "../components/ConsoleLoginCard";
import { useMemberLogOrder } from "../lib/use-member-log-order";
import type { HumanizerJob } from "../lib/humanizer";
import type { CommunityMemberResult } from "../types";
import "../components/OrdersWorkspace.css";
import "./UiKitPage.css";

const SECTIONS = [
  { id: "buttons", title: "Buttons & actions", tags: "members stock icon loading disabled hover auto leave leave all started completed" },
  { id: "tabs", title: "Tabs & navigation", tags: "stock duration categories selected" },
  { id: "fields", title: "Fields & filters", tags: "input search dropdown checkbox toggle" },
  { id: "badges", title: "Status badges", tags: "active inactive onliner presence servers" },
  { id: "panels", title: "Cards & surfaces", tags: "panel card background settings boost concurrency" },
  { id: "lists", title: "Lists & pagination", tags: "members stock select rows per page back next" },
  { id: "feedback", title: "Alerts & feedback", tags: "warning danger progress loading skeleton empty reaction daily monitor humanizer stop run stopping stopped" },
  { id: "overlays", title: "Dialogs & tooltips", tags: "modal confirmation help popup" },
  { id: "tokens", title: "Colors & typography", tags: "theme text accent border variables fonts headings mono" }
] as const;

const BUTTONS: { variant: ButtonProps["variant"]; label: string }[] = [
  { variant: "default", label: "Primary" }, { variant: "secondary", label: "Secondary" },
  { variant: "outline", label: "Outline" }, { variant: "ghost", label: "Ghost" },
  { variant: "accentGhost", label: "Accent ghost" },
  { variant: "successGhost", label: "Success ghost" },
  { variant: "destructive", label: "Destructive" }, { variant: "dangerGhost", label: "Danger ghost" },
  { variant: "link", label: "Link" }
];

const COLORS = [
  "--app-bg", "--app-bg-deep", "--app-surface", "--app-surface-raised", "--app-surface-soft",
  "--app-input-bg", "--app-control-bg", "--app-hover", "--app-hover-strong", "--app-border",
  "--app-border-strong", "--app-text", "--app-text-secondary", "--app-muted", "--app-subtle",
  "--app-accent", "--app-accent-bright", "--app-accent-soft", "--app-success", "--app-success-soft",
  "--app-danger", "--app-danger-soft"
];

function Example({ title, source, code, children }: { title: string; source: string; code: string; children: ReactNode }) {
  async function copyCode() {
    try { await navigator.clipboard.writeText(code); toast.success("Code copied"); }
    catch { toast.error("Copy unavailable. You can select the code below."); }
  }
  return <div className="ui-ref-example">
    <div className="ui-ref-example-heading"><h3>{title}</h3><code>{source}</code></div>
    <div className="ui-ref-preview">{children}</div>
    <details className="ui-ref-code">
      <summary>View usage</summary>
      <div className="payload-panel"><Button type="button" variant="secondary" size="xs" onClick={() => void copyCode()}><Copy className="h-3.5 w-3.5" />Copy code</Button><pre><code>{code}</code></pre></div>
    </details>
  </div>;
}

async function previewInviteReplacement(invite: string) {
  await new Promise(resolve => window.setTimeout(resolve, 700));
  if (invite.includes("wrong-server")) throw new Error("Use an invite for the same Discord server.");
  toast.success("Sample Discord invite updated.");
}

function Section({ id, children }: { id: typeof SECTIONS[number]["id"]; children: ReactNode }) {
  const section = SECTIONS.find((item) => item.id === id)!;
  return <section id={id} className="ui-ref-section app-panel" aria-labelledby={`ui-ref-${id}`}>
    <header className="ui-ref-section-heading"><span className="app-kicker">{String(SECTIONS.indexOf(section) + 1).padStart(2, "0")}</span><h2 id={`ui-ref-${id}`}>{section.title}</h2></header>
    {children}
  </section>;
}

function StockActions() {
  const [presence, setPresence] = useState(true);
  const [connected, setConnected] = useState(true);
  return <span className="community-member-row-actions">
    <Button type="button" size="icon-sm" variant={presence ? "secondary" : "ghost"} className="community-rich-presence-action" title={`Turn Rich Presence ${presence ? "off" : "on"}`} aria-label={`Turn Rich Presence ${presence ? "off" : "on"}`} aria-pressed={presence} onClick={() => setPresence(!presence)}><Star className={`h-3.5 w-3.5 ${presence ? "fill-current" : ""}`} aria-hidden="true" /></Button>
    <Button type="button" size="icon-sm" variant={connected ? "dangerGhost" : "secondary"} title={connected ? "Disconnect sample account" : "Connect sample account"} aria-label={connected ? "Disconnect sample account" : "Connect sample account"} aria-pressed={connected} onClick={() => setConnected(!connected)}>{connected ? <Power className="h-3.5 w-3.5" /> : <RadioTower className="h-3.5 w-3.5" />}</Button>
    <Button type="button" size="icon-sm" variant="dangerGhost" title="Remove sample account" aria-label="Remove sample account" onClick={() => toast.success("Sample action previewed")}><Trash2 className="h-3.5 w-3.5" aria-hidden="true" /></Button>
  </span>;
}

const MEMBERS = Array.from({ length: 125 }, (_, index) => ({ id: index + 1, name: `Sample member ${String(index + 1).padStart(3, "0")}` }));

const MEMBER_DELIVERY_SAMPLES: CommunityMemberResult[] = [
  { index: 0, username: "Sample member with leave error", avatarUrl: null, state: "joined", authorizationStatus: "active", onlinerLive: true, autoLeaveStatus: "failed", details: "Member joined the server and is pending Discord’s server-rules screening.", autoLeaveDetails: "Discord requires account verification before the member can leave.", completedAt: "2026-11-20T12:00:00Z" },
  { index: 1, username: "Sample member already outside", avatarUrl: null, state: "joined", authorizationStatus: "active", onlinerLive: true, autoLeaveStatus: "already_left", membershipStatus: "removed", membershipLeaveSource: "automatic", details: "Member joined the server.", autoLeaveDetails: "The account was already outside the server.", completedAt: "2026-11-20T12:00:00Z" },
  { index: 2, username: "Sample member needing verification", avatarUrl: null, state: "failed", authorizationStatus: "inactive", details: "Discord Add Guild Member failed (HTTP 403, Discord code 50178): The user account must first be verified.", reactionState: "failed", reactionEmoji: "👍", reactionDetails: "Missing permission to add reactions." },
  { index: 3, username: "Sample member with delivery status only", avatarUrl: null, state: "failed", details: "Delivery failed before account checks were available." },
  { index: 4, username: "Sample offline member", avatarUrl: null, state: "joined", membershipStatus: "removed", membershipLeaveSource: "customer", onlinerLive: false, details: "Member joined the server; its Onliner connection is offline." },
  { index: 5, username: "Sample member with queued leave", avatarUrl: null, state: "joined", autoLeaveStatus: "waiting", autoLeaveScheduledAt: "2026-11-21T12:00:00Z", details: "Member joined the server and is waiting for its scheduled leave." },
  { index: 6, username: "Sample member joining", avatarUrl: null, state: "joining", authorizationStatus: "active", details: "Delivery is in progress." },
  { index: 7, username: "Sample transferred member", avatarUrl: null, state: "cancelled", details: "Waiting delivery cancelled and transferred to another order.", completedAt: "2026-11-20T12:00:00Z" }
];

function MemberDeliveryExample() {
  const [publicView, setPublicView] = useState(false);
  const [leaveProcessed, setLeaveProcessed] = useState<number | null>(null);
  const total = MEMBER_DELIVERY_SAMPLES.length;
  return <div className="grid gap-3">
    <div className="ui-ref-row">
      <Button type="button" size="sm" variant={publicView ? "secondary" : "default"} aria-pressed={!publicView} onClick={() => setPublicView(false)}>Admin</Button>
      <Button type="button" size="sm" variant={publicView ? "default" : "secondary"} aria-pressed={publicView} onClick={() => setPublicView(true)}>Monitor</Button>
      <Button type="button" size="sm" variant="secondary" onClick={() => setLeaveProcessed(0)}>Preview Leave all</Button>
      <Button type="button" size="sm" variant="secondary" disabled={leaveProcessed === null || leaveProcessed >= total} onClick={() => setLeaveProcessed((value) => Math.min(total, (value ?? 0) + 1))}>Process member</Button>
      <Button type="button" size="sm" variant="ghost" disabled={leaveProcessed === null} onClick={() => setLeaveProcessed(null)}>Reset</Button>
    </div>
    <MemberDeliveryPanel audience={publicView ? "public" : "admin"} completed={total - 1} total={total} status="PROCESS" attention
      operation={leaveProcessed !== null ? "leaving" : undefined} leavingProgress={leaveProcessed !== null ? { processed: leaveProcessed, total } : null} actions={<>
      <span className="member-check-control">
        <Button type="button" size="sm" variant="accentGhost" disabled onClick={() => toast.success("Sample check previewed")}><ShieldCheck className="h-3.5 w-3.5" />Check members</Button>
        <button type="button" className="member-check-help" aria-label="What does Check members do?" aria-describedby="ui-kit-member-check"><CircleHelp className="h-3.5 w-3.5" /></button>
        <span id="ui-kit-member-check" className="member-check-tooltip" role="tooltip">Checks whether members are still in the server and online.</span>
      </span>
      <Button type="button" size="sm" variant="dangerGhost" disabled onClick={() => toast.success("Sample leave previewed")}>Leave all</Button>
    </>}>
      <div className="community-order-result-list humanizer-results member-delivery-list"><MemberDeliveryAccordion>{MEMBER_DELIVERY_SAMPLES.map(item => <MemberDeliveryRow key={item.index} item={item} audience={publicView ? "public" : "admin"} formatTime={() => "Nov 20, 2026, 3:00 PM"} />)}</MemberDeliveryAccordion></div>
    </MemberDeliveryPanel>
  </div>;
}

function BoostReplacementExample() {
  const [phase, setPhase] = useState<"failed" | "replacing" | "retrying" | "completed">("failed");
  const [revision, setRevision] = useState(0);
  const replacing = phase === "replacing";
  const retrying = phase === "retrying";
  const completed = phase === "completed";
  return <div className="ui-ref-stack">
    <div className="ui-ref-row">
      <Button type="button" size="sm" variant="secondary" disabled={phase !== "failed"} onClick={() => { setRevision(value => value + 1); setPhase("replacing"); }}>Preview replacement</Button>
      <Button type="button" size="sm" variant="secondary" disabled={!replacing && !retrying} onClick={() => setPhase("completed")}>{retrying ? "Complete retry" : "Complete replacement"}</Button>
      <Button type="button" size="sm" variant="ghost" onClick={() => { setPhase("failed"); setRevision(0); }}>Reset</Button>
    </div>
    <BoostTokenResultRow replacementKey={revision ? String(revision) : ""} state={completed ? "success" : replacing || retrying ? "pending" : "error"}>
      <span className="public-token-result-index">01</span>
      <span className="public-token-result-main">
        <strong>{revision ? "Replacement sample account" : "Previous sample account"}</strong>
        <small>{completed ? "Boosts delivered." : retrying ? "Retrying the same Salta7 account." : replacing ? "Replacement account is being processed." : "Account could not deliver boosts."}</small>
        {replacing || retrying ? null : <span className="mt-1 block">
          <BoostTokenSubmissionBadge key={`${revision}:${phase}`} preview={revision ? "…b314" : "…ab12"}
            token={revision ? "sample-replacement-boost-account-token-for-the-ui-kit-preview-b314" : "sample-boost-account-token-for-the-ui-kit-preview-ab12"} provider="Salta7" />
        </span>}
      </span>
      <span className="public-token-result-flow boost-status-flow">
        <span className="public-token-result-action"><Button type="button" variant="ghost" size="xs" className="public-token-replace-button" disabled={phase !== "failed"} onClick={() => { setRevision(value => value + 1); setPhase("replacing"); }}>Replace</Button><Button type="button" variant="ghost" size="xs" className="public-token-replace-button public-token-retry-button" disabled={phase !== "failed"} onClick={() => setPhase("retrying")}>{retrying ? "Retrying..." : "Retry"}</Button></span>
        <StatusField label="Join" state={phase === "failed" ? "failed" : completed ? "joined" : "joining"} value={phase === "failed" ? "Failed" : completed ? "Joined" : "Joining"} icon={<Users aria-hidden="true" />} />
        <StatusField label="Boost" state={completed ? "boosted" : retrying ? "running" : replacing ? "replacing" : "failed"} value={completed ? "Boosted" : retrying ? "Retrying" : replacing ? "Replacing" : "Failed"} icon={replacing || retrying ? <RefreshCw className="animate-spin" aria-hidden="true" /> : <Gem aria-hidden="true" />} />
        <span className="public-token-result-slots">{completed ? "+2" : "-"}</span>
      </span>
    </BoostTokenResultRow>
  </div>;
}

function MemberAvatarExample() {
  const [joined, setJoined] = useState(false);
  const source = useMemo<CommunityMemberResult[]>(() => {
    const active = { index: 0, username: "Sample member", avatarUrl: "/favicon.svg", state: joined ? "joined" : "joining", details: joined ? "Member joined." : "Joining the server." };
    const queued = { index: 1, username: "Queued member", avatarUrl: null, state: "queued", details: "Waiting for delivery." };
    return joined ? [queued, active] : [active, queued];
  }, [joined]);
  const members = useMemberLogOrder(source, "ui-kit-member-avatar");
  return <div className="grid gap-3">
    <div className="ui-ref-row">
      {["pending", "running", "success", "partial", "failed"].map(state => <div key={state} className="flex items-center gap-2">
        <MemberActivityAvatar className="humanizer-avatar" src="/favicon.svg" state={state} fallback={<Users className="h-4 w-4" />} />
        <span className="text-xs text-[var(--app-muted)]">{state}</span>
      </div>)}
    </div>
    <div className="community-order-result-list humanizer-results member-delivery-list"><MemberDeliveryAccordion>{members.map(item => <MemberDeliveryRow key={item.index} item={item} formatTime={() => "Now"} />)}</MemberDeliveryAccordion></div>
    <div className="ui-ref-row">
      <Button type="button" size="sm" disabled={joined} onClick={() => setJoined(true)}>Complete sample</Button>
      <Button type="button" size="sm" variant="secondary" onClick={() => setJoined(false)}>Reset sample</Button>
    </div>
  </div>;
}

function BoostHumanizerRetryExample() {
  const [phase, setPhase] = useState<"failed" | "running" | "success">("failed");
  return <div className="ui-ref-stack">
    <div className="ui-ref-row">
      <BoostHumanizerRetryButton count={phase === "failed" ? 1 : 0} running={phase === "running"} onRetry={() => setPhase("running")} />
      <Button type="button" size="xs" variant="secondary" disabled={phase !== "running"} onClick={() => setPhase("success")}>Complete retry</Button>
      <Button type="button" size="xs" variant="ghost" onClick={() => setPhase("failed")}>Reset retry</Button>
    </div>
    <div className="ui-ref-row">
      <StatusField label="Humanizer" state="success" value="Humanized" icon={<Sparkles aria-hidden="true" />} />
      <StatusField label="Humanizer" state={phase} value={phase === "failed" ? "Failed" : phase === "running" ? "Humanizing" : "Humanized"} icon={<Sparkles aria-hidden="true" />} />
      <StatusField label="Humanizer" state="partial" value="Partial" details="Username skipped: Salta7 does not support changing usernames." icon={<Sparkles aria-hidden="true" />} />
    </div>
  </div>;
}

function MonitorHumanizerExample() {
  const [phase, setPhase] = useState("ready");
  const [sampleResult, setSampleResult] = useState("success");
  const [runId, setRunId] = useState(0);
  useEffect(() => {
    if (phase !== "starting" && phase !== "running") return;
    const timer = window.setTimeout(() => setPhase(phase === "starting" ? sampleResult === "rejected" ? "rejected" : "running" : "completed"), phase === "starting" ? 800 : 3000);
    return () => window.clearTimeout(timer);
  }, [phase, sampleResult]);
  const [target, setTarget] = useState<number | null>(null);
  const running = phase === "running";
  const used = phase === "completed" && sampleResult === "success" && target === null;
  const state: PublicHumanizerState = { available: true, canStart: !running && !used, canStartAll: !running && (phase !== "completed" || sampleResult === "partial"), running, reason: running ? "Your profile update is still being confirmed." : used ? "These profiles have already been humanized." : null,
    job: ["ready", "starting", "rejected"].includes(phase) ? null : { id: `sample-profile-update-${runId}`, tokenIndex: target, status: running ? "running" : "completed", total: target === null ? 3 : 1, completed: running ? 0 : target === null ? 3 : 1,
      succeeded: running || sampleResult === "partial" ? 0 : sampleResult === "success" ? target === null ? 3 : 1 : target === null ? 2 : 0, partial: !running && sampleResult === "partial" ? target === null ? 3 : 1 : 0, failed: running || ["success", "partial"].includes(sampleResult) ? 0 : 1, canRetry: !running && sampleResult === "mixed", skippedUsername: false } };
  return <div className="ui-ref-stack"><div className="ui-ref-row"><FilterDropdown label="Profile result" value={sampleResult} onChange={setSampleResult} options={[{ value: "success", label: "All updated" }, { value: "mixed", label: "Some failed" }, { value: "partial", label: "Partial update" }, { value: "rejected", label: "Submission rejected" }]} /><Button size="xs" variant="secondary" disabled={!running} onClick={() => setPhase("completed")}>Complete profile update</Button><Button size="xs" variant="ghost" onClick={() => setPhase("ready")}>Reset profile studio</Button></div>
    <MonitorHumanizerTokens state={state} pending={phase === "starting"} error={phase === "rejected" ? "The update could not be submitted. Your profile fields are still available." : ""} tokens={[0, 1, 2].map(index => ({ index, token: "***", provider: "***", joinStatus: "joined", boostStatus: "boosted", slots: 2, humanizerState: ["ready", "starting", "rejected"].includes(phase) || (target !== null && target !== index) ? null : running ? "running" : sampleResult === "partial" ? "partial" : sampleResult === "mixed" && index === (target ?? 2) ? "failed" : "success" }))} packages={[{ id: "community", name: "Community", fields: ["avatar", "displayName", "bio", "hypesquad"], counts: { avatar: 12, displayName: 20, bio: 8, hypesquad: 1 } }, { id: "minimal", name: "Minimal", fields: ["displayName", "bio"], counts: { displayName: 10, bio: 6 } }, { id: "social", name: "Social", fields: ["avatar", "bio", "pronouns"], counts: { avatar: 8, bio: 12, pronouns: 3 } }]} onApply={input => { if ("mode" in input) setTarget(input.mode === "custom" ? input.tokenIndex : null); setRunId(value => value + 1); setPhase("starting"); }} onLoadPackages={() => {}} />
  </div>;
}

function HumanizerRunExample() {
  const [status, setStatus] = useState<HumanizerJob["status"]>("running");
  const sample: HumanizerJob = { id: "sample-run", status, createdAt: "2026-11-22T00:00:00Z", startedAt: "2026-11-22T00:00:00Z", completedAt: null, total: 10, completed: 4, succeeded: 3, failed: 1, cancelled: status === "running" ? 0 : 6, skipped: [], results: [] };
  return <div className="grid gap-3"><div className="app-panel humanizer-run-panel"><HumanizerRunHeader job={sample} onStop={() => setStatus("stopping")} /></div><div className="ui-ref-row"><Button size="sm" variant="secondary" onClick={() => setStatus("stopped")}>Finish active accounts</Button><Button size="sm" variant="secondary" onClick={() => setStatus("failed")}>Preview failed run</Button><Button size="sm" variant="secondary" onClick={() => setStatus("running")}>Reset sample</Button></div></div>;
}

function MembersList() {
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(50);
  const [selected, setSelected] = useState<number[]>([]);
  const pagination = paginate(MEMBERS, page, size);
  const allSelected = pagination.items.every((member) => selected.includes(member.id));
  return <div className="ui-ref-member-list">
    <label className="community-member-select-all"><input type="checkbox" checked={allSelected} onChange={(event) => setSelected((current) => event.target.checked ? [...new Set([...current, ...pagination.items.map((member) => member.id)])] : current.filter((id) => !pagination.items.some((member) => member.id === id)))} />Select page · {selected.length} selected</label>
    <div className="ui-ref-list-scroll"><div className="community-recent-list">{pagination.items.map((member) => <div key={member.id}>
      <input className="community-member-checkbox" type="checkbox" aria-label={`Select ${member.name}`} checked={selected.includes(member.id)} onChange={(event) => setSelected((current) => event.target.checked ? [...current, member.id] : current.filter((id) => id !== member.id))} />
      <span className="community-recent-avatar" aria-hidden="true"><Users className="h-3.5 w-3.5" /></span>
      <span className="min-w-0"><strong>{member.name}</strong><small>@sample_{member.id}</small></span>
      <Badge variant="success">Active</Badge><StockActions />
    </div>)}</div></div>
    <ListPagination {...pagination} onChange={setPage} onPageSizeChange={setSize} label="Sample member pages" showNavigationLabels />
  </div>;
}

function MonitorControlsExample() {
  const [paired, setPaired] = useState(false);
  const [delay, setDelay] = useState("700");
  const [profile, setProfile] = useState<CommunitySpeedProfile>("safe");
  return <div className="ui-ref-stack">
    <div className="stock-duration-filter" role="group" aria-label="Monitor controls layout">
      <button type="button" className={!paired ? "is-active" : ""} aria-pressed={!paired} onClick={() => setPaired(false)}>Without reactions</button>
      <button type="button" className={paired ? "is-active" : ""} aria-pressed={paired} onClick={() => setPaired(true)}>With reactions</button>
    </div>
    <div className={`monitor-order-controls ${paired ? "is-paired" : "is-delay-only"}`}>
      <div className="monitor-control-panel">
        <div className="monitor-panel-heading"><span className="monitor-panel-icon" aria-hidden="true"><Timer className="h-4 w-4" /></span><div><p className="app-kicker">Delivery control</p><h2>Join delay</h2></div></div>
        <CommunitySpeedProfileOptions value={profile} added={25} onChange={(value, seconds) => { setProfile(value); setDelay(String(seconds)); }} />
        <div className="monitor-delay-controls"><Input type="number" min={1} max={1200} aria-label="Sample delay in seconds" value={delay} onChange={(event) => setDelay(event.target.value)} /><Button type="button" variant="secondary" onClick={() => toast.success("Sample delay previewed")}><Timer className="h-4 w-4" />Apply custom</Button></div>
      </div>
      {paired ? <ReactionExample /> : null}
    </div>
  </div>;
}

function MemberSpeedExample() {
  const [added, setAdded] = useState(25);
  const [profile, setProfile] = useState<CommunitySpeedProfile>("balanced2");
  const [customDelay, setCustomDelay] = useState(60);
  const [previewWidth, setPreviewWidth] = useState("560");
  return <div className="ui-ref-stack">
    <label className="ui-ref-field"><span className="field-label">Delivered members</span><Input type="number" min={0} value={added} onChange={event => setAdded(Math.max(0, Number(event.target.value) || 0))} /></label>
    <FilterDropdown label="Speed preview width" value={previewWidth} onChange={setPreviewWidth} options={[{ value: "900", label: "Wide card" }, { value: "666", label: "Reported width · 666px" }, { value: "560", label: "Narrow card" }, { value: "280", label: "Mobile card" }]} />
    <div style={{ width: "100%", maxWidth: Number(previewWidth) }}>
      <CommunitySpeedProfileOptions creation value={profile} added={added} onChange={setProfile}>
        <label className={`community-speed-custom-option ${profile === "custom" ? "is-selected" : ""}`}>
          <Timer className="h-4 w-4" aria-hidden="true" />
          <span className="community-speed-option-copy"><strong>Custom</strong><small>Exact delay</small></span>
          <span className="community-speed-custom-control"><input type="number" min={1} max={1200} aria-label="Sample custom delay in seconds" value={customDelay} onFocus={() => setProfile("custom")} onChange={event => { setCustomDelay(Math.min(1200, Math.max(1, Number(event.target.value) || 1))); setProfile("custom"); }} /><em>s</em></span>
        </label>
      </CommunitySpeedProfileOptions>
    </div>
    <div className="monitor-control-panel" style={{ width: "100%", maxWidth: Number(previewWidth) }}><div className="monitor-panel-heading"><span className="monitor-panel-icon" aria-hidden="true"><Timer className="h-4 w-4" /></span><div><p className="app-kicker">Delivery control</p><h2>Join delay</h2></div></div><CommunitySpeedProfileOptions value={profile} added={added} onChange={setProfile} /><CommunitySpeedProfileOptions value="balanced2" added={added} onChange={() => {}} disabled /></div>
  </div>;
}

function RemainingMembersTransferExample() {
  const [mode, setMode] = useState('ready');
  const [waiting, setWaiting] = useState(361);
  const modes = ['ready', 'active', 'expired', 'transferred', 'preview-error', 'error'];
  const source = {
    uniqid: 'preview-source', provider: 'community', categoryName: 'OAuth Offline', amount: 500, added: 139,
    deliveryTransferStatuses: ['INVITES PAUSED'],
    status: mode === 'active' ? 'PROCESS' : 'INVITES PAUSED', expiredAt: mode === 'expired' ? '2000-01-01' : '2099-12-28T12:00:00Z',
    communityResults: [...Array.from({ length: 139 }, () => ({ state: 'joined' })), ...Array.from({ length: waiting }, () => ({ state: 'queued' }))],
    ...(mode === 'transferred' ? { remainingTransfer: { orderId: 'preview-destination', amount: 361, serverName: 'New server', transferredAt: '2026-11-28' } } : {})
  };
  return <div className="ui-ref-stack">
    <div className="stock-duration-filter flex-wrap" role="group" aria-label="Transfer preview state">{modes.map(value => <button key={value} type="button" className={mode === value ? 'is-active' : ''} aria-pressed={mode === value} onClick={() => setMode(value)}>{value}</button>)}</div>
    <label className="field-label">Waiting members<Input type="number" min={0} max={361} value={waiting} onChange={event => setWaiting(Math.min(361, Math.max(0, Math.floor(Number(event.target.value) || 0))))} /></label>
    <div className="monitor-order-controls is-paired"><RemainingMembersTransferCard key={mode} order={source} onPreview={async () => {
      await new Promise(resolve => setTimeout(resolve, 700));
      if (mode === 'preview-error') throw new Error('The invite could not be resolved. Check the link and try again.');
      return { amount: waiting, serverId: '987654321098765432', serverName: 'Sample destination server', serverIconUrl: null, serverMemberCount: 12345, waitingForBot: false };
    }} onTransfer={async () => {
      await new Promise(resolve => setTimeout(resolve, 700));
      if (mode === 'error') throw new Error('The invite could not be resolved. Check the link and try again.');
      toast.success('Preview: transferred. The new monitor opens in a separate tab.');
      setMode('transferred');
    }} /></div>
  </div>;
}

function ReactionAccessExample() {
  const [state, setState] = useState("not-enabled");
  return <div className="ui-ref-stack">
    <div className="stock-duration-filter flex-wrap" role="group" aria-label="Reaction access state">{[{ value: "not-enabled", label: "Not enabled" }, { value: "disabled", label: "Disabled" }, { value: "unsupported", label: "Unsupported category" }].map(({ value, label }) => <button key={value} type="button" className={state === value ? "is-active" : ""} aria-pressed={state === value} onClick={() => setState(value)}>{label}</button>)}</div>
    {state === "unsupported" ? <p className="ui-ref-hint">No reaction card or empty section is rendered when the category has no reaction access or active support.</p> : <OrderReactionAccessCard disabled={state === "disabled"} dailyLimit={state === "disabled" ? 100 : 0} firstDayLimit={500} onManage={() => toast.success("Sample reaction settings previewed")} />}
  </div>;
}

function ReactionOptionExample() {
  const [enabled, setEnabled] = useState(true);
  const [limit, setLimit] = useState(100);
  return <OrderReactionOption enabled={enabled} memberCount={500} dailyLimit={limit} onEnabledChange={setEnabled} onDailyLimitChange={setLimit} />;
}

function OrderTransferHistoryExample() {
  const [mode, setMode] = useState("incoming");
  const incoming = { orderId: "preview-source-order", transferredAt: "2026-11-30T12:00:00Z", amount: 302, serverName: "Original community", requestedVia: "monitor" as const };
  const outgoing = { orderId: "preview-destination-order", transferredAt: "2026-11-30T13:00:00Z", amount: 200, serverName: "Destination community", requestedVia: "admin" as const };
  const order = {
    transferredFrom: mode === "legacy" ? { orderId: incoming.orderId, transferredAt: incoming.transferredAt }
      : ["incoming", "chained"].includes(mode) ? incoming : undefined,
    remainingTransfer: ["outgoing", "chained"].includes(mode) ? outgoing : undefined
  };
  return <div className="ui-ref-stack">
    <div className="stock-duration-filter flex-wrap" role="group" aria-label="Order transfer history preview">{["incoming", "legacy", "outgoing", "chained", "regular"].map(value => <button key={value} type="button" className={mode === value ? "is-active" : ""} aria-pressed={mode === value} onClick={() => setMode(value)}>{value}</button>)}</div>
    <div className="app-panel lookup-workspace"><OrderTransferHistory order={order} formatTime={value => value.includes("T13:") ? "Nov 30, 2026, 1:00 PM" : "Nov 30, 2026, 12:00 PM"} /></div>
    {mode === "regular" ? <p className="ui-ref-hint">Regular orders have no transfer history section.</p> : null}
  </div>;
}

function OrderOverviewExample() {
  const [selected, setSelected] = useState("total");
  return <div className="orderdesk"><div className="od-metrics" aria-label="Sample order overview">{[
    { key: "total", title: "All orders", count: "3,359", detail: "Your complete order history", Icon: Layers3 },
    { key: "live", title: "In progress", count: "15", detail: "Deliveries currently running", Icon: RefreshCw },
    { key: "soon", title: "Expiring soon", count: "24", detail: "Support ends in the next 7 days", Icon: Timer },
    { key: "expired", title: "Expired", count: "120", detail: "Orders with ended support", Icon: CheckCircle2 }
  ].map(({ key, title, count, detail, Icon }) => <button key={key} type="button" className="app-panel" data-kind={key} aria-pressed={selected === key} onClick={() => setSelected(key)}>
    <span className="od-metric-title">{title}<Icon /></span><strong>{count}</strong><span className="od-metric-detail">{detail}<ArrowUpRight /></span>
  </button>)}</div></div>;
}

const externalOrdersPreview = {
  orders: [
    { uniqid: "50ab9410-9820-432a-9026-1f990d090184", amount: 8, added: 0, createdAt: "2026-11-28T05:12:00Z", status: "REVIEW", serverName: "Sample server",
      externalBoost: { provider: "solarix", packageLabel: "1 Month" } },
    { uniqid: "macboosts-example", amount: 8, added: 5, createdAt: "2026-11-28T06:24:00Z", status: "PARTIAL", serverInvite: "sample",
      externalBoost: { provider: "macboosts", packageLabel: "3 Months", externalId: "pilot-example" } }
  ] satisfies ExternalBoostOrder[],
  async readReceipt(order: ExternalBoostOrder): Promise<ExternalBoostReceipt> {
    const input = { invite: "sample", amount: 8 };
    return order.externalBoost.provider === "solarix"
      ? { provider: "solarix", receipt: { id: order.uniqid, input: { ...input, duration: "1m" }, startedAt: order.createdAt,
        ...(order.status === "COMPLETED" ? { status: "completed", message: "All requested boosts were delivered.",
          result: { orderId: "sample-solarix", guildId: "", guildName: "Sample server", boosted: 8, failed: 0 } }
          : { status: "uncertain", message: "Compare the saved reference with SolarixAIO." }) } }
      : { provider: "macboosts", receipt: { id: order.uniqid, input: { ...input, boostType: "3m", pricePerBoost: 0.24 }, status: "partial",
        message: "5 of 8 boosts delivered.", orderId: "RSL-sample-pilot", itemLabel: "3 Months", added: 5, failed: 3 } };
  }
};

function ExternalBoostOrdersExample() {
  const [orders, setOrders] = useState<ExternalBoostOrder[]>(externalOrdersPreview.orders);
  const previewAction = () => {};
  return <OrdersWorkspace orders={[]} syncing={false} canSync={false} autoLeavingId={null} resumingId={null}
    onSync={previewAction} onCopyMonitor={previewAction} onCopyInvite={previewAction} onAutoLeave={previewAction}
    onDelete={previewAction} onResume={previewAction} onReactionUpdated={previewAction} externalPreview={{
      ...externalOrdersPreview,
      orders,
      async matchReceipt(id, details) {
        const order = orders.find(row => row.uniqid === id && row.externalBoost.provider === "solarix");
        if (!order || details.orderRef !== id || details.providerOrderId !== "sample-solarix") throw new Error("The sample SolarixAIO order could not be verified.");
        const completed = { ...order, added: order.amount, status: "COMPLETED" };
        const verified = await externalOrdersPreview.readReceipt(completed);
        if (verified.provider !== "solarix") throw new Error("The sample SolarixAIO order could not be verified.");
        setOrders(current => current.map(row => row.uniqid === id ? completed : row));
        return verified.receipt;
      }
    }} />;
}

const sampleProfile = async () => ({ username: "admin", role: "Administrator", signedInAt: "2026-11-22T09:00:00Z", expiresAt: "2026-11-22T21:00:00Z", passwordUpdatedAt: null });
const samplePasswordChange = async () => ({ changed: true, passwordUpdatedAt: new Date().toISOString() });
function ProfileExample() {
  const [open, setOpen] = useState(false);
  return <><ProfileAvatarButton username="admin" open={open} onClick={() => setOpen(true)} />{open ? <ProfileDialog onClose={() => setOpen(false)} loadProfile={sampleProfile} savePassword={samplePasswordChange} /> : null}</>;
}

const stockPreviewCategory: CommunityStockCategory = { id: "preview", name: "OAuth Online", joinMethods: ["create_invite"], isPeriodic: true, checkReplacementEnabled: true, reactionUseEnabled: true, publicLeaveAllEnabled: false, iconName: "users", colorKey: "violet", createdAt: "2026-11-22T00:00:00Z", updatedAt: "2026-11-22T00:00:00Z", summary: { joined: 0, authorized: 24, ready: 21, alreadyMember: 0, failed: 2 } };
const stockPreviewMembers: CommunityJoinRecord[] = [0, 1, 2].map(index => ({ id: `sample-${index}`, username: `sample_member_${index + 1}`, displayName: ["Alex Morgan", "Riley Quinn", "Taylor Parker"][index], avatarUrl: null, status: index === 1 ? "failed" : "authorized", details: index === 1 ? "Account authorization needs attention." : null, sortPosition: index, authorizedAt: "2026-11-22T09:00:00Z", joinedAt: null, stockType: "preview", onlinerConnected: index === 0, onlinerAccountId: null, onlinerConnectionState: index === 0 ? "connected" : null, onlinerLastError: null, onlinerRichPresenceEnabled: index === 0, joinedServerCount: index, hasStoredAccountToken: true }));
function MembersStockExample() {
  const previewClick = () => toast.success("Sample action previewed");
  const [category, setCategory] = useState("preview");
  const [selected, setSelected] = useState<string[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [revealed, setRevealed] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  return <div className="members-stock-workspace">
    <MembersStockHeader ready={250} total={300} actions={<><Button size="sm" variant="secondary" onClick={() => setImportOpen(true)}>Import stock</Button><Button size="sm" onClick={previewClick}><Plus className="h-4 w-4" />Add account</Button></>} />
    <section className="members-stock-pools"><div className="members-stock-section-heading"><h3>Member pools<span>2</span></h3><Button size="sm" variant="accentGhost" onClick={previewClick}><Plus className="h-3.5 w-3.5" />New category</Button></div><div className="members-stock-categories">{[stockPreviewCategory, { ...stockPreviewCategory, id: "offline", name: "OAuth Offline", isPeriodic: false }].map(item => <MembersStockCategory key={item.id} category={item} selected={category === item.id} icon={<Users className="h-4 w-4" />} indicators={null} onSelect={() => { setCategory(item.id); setSelected([]); setOpen(null); }} actions={<Button size="icon-sm" variant="ghost" title="Edit sample category" onClick={previewClick}><ShieldCheck className="h-3.5 w-3.5" /></Button>} />)}</div></section>
    <MembersStockSummary total={26} available={21} active={24} inactive={2} />
    <section className="app-panel members-stock-list"><header className="members-stock-list-heading"><h3>Stock members<Badge variant="secondary">3</Badge></h3><Button size="sm" variant="secondary" onClick={previewClick}><RefreshCw className="h-3.5 w-3.5" />Refresh</Button></header><div className="members-stock-selection"><span>{selected.length ? `${selected.length} selected` : "Select members to see bulk actions"}</span></div>{selected.length ? <MembersStockBulkActions connection={<><Button size="sm" variant="secondary" onClick={previewClick}><RadioTower className="h-3.5 w-3.5" />Connect</Button><Button size="sm" variant="secondary" title="Reconnect selected accounts using their assigned proxies" onClick={previewClick}><RefreshCw className="h-3.5 w-3.5" />Re-connect</Button><Button size="sm" variant="dangerGhost" onClick={previewClick}>Disconnect</Button></>} transfer={<div className="community-member-transfer-actions"><FilterDropdown label="Transfer destination" showLabel={false} className="community-member-filter community-member-transfer-picker" value="offline" options={[{ value: "offline", label: "To: OAuth Offline" }]} onChange={previewClick} /><Button size="sm" variant="secondary" onClick={previewClick}>Transfer</Button></div>} remove={<Button size="sm" variant="dangerGhost" onClick={previewClick}>Delete selected</Button>} tokens={<><Button size="sm" variant="secondary" onClick={previewClick}>Access tokens</Button><Button size="sm" variant="secondary" onClick={previewClick}>User tokens</Button></>} order={<>{["Top", "Up", "Down", "Bottom"].map(label => <Button key={label} size="sm" variant="secondary" onClick={previewClick}>{label}</Button>)}</>} /> : null}<div role="list">{stockPreviewMembers.map(record => <MembersStockRow key={record.id} record={record} selected={selected.includes(record.id)} onSelect={checked => setSelected(ids => checked ? [...ids, record.id] : ids.filter(id => id !== record.id))} open={open === record.id} onToggle={() => setOpen(value => value === record.id ? null : record.id)} badges={<MembersStockBadges record={record} />} actions={<Button size="icon-sm" variant="dangerGhost" title="Remove sample member" onClick={previewClick}><Trash2 className="h-3.5 w-3.5" /></Button>}><MembersStockMetadata accountId={record.id} authorizedAt={record.authorizedAt} />{record.details ? <p>{record.details}</p> : null}<div className="members-stock-secrets"><MembersStockSecret label="Access token" username={record.username} value={revealed === record.id ? "sample-preview-token" : undefined} busy={false} disabled={false} onToggle={() => setRevealed(value => value === record.id ? null : record.id)} onCopy={previewClick} /><MembersStockSecret label="User token" username={record.username} value={undefined} busy={false} disabled={false} onToggle={previewClick} onCopy={previewClick} /></div></MembersStockRow>)}</div></section>
    {importOpen ? <MembersStockImportDialog busy={false} category="Sample category" onClose={() => setImportOpen(false)}><p className="ui-ref-hint">Sample import window. No accounts are imported.</p></MembersStockImportDialog> : null}
  </div>;
}

function BoostStockShuffleExample() {
  const previewClick = () => toast.success("Sample action previewed.");
  const [tokens, setTokens] = useState(["Sample token 01", "Sample token 02", "Sample token 03", "Sample token 04", "Sample token 05", "Sample token 06"]);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checked, setChecked] = useState(false);
  useEffect(() => {
    if (!checking) return;
    const timer = window.setTimeout(() => { setChecked(true); setChecking(false); }, 1500);
    return () => window.clearTimeout(timer);
  }, [checking]);
  const sampleResult = (token: string): BoostTokenCheck | undefined => {
    if (!checking && !checked) return undefined;
    const status = checking ? "running" : token.endsWith("02") ? "locked" : token.endsWith("03") ? "invalid" : "valid";
    return { status, startedAt: "2026-12-13T12:00:00Z", submittedTokenPreview: `…ab${token.slice(-2)}` };
  };
  return <div className="ui-ref-stack">
    <label className="ui-ref-row"><Switch checked={busy} onCheckedChange={setBusy} aria-label="Preview stock shuffling" /><span>Preview shuffling state</span></label>
    <div className="boost-workbench app-panel">
      <div className="stock-selection-bar has-selection"><span className="stock-select-all">6 selected</span><div className="stock-selection-actions">
        <Button size="xs" variant="secondary" onClick={previewClick}><Copy className="h-3.5 w-3.5" />Copy</Button>
        <BoostTokenCheckSelectedButton count={tokens.length} busy={checking} disabled={busy} onCheck={() => setChecking(true)} />
        <BoostStockShuffleButton count={tokens.length} busy={busy} disabled={checking} onShuffle={() => setTokens(current => {
          const next = [...current];
          for (let index = next.length - 1; index > 0; index--) {
            const other = Math.floor(Math.random() * (index + 1));
            [next[index], next[other]] = [next[other], next[index]];
          }
          if (next.every((token, index) => token === current[index])) next.push(next.shift()!);
          return next;
        })} />
        <Button size="xs" variant="secondary" disabled={busy || checking} onClick={previewClick}><CheckCircle2 className="h-3.5 w-3.5" />Mark used</Button>
        <Button size="xs" variant="dangerGhost" disabled={busy || checking} onClick={previewClick}><Trash2 className="h-3.5 w-3.5" />Remove</Button>
      </div></div>
      <ol className="stock-token-list">{tokens.map((token, index) => <li key={token} className="is-selected">
        <input type="checkbox" checked readOnly aria-label={`Selected sample token ${index + 1}`} />
        <span className="stock-token-index">{String(index + 1).padStart(2, "0")}</span>
        <code>{token}</code>
        <span className="boost-token-tools boost-checked-token-tools">
          <BoostStockStatus tone="success">Ready</BoostStockStatus>
          <BoostTokenCheckBadge check={sampleResult(token)} />
          <span className="community-member-row-actions">
            <Button size="icon-sm" variant="ghost" className="stock-row-action" aria-label={`Copy sample token ${index + 1}`} onClick={previewClick}><Copy className="h-3.5 w-3.5" /></Button>
            <Button size="icon-sm" variant="ghost" className="stock-row-action" disabled={checking || busy} aria-label={`Check sample token ${index + 1}`} onClick={previewClick}><ShieldCheck className="h-3.5 w-3.5" /></Button>
          </span>
        </span>
      </li>)}</ol>
    </div>
    <div className="ui-ref-row"><BoostStockShuffleButton count={1} onShuffle={previewClick} /><span className="ui-ref-hint">Select at least two tokens. Sample data only.</span></div>
  </div>;
}

function BoostStockLoadingExample() {
  const [loading, setLoading] = useState(true);
  const [duration, setDuration] = useState(1);
  return <div className="ui-ref-stack">
    <Switch checked={loading} onCheckedChange={setLoading} aria-label="Preview stock loading" />
    <fieldset className="service-selector">
      <legend className="field-label">Boost stock source</legend>
      <div className="service-grid boost-duration-grid">
        {[1, 3].map(months => <label key={months} className={`service-option${duration === months ? " is-selected" : ""}`} data-service={`boost-duration-${months}`}>
          <input className="sr-only" type="radio" name="previewBoostDuration" checked={duration === months} disabled={loading} onChange={() => setDuration(months)} />
          <span className="service-option-head" aria-hidden="true"><span className="service-option-icon"><span className="text-sm font-semibold">{months}M</span></span><span className="service-option-state">{duration === months ? "Selected" : "02"}</span></span>
          <span className="service-option-title">{months} Month</span>
          <BoostStockCounts loading={loading} tokens={months === 1 ? 60 : 20} boosts={months === 1 ? 120 : 40} requiredTokens={7} />
        </label>)}
      </div>
    </fieldset>
  </div>;
}

function ConsoleLoginExample() {
  const [state, setState] = useState("ready");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  return <div className="ui-ref-stack"><FilterDropdown label="Sign-in preview state" value={state} onChange={setState} options={[{ value: "ready", label: "Ready" }, { value: "loading", label: "Signing in" }, { value: "invalid", label: "Invalid credentials" }, { value: "connection", label: "Connection error" }]} /><ConsoleLoginCard username={username} password={password} onUsernameChange={setUsername} onPasswordChange={setPassword} loading={state === "loading"} error={state === "invalid" ? "Username or password is incorrect." : state === "connection" ? "Could not connect. Please try again." : ""} onSubmit={event => { event.preventDefault(); setState("invalid"); }} /><p className="ui-ref-hint">Sample form only. No sign-in requests are sent.</p></div>;
}

function BoostServiceExample() {
  const [provider, setProvider] = useState<BoostServiceChoice>("salta7");
  const [disabled, setDisabled] = useState(false);
  const [rotating, setRotating] = useState(false);
  return <div className="ui-ref-stack"><div className="ui-ref-row"><Switch checked={disabled} onCheckedChange={setDisabled} aria-label="Preview disabled boost services" /><label className="ui-ref-row"><Switch checked={rotating} onCheckedChange={checked => { setRotating(checked); if (checked) setProvider("salta7"); }} aria-label="Preview Rotating boost services" /><span>Rotating stock</span></label></div><BoostServiceField value={provider} onChange={setProvider} disabled={disabled} rotating={rotating} useProxy={!rotating} /></div>;
}

function SolarixDeliveryExample() {
  const solarix = useSolarix();
  const refreshStock = solarix?.refreshStock;
  useEffect(() => { refreshStock?.(); }, [refreshStock]);
  return <div className="ui-ref-stack">
    {solarix?.stock ? <SolarixStockSummary stock={solarix.stock} /> : <Skeleton className="h-24 w-full" />}
    <div className="ui-ref-row"><Button type="button" size="sm" disabled={!solarix?.stock || solarix.loading}
      onClick={() => solarix?.startOrder({ invite: "discord.gg/sample", amount: 14, duration: "1m" })}>Create sample order</Button></div>
  </div>;
}

function SolarixExample() {
  const [outcome, setOutcome] = useState<SolarixPreviewOutcome>("success");
  return <div className="ui-ref-stack"><FilterDropdown label="Sample result" value={outcome} onChange={value => setOutcome(value as SolarixPreviewOutcome)}
    options={[{ value: "success", label: "Completed" }, { value: "partial", label: "Partial delivery" }, { value: "uncertain", label: "Unconfirmed result" }]} />
    <SolarixProvider key={outcome} preview previewOutcome={outcome}><SolarixDeliveryExample /></SolarixProvider></div>;
}

function MacBoostsStockExample() {
  const [selected, setSelected] = useState<MacBoostsType>("1m");
  const [loading, setLoading] = useState(false);
  const [checkedAt, setCheckedAt] = useState("2026-01-01T00:00:00Z");
  return <div className="ui-ref-stack">
    <div className="ui-ref-row"><Switch checked={loading} onCheckedChange={setLoading} aria-label="Preview mBoosts stock loading" /><span>Loading</span></div>
    <MacBoostsStockField selected={selected} onSelect={setSelected} loading={loading} error="" onRefresh={() => { setCheckedAt(new Date().toISOString()); toast.success("Sample stock refreshed"); }}
      stock={loading ? null : { configured: true, blocked: false, allowOddQuantity: true, balanceUsd: 20, checkedAt,
        products: [
          { id: "1m", label: "1 Month", stockBoosts: 48, pricePerBoost: 0.24 },
          { id: "3m", label: "3 Month", stockBoosts: 32, pricePerBoost: 0.52 },
          { id: "2weeks", label: "2 Weeks", stockBoosts: 0, pricePerBoost: 0.18 },
          { id: "serverboost", label: "Server Boosts", stockBoosts: 0, pricePerBoost: 0.1 }
        ] }} />
  </div>;
}

function MacBoostsDeliveryExample() {
  const [outcome, setOutcome] = useState<MacBoostsReceipt["status"]>("completed");
  const [receipt, setReceipt] = useState<MacBoostsReceipt | null>(null);
  const target = { invite: "https://discord.gg/sample", amount: 8, packageLabel: "1 Month", guildName: "Sample server" };
  function showResult(status: MacBoostsReceipt["status"]) {
    setReceipt({ id: "macboosts-preview", input: { invite: target.invite, amount: target.amount, boostType: "1m", pricePerBoost: 0.24 },
      itemLabel: target.packageLabel, orderId: "RSL-sample-delivery", status,
      added: status === "completed" ? target.amount : status === "partial" ? 5 : 0,
      failed: status === "failed" ? target.amount : status === "partial" ? 3 : 0,
      message: status === "uncertain" ? "mBoosts is still confirming the result. Check the saved order before placing another." : "Waiting for mBoosts to confirm the order." });
  }
  return <div className="ui-ref-row">
    <FilterDropdown label="Sample mBoosts result" value={outcome} onChange={value => setOutcome(value as MacBoostsReceipt["status"])}
      options={[{ value: "completed", label: "Completed" }, { value: "running", label: "In progress" }, { value: "partial", label: "Partial delivery" }, { value: "failed", label: "Failed" }, { value: "uncertain", label: "Unconfirmed result" }]} />
    <Button type="button" size="sm" onClick={() => showResult(outcome)}>View sample mBoosts delivery</Button>
    {receipt ? <MacBoostsDeliveryDialog receipt={receipt} submittedTarget={target} error="" onClose={() => setReceipt(null)} onCheck={() => showResult("completed")} /> : null}
  </div>;
}

function DirectJoinServiceExample() {
  const [provider, setProvider] = useState<CommunityDirectProvider>("salta7");
  const [disabled, setDisabled] = useState(false);
  return <div className="ui-ref-stack"><div className="ui-ref-row"><Switch checked={disabled} onCheckedChange={setDisabled} aria-label="Preview disabled join services" /><span>Disabled</span></div><BoostServiceField purpose="join" value={provider} onChange={setProvider} disabled={disabled} /></div>;
}

function OrderAgeRestrictionExample() {
  const [open, setOpen] = useState(false);
  const [unknown, setUnknown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [longContent, setLongContent] = useState(false);
  return <div className="ui-ref-row">
    <Switch checked={unknown} onCheckedChange={setUnknown} aria-label="Preview unknown age restriction" /><span className="ui-ref-hint">Status unavailable</span>
    <Switch checked={longContent} onCheckedChange={setLongContent} aria-label="Preview long age warning content" /><span className="ui-ref-hint">Long content</span>
    <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>Preview age warning</Button>
    {open ? <OrderAgeRestrictionWarning service={longContent ? "Online members with an unusually long category name" : "Server boosts"} amount={14} invite={longContent ? "https://discord.gg/a-very-long-sample-invite-code-for-mobile-layout" : "discord.gg/sample"} unknown={unknown} busy={busy} onClose={() => setOpen(false)} onConfirm={() => {
      setBusy(true); window.setTimeout(() => { setBusy(false); setOpen(false); toast.success("Sample warning acknowledged. No order was created."); }, 1500);
    }} /> : null}
  </div>;
}

function RotatingStockTransferExample() {
  const [stock, setStock] = useState({ oneMonth: 6, threeMonth: 12 });
  const [fail, setFail] = useState(false);
  return <div className="ui-ref-stack">
    <div className="ui-ref-row"><Switch checked={fail} onCheckedChange={setFail} aria-label="Preview transfer error" /><span className="ui-ref-hint">Transfer error</span><Button size="xs" variant="secondary" onClick={() => setStock({ oneMonth: 6, threeMonth: 12 })}>Reset sample stock</Button></div>
    <RotatingBoostStockPanel accounts={[]} availableOneMonth={stock.oneMonth} availableThreeMonth={stock.threeMonth} loading={false} error="" onRefresh={() => toast.success("Sample stock refreshed.")}
      onMove={async (count, duration = 3) => {
        await new Promise(resolve => window.setTimeout(resolve, 600));
        if (fail) throw new Error("Sample transfer failed. Your selected source and count are retained.");
        return { accounts: [], stock: { ...stock, [duration === 1 ? "oneMonth" : "threeMonth"]: (duration === 1 ? stock.oneMonth : stock.threeMonth) - count } };
      }}
      onChange={(_accounts, next) => { setStock(next); toast.success("Sample stock transferred."); }} />
  </div>;
}

function RotatingDurationExample() {
  const [days, setDays] = useState("30");
  const [selected, setSelected] = useState(true);
  const [disabled, setDisabled] = useState(false);
  return <div className="ui-ref-stack">
    <div className="ui-ref-row"><Switch checked={selected} onCheckedChange={setSelected} aria-label="Preview Rotating selected" /><span className="ui-ref-hint">Rotating selected</span><Switch checked={disabled} onCheckedChange={setDisabled} aria-label="Preview disabled Rotating duration" /><span className="ui-ref-hint">Disabled</span></div>
    <div className="service-grid boost-duration-grid">
      <div className={`community-category-choice boost-stock-choice${selected ? " is-expanded" : ""}`}>
        <label className={`service-option${selected ? " is-selected" : ""}`} data-service="boost-rotating">
          <input className="sr-only" type="radio" name="previewRotatingStock" aria-label="Rotating stock preview" checked={selected} disabled={disabled} onChange={() => setSelected(true)} />
          <span className="service-option-head" aria-hidden="true"><span className="service-option-icon"><RefreshCw className="h-5 w-5" /></span><span className="service-option-state">{selected ? "Selected" : "Select"}</span></span>
          <span className="service-option-title">Rotating</span>
          <BoostStockCounts tokens={20} boosts={40} requiredTokens={1} />
        </label>
        {selected ? <RotatingDurationField value={days} onChange={setDays} disabled={disabled} /> : null}
      </div>
    </div>
  </div>;
}

function BotSyncProgressExample() {
  const [state, setState] = useState("running");
  const [compact, setCompact] = useState(false);
  const [modal, setModal] = useState(false);
  const [failures, setFailures] = useState("3");
  const [routeMode, setRouteMode] = useState("authorization");
  const [pauseType, setPauseType] = useState("timeout");
  const samples = [
    { userId: "123456789012345678", message: "Discord OAuth authorization failed (HTTP 403): You need to verify your account in order to perform this action." },
    { userId: "123456789012345679", message: "Gateway session fallback closed before READY (code 4004)." },
    { userId: "123456789012345680", message: "Gateway session fallback timed out." }
  ];
  const failed = Number(failures);
  const processed = state === "completed" ? 750 : 250;
  const errors = Array.from({ length: Math.min(failed, 25) }, (_, index) => ({ ...samples[index % samples.length], userId: String(123456789012345678n + BigInt(index)) }));
  const pauseSamples = {
    timeout: { kind: "timeout", code: "ETIMEDOUT", message: "OAuth token refresh paused: The account's proxy request timed out. (ETIMEDOUT) Check the account's proxy before resuming." },
    rate_limit: { kind: "rate_limit", httpStatus: 429, retryAfterSeconds: 30, message: "OAuth token refresh paused: Discord rate limited the request. (HTTP 429) Retry after 30s." },
    proxy_gateway: { kind: "proxy_gateway", source: "proxy_connect", proxyTunnelStatus: 502, httpStatus: 502, message: "OAuth token refresh paused: The proxy rejected the CONNECT tunnel. The OAuth request did not reach Discord. (HTTP 502) Check the account's proxy before resuming." },
    upstream: { kind: "upstream", source: "discord_response", proxyTunnelStatus: 200, httpStatus: 502, message: "OAuth token refresh paused: The Discord HTTPS endpoint returned an error after the proxy tunnel was established. (HTTP 502) Retry later; the proxy tunnel was established." }
  };
  const selectedFailure = pauseType !== "earlier" ? pauseSamples[pauseType as keyof typeof pauseSamples] : undefined;
  const accountFailure = selectedFailure ? { userId: "123456789012345681", stage: "oauth_refresh", transport: "proxy", recordedAt: "2026-12-04T02:00:00Z", ...selectedFailure,
    message: selectedFailure.message.replace(" paused:", " failed:").replace(/(?:Check the account's proxy before resuming\.|Retry after 30s\.|Retry later; the proxy tunnel was established\.)$/, "This account was skipped; sync will continue with the next account.") } : undefined;
  if (accountFailure && errors.length) errors[0] = { userId: accountFailure.userId, message: accountFailure.message };
  const pauseReason = state === "paused" && pauseType !== "earlier" ? { userId: "123456789012345681", kind: "configuration", stage: "unknown", transport: "none", recordedAt: "2026-12-04T02:00:00Z", message: "Authorization paused: The bot or stock configuration is unavailable or changed. Review the connection before resuming." } : undefined;
  const job: BotSyncJob = { id: "preview-sync-panel", clientId: "1544546102458720276", categoryId: "online", categoryName: "OAuth Online", status: state === "stopping" ? "cancelled" : state as BotSyncJob["status"], stopping: state === "stopping", total: 750, processed, succeeded: processed - failed, failed, estimatedRemainingSeconds: 5400, details: state === "paused" ? pauseReason?.message || "Authorization is temporarily unavailable. Wait before resuming." : undefined, pauseReason, errors };
  const route: BotSyncRoute = { userId: "123456789012345681", mode: routeMode === "refresh_proxy" ? "refresh" : routeMode as BotSyncRoute["mode"], transport: ["authorization", "refresh_proxy"].includes(routeMode) ? "proxy" : routeMode === "refresh" ? "server" : "none", source: routeMode === "refresh_proxy" ? "linked" : routeMode === "authorization" ? "pool" : routeMode === "refresh" ? "server" : "none", endpoint: ["authorization", "refresh_proxy"].includes(routeMode) ? "203.0.113.24:8080" : null, status: state === "paused" ? "paused" : state === "completed" ? "succeeded" : "running", updatedAt: "2026-11-26T02:00:00Z", failure: pauseReason };
  if (routeMode !== "unknown") job.route = route;
  job.routes = routeMode === "unknown" ? [] : [
    { ...route, status: state === "paused" ? "paused" : accountFailure ? "failed" : "succeeded", failure: state === "paused" ? pauseReason : accountFailure },
    { ...route, userId: "123456789012345680", mode: "refresh", transport: "server", source: "server", endpoint: null, status: "succeeded", failure: undefined },
    { ...route, userId: "123456789012345679", mode: "unavailable", transport: "none", source: "none", endpoint: null, status: "failed", failure: undefined }
  ];
  return <div className="ui-ref-stack"><div className="ui-ref-row"><FilterDropdown label="Sync state" value={state} onChange={setState} options={["loading", "queued", "running", "paused", "stopping", "cancelled", "completed"].map(value => ({ value, label: value }))} /><FilterDropdown label="Connection sample" value={routeMode} onChange={setRouteMode} options={[{ value: "authorization", label: "New OAuth via proxy" }, { value: "refresh_proxy", label: "Refresh via account proxy" }, { value: "refresh", label: "Refresh via server" }, { value: "reused", label: "Saved permission" }, { value: "unavailable", label: "No proxy" }, { value: "unknown", label: "Earlier job" }]} /><FilterDropdown label="Account error" value={pauseType} onChange={setPauseType} options={[{ value: "timeout", label: "Proxy timeout" }, { value: "rate_limit", label: "Discord 429" }, { value: "proxy_gateway", label: "Proxy CONNECT 502" }, { value: "upstream", label: "Discord HTTPS 502" }, { value: "earlier", label: "Earlier pause" }]} /><FilterDropdown label="Failure sample" value={failures} onChange={setFailures} options={[{ value: "1", label: "1 failure" }, { value: "3", label: "3 failures" }, { value: "31", label: "31 failures · 25 saved" }, { value: "113", label: "113 failures · 25 saved" }]} /><Button type="button" variant="secondary" size="xs" onClick={() => setCompact(value => !value)}>{compact ? "Full width" : "Narrow preview"}</Button><Button type="button" variant="secondary" size="xs" onClick={() => setModal(true)}>Preview sync modal</Button></div><div style={{ width: "100%", maxWidth: compact ? 340 : undefined }}>{state === "loading" ? <BotSyncSkeleton /> : <BotSyncProgress key={`${state}:${failures}`} job={job} categoryName="OAuth Online" />}</div>{modal ? <BotSettingsDialog title="Members 01 · Sync accounts" onClose={() => setModal(false)}><div className="settings-card-body bot-sync-body">{state === "loading" ? <BotSyncSkeleton /> : <BotSyncProgress job={job} categoryName="OAuth Online" />}</div><footer className="settings-card-footer"><Button type="button" variant="secondary" size="sm" onClick={() => setModal(false)}>Close</Button></footer></BotSettingsDialog> : null}</div>;
}

function BotSyncProxyExample() {
  const samples = Array.from({ length: 3 }, (_, index) => String(123456789012345678n + BigInt(index)));
  const [ids, setIds] = useState(samples);
  const [state, setState] = useState("ready");
  const [narrow, setNarrow] = useState(false);
  return <div className="ui-ref-stack">
    <div className="ui-ref-row"><FilterDropdown label="Missing proxy state" value={state} onChange={value => { setState(value); setIds(samples); }} options={[{ value: "ready", label: "Needs proxies" }, { value: "saving", label: "Saving" }, { value: "error", label: "Save error" }, { value: "locked", label: "Sync in progress" }]} /><Button type="button" variant="secondary" size="xs" onClick={() => setNarrow(value => !value)}>{narrow ? "Full width" : "Narrow preview"}</Button></div>
    <div style={{ width: "100%", maxWidth: narrow ? 340 : undefined }} className="ui-ref-stack">
      {ids.length ? <BotSyncProxyWarning key={`${state}:${ids.join(",")}`} count={ids.length} accountIds={ids} saving={state === "saving"} locked={state === "locked"} onSave={proxies => { if (state !== "error") setIds(current => current.filter(id => !proxies.some(proxy => proxy.userId === id))); }} /> : <p className="settings-field-note" role="status">Proxies saved. Sync is ready.</p>}
      {state === "error" ? <div className="settings-load-error app-panel-soft" role="alert">Could not save account proxies. Check the entries and retry.</div> : null}
    </div>
  </div>;
}

function BotSyncCenterExample() {
  const [state, setState] = useState("running");
  const [clicks, setClicks] = useState(0);
  const items: BotSyncCenterItem[] = [
    { job: { id: "preview-karpuz", clientId: "1544546102458720276", botName: "Karpuz", categoryName: "OAuth Online", status: state === "completed" ? "completed" : state === "paused" ? "paused" : "running", total: 2490, processed: state === "completed" ? 2490 : 1035, succeeded: state === "completed" ? 2416 : 961, failed: 74, estimatedRemainingSeconds: 6360, errors: [], updatedAt: "2026-11-26T09:00:00Z" }, stale: state === "stale" },
    { job: { id: "preview-seftali", clientId: "1544546102458720277", botName: "Şeftali", categoryName: "OAuth Online", status: state === "completed" ? "completed" : "running", total: 2177, processed: state === "completed" ? 2177 : 1601, succeeded: state === "completed" ? 2056 : 1480, failed: 121, estimatedRemainingSeconds: 8700, errors: [], updatedAt: "2026-11-26T09:00:00Z" }, stale: state === "stale" }
  ];
  return <div className="ui-ref-stack"><FilterDropdown label="Sync notification preview" value={state} onChange={setState} options={[{ value: "running", label: "Two active syncs" }, { value: "paused", label: "Paused and running" }, { value: "stale", label: "Reconnecting" }, { value: "completed", label: "Completed results" }]} /><div className="ui-ref-row"><BotSyncCenter items={items} preview /><Button type="button" variant="secondary" size="sm" onClick={() => showBotSyncToast({ ...items[0].job, id: "preview-stopped-toast", botName: "Şeftali", status: "cancelled", stopping: false, succeeded: 0, failed: 1 }, false, true)}>Preview stopped toast</Button><Button type="button" variant="secondary" size="sm" onClick={() => setClicks(value => value + 1)}>Page action · {clicks}</Button></div><p className="ui-ref-hint">Hover the sync icon to view progress. Move away to collapse; keyboard and touch controls also work.</p></div>;
}

function StockNavigationExample() {
  const [category, setCategory] = useState<"boosts" | "offline">("boosts");
  return <StockWorkspace category={category} onCategoryChange={setCategory} heading={<h3 className="app-title">Inventory</h3>}><div className="app-panel p-5"><h2 className="app-title">{category === "boosts" ? "Boost inventory" : "Members Stock"}</h2><p className="ui-ref-hint">Sample inventory content</p></div></StockWorkspace>;
}

function SettingsExample() {
  const [autoConvertInvites, setAutoConvertInvites] = useState(false);
  const [saltaConfigured, setSaltaConfigured] = useState(false);
  const [saltaKey, setSaltaKey] = useState("");
  const [config, setConfig] = useState({ configured: true, stored: true, clientId: "123456789012345678", guildId: "234567890123456789", hasClientSecret: true, hasBotToken: true, guildName: "Sample Members server", botName: "Members", botAvatarUrl: "https://cdn.discordapp.com/embed/avatars/0.png", authorizedAccounts: 6895, activeAccounts: 5997, deliveredMembers: 8900, totalOrders: 20, activeOrders: 2, pendingMembers: 300, processOrders: 1, processMembers: 150, activeGuildCount: 3, activeGuildCountExact: true, botVerified: true, serverLimit: 100 });
  const [draft, setDraft] = useState({ clientId: config.clientId, guildId: config.guildId, clientSecret: "", botToken: "" });
  const [configured, setConfigured] = useState(true);
  const [key, setKey] = useState("");
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const guilds = Array.from({ length: 3 }, (_, index) => ({ id: `23456789012345678${index}`, name: `Sample server ${index + 1}`, iconUrl: null, configured: index === 0, activeOrderCount: 0, activeOrderStatuses: [] }));
  return <SettingsWorkspace integrationPreview loading={false} onRefresh={() => toast.success("Sample connection status refreshed")}
    inviteConversion={{ enabled: autoConvertInvites, onChange: setAutoConvertInvites }}
    members={{ config, draft, onDraftChange: setDraft, saving: false, onSave: (event) => { event.preventDefault(); setConfig({ ...config, configured: true, stored: true, clientId: draft.clientId, guildId: draft.guildId, hasClientSecret: true, hasBotToken: true }); setDraft({ ...draft, clientSecret: "", botToken: "" }); toast.success("Sample settings saved"); }, onRemove: () => { setConfig({ ...config, configured: false, stored: false, hasClientSecret: false, hasBotToken: false, clientId: "", guildId: "" }); setDraft({ clientId: "", guildId: "", clientSecret: "", botToken: "" }); } }}
    dcord={{ configured, draft: key, onDraftChange: setKey, saving: false, onSave: (event) => { event.preventDefault(); setConfigured(true); setKey(""); toast.success("Sample key saved"); }, onRemove: () => { setConfigured(false); setKey(""); } }}
    salta7={{ configured: saltaConfigured, draft: saltaKey, onDraftChange: setSaltaKey, saving: false, checking: false, onSave: event => { event.preventDefault(); setSaltaConfigured(true); setSaltaKey(""); toast.success("Sample Salta7 key saved"); }, onRemove: () => setSaltaConfigured(false), onCheck: () => toast.success("Sample Salta7 connection checked") }}
    guilds={{ items: guilds, selected, onSelectionChange: setSelected, loading: false, leaving: false, progress: null, onOpen: () => {}, onRefresh: () => toast.success("Sample servers refreshed"), onLeave: () => toast.success("Sample server action previewed") }}
  />;
}

function OrderBotFieldExample() {
  const [name, setName] = useState("Karpuz");
  const [assignment, setAssignment] = useState("automatic");
  const order = { botName: assignment === "unnamed" || assignment === "none" ? undefined : name, botApplicationId: "123456789012345678", automaticBot: assignment === "automatic" || assignment === "unnamed", customBot: assignment === "custom", joinMethod: assignment === "directly" ? "directly" as const : "create_invite" as const };
  return <div className="ui-ref-stack">
    <div className="settings-field-grid"><label className="settings-field"><span className="field-label">Sample bot name</span><Input aria-label="Sample bot name" value={name} onChange={event => setName(event.target.value)} /></label><FilterDropdown label="Sample bot assignment" value={assignment} onChange={setAssignment} options={[{ value: "automatic", label: "Automatic assignment" }, { value: "custom", label: "Custom bot" }, { value: "unnamed", label: "Assigned, name unavailable" }, { value: "none", label: "No bot assignment" }, { value: "directly", label: "Directly, no bot" }]} /></div>
    <div><span className="field-label">Admin order</span><div className="lookup-order-labels"><OrderStatusIndicator status="PROCESS" /><span className="lookup-service-name"><small>Service</small><strong>OAuth Online</strong><code>COMMUNITY-OFFLINE</code></span><OrderBotField order={order} /><span className="lookup-join-method" data-join-method={order.joinMethod}><small>Join method</small><strong><Bot className="h-3.5 w-3.5" />{order.joinMethod === "directly" ? "Directly" : "Create Invite"}</strong></span></div></div>
    <div><span className="field-label">Public Monitor</span><div className="monitor-order-labels"><OrderStatusIndicator status="PROCESS" /><span className="lookup-service-name"><small>Service</small><strong>OAuth Online</strong></span><OrderBotField order={order} /></div></div>
    {assignment === "directly" ? <p className="community-experimental-join-note"><ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />Dcord or Salta7 · No bot required</p> : null}
  </div>;
}

function MonitorOrderIdExample() {
  return <div className="monitor-surface">
    <div className="monitor-identity">
      <span className="monitor-order-mark" aria-hidden="true"><Activity className="h-4 w-4" /></span>
      <div className="monitor-server-copy">
        <h1>Sample server</h1>
        <div className="monitor-order-labels"><OrderStatusIndicator status="COMPLETED" /></div>
      </div>
      <div className="monitor-order-metadata">
        <div className="monitor-order-context">
          <div><CalendarDays className="h-4 w-4" aria-hidden="true" /><span><small>Created</small><strong>Jan 1, 2027, 4:34 AM</strong></span></div>
          <div className="monitor-support-context"><Timer className="h-4 w-4" aria-hidden="true" /><span><small>Expires</small><strong>Mar 1, 2027, 4:34 AM</strong></span></div>
        </div>
        <MonitorOrderId orderId="50ab9410-9820-432a-9026-1f990d090184" />
      </div>
    </div>
  </div>;
}

function ServerAccessWarningsExample({ onPreview }: { onPreview: () => void }) {
  const [checking, setChecking] = useState(false);
  const detectedAt = "2026-12-15T13:00:00Z";
  const samples: (CommunityInviteRestriction | undefined)[] = [
    { source: "guild_settings", detectedAt, invitesDisabledUntil: "2026-12-15T15:00:00Z" },
    { source: "join_response", detectedAt, discordCode: 400002, httpStatus: 403 },
    { source: "guild_settings", detectedAt, invitesDisabled: true },
    undefined
  ];

  return <div className="ui-ref-stack">
    <label className="ui-ref-row"><Switch checked={checking} onCheckedChange={setChecking} aria-label="Preview recheck in progress" /><span>Preview recheck in progress</span></label>
    {samples.map((restriction) => {
      const copy = getCommunityInviteRestrictionCopy(restriction);
      return <div className="ui-ref-stack" key={copy.title}>
        <CommunityInviteRestrictionAlert copy={copy} variant="admin" checking={checking} onCheck={onPreview} />
        <div className="orderdesk ui-ref-order-preview"><CommunityInviteRestrictionAlert copy={copy} variant="orders" checking={checking} onCheck={onPreview} /></div>
      </div>;
    })}
  </div>;
}

function OrderSectionsExample() {
  return <div className="grid min-w-0 gap-4"><OrderDetailsLayout standaloneSections overview={
    <header className="lookup-workspace-header"><div className="lookup-order-identity"><span className="lookup-provider-mark" aria-hidden="true"><Server className="h-4 w-4" /></span><h2>Order overview</h2></div></header>
  } footer={<>
    <OrderDetailDisclosure title="Order & server details" hint="IDs and timestamps" icon={<Server className="h-4 w-4" />}>
      <div className="lookup-technical-grid"><div><span>Order ID</span><strong>sample-order</strong></div><div><span>Server ID</span><strong>123456789012345678</strong></div></div>
    </OrderDetailDisclosure>
    <OrderDetailDisclosure title="Raw order payload" kind="payload" hint="JSON" icon={<FileJson className="h-4 w-4" />}>
      <div className="payload-panel overflow-auto p-4"><pre>{JSON.stringify({ uniqid: "sample-order", status: "COMPLETED" }, null, 2)}</pre></div>
    </OrderDetailDisclosure>
  </>}><div className="lookup-order-sections">
    <ReactionExample />
    <MemberDeliveryPanel completed={25} total={25} status="COMPLETED" actions={<Button type="button" size="sm" variant="accentGhost" onClick={() => toast.success("Sample check previewed")}><ShieldCheck className="h-4 w-4" />Check members</Button>}>
      <div className="community-order-result-list humanizer-results member-delivery-list"><MemberDeliveryAccordion>
        <MemberDeliveryRow item={MEMBER_DELIVERY_SAMPLES[0]} formatTime={() => "Nov 20, 2026, 3:00 PM"} />
      </MemberDeliveryAccordion></div>
    </MemberDeliveryPanel>
  </div></OrderDetailsLayout></div>;
}

function ReactionExample({ locked = false, showCyclePreview = false }: { locked?: boolean; showCyclePreview?: boolean }) {
  const [message, setMessage] = useState("");
  const [count, setCount] = useState(1);
  const [emojis, setEmojis] = useState<string[]>([REACTION_MIXED_VALUE]);
  const [requests, setRequests] = useState<ReactionPanelRequest[]>([]);
  const [feedbackSample, setFeedbackSample] = useState("none");
  const [quotaStage, setQuotaStage] = useState(showCyclePreview ? "initial" : "recurring");
  const [resetsAt] = useState(() => new Date(Date.now() + 86_400_000).toISOString());
  const sampleFailed = feedbackSample === "failed";
  const sampleTime = new Date(Date.now() - (feedbackSample === "stalled" ? 5 * 60_000 : 10_000)).toISOString();
  const sampleMessage = feedbackSample === "retrying" ? "The member connection timed out. Another attempt is queued."
    : feedbackSample === "sending" ? "Sending a member's reaction to Discord."
    : feedbackSample === "connecting" ? "Connecting a member before sending the reaction."
    : "Queued. Waiting for reaction processing.";
  const previewRequests: ReactionPanelRequest[] = feedbackSample === "none" ? requests : [{ id: "feedback-sample", messageLink: "https://discord.com/channels/1/2/3", requestedCount: 1, assignedCount: 1,
    completedCount: 0, failedCount: sampleFailed ? 1 : 0, createdAt: sampleTime, pendingMessage: sampleMessage, pendingWarning: feedbackSample === "retrying",
    failureMessages: sampleFailed ? ["Members cannot access this message or add reactions."] : undefined }];
  const previewCompleted = 15 + previewRequests.reduce((total, request) => total + request.completedCount, 0);
  const previewPending = previewRequests.reduce((total, request) => total + Math.max(0, request.assignedCount - request.completedCount - (request.failedCount ?? 0) - (request.cancelledCount ?? 0)), 0);
  return <div className="ui-ref-stack"><div className="ui-ref-row">{showCyclePreview ? <FilterDropdown label="Allowance preview" value={quotaStage} onChange={setQuotaStage} options={[
    { value: "initial", label: "Initial allowance" }, { value: "recurring", label: "24-hour cycle" }
  ]} /> : null}<FilterDropdown label="Request feedback" value={feedbackSample} onChange={setFeedbackSample} options={[
    { value: "none", label: "Interactive sample" }, { value: "queued", label: "Queued" }, { value: "connecting", label: "Connecting" }, { value: "sending", label: "Sending" },
    { value: "retrying", label: "Retrying after error" }, { value: "stalled", label: "No progress update" }, { value: "failed", label: "Failed" }
  ]} /></div><ReactionPanel collapsible resetsAt={quotaStage === "initial" ? null : resetsAt}
    limit={500} completed={previewCompleted} used={previewCompleted + previewPending} failed={previewRequests.reduce((total, request) => total + (request.failedCount ?? 0), 0)} remaining={Math.max(0, 500 - previewCompleted - previewPending)} eligibleMembers={locked ? 0 : 500}
    requestEnabled={!locked} lockReason={locked ? "No members are currently available to react." : undefined}
    onEditLimit={() => toast.success("Sample reaction settings previewed")} limitActionLabel="Manage reactions"
    messageDraft={message} countDraft={count} selectedEmojis={emojis} saving={false} requests={previewRequests}
    onMessageChange={setMessage} onCountChange={setCount} onEmojiSelectionChange={setEmojis}
    onCancelPending={(id) => { setFeedbackSample("none"); setRequests((current) => current.map((request) => !id || request.id === id ? { ...request, cancelledCount: Math.max(0, request.assignedCount - request.completedCount - (request.failedCount ?? 0)) } : request)); }}
    onSubmit={() => {
      setRequests((current) => [...current, { id: `sample-${current.length}`, messageLink: message, requestedCount: count, assignedCount: count, completedCount: 0, emojis, createdAt: new Date().toISOString() }]);
      setFeedbackSample("none"); toast.success("Sample reaction request previewed");
    }} /></div>;
}

export default function UiKitPage() {
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState("all");
  const [category, setCategory] = useState("members");
  const [status, setStatus] = useState("all");
  const [checked, setChecked] = useState(true);
  const [promotion, setPromotion] = useState(true);
  const [gatewayBeforeAuth, setGatewayBeforeAuth] = useState(false);
  const [switchOn, setSwitchOn] = useState(true);
  const [stockAuthorizationBot, setStockAuthorizationBot] = useState("");
  const [progress, setProgress] = useState(65);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [rotatingRemovalPreview, setRotatingRemovalPreview] = useState(false);
  const search = query.trim().toLowerCase();
  const visibleSections = SECTIONS.filter((section) => `${section.title} ${section.tags}`.toLowerCase().includes(search));
  const visible = (id: typeof SECTIONS[number]["id"]) => visibleSections.some((section) => section.id === id);
  const previewClick = () => toast.success("Sample action previewed");

  return <div className="ui-reference">
    <header className="ui-ref-heading"><div><p className="app-kicker">PULCIP · DESIGN REFERENCE</p><h1>UI Kit</h1><p>The console’s existing components, together in one place.</p></div><Button asChild variant="secondary" size="sm"><Link to="/console?tab=manage"><ArrowLeft className="h-4 w-4" />Back to Orders</Link></Button></header>
    <div className="ui-ref-layout">
      <aside className="ui-ref-sidebar"><div className="app-panel-soft ui-ref-nav-panel">
        <label className="community-member-search"><Search className="h-3.5 w-3.5" aria-hidden="true" /><Input type="search" aria-label="Find a component" placeholder="Find a component…" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
        <nav aria-label="UI Kit sections">{visibleSections.map((section) => <a key={section.id} href={`#${section.id}`}>{section.title}</a>)}</nav>
        <p>Live examples use the same components and CSS as the console. Demo actions only affect these examples.</p>
      </div></aside>
      <div className="ui-ref-content">
        {!visibleSections.length ? <div className="app-panel stock-empty-state"><Search className="h-5 w-5" /><strong>No components found</strong><Button type="button" variant="secondary" size="xs" onClick={() => setQuery("")}>Clear search</Button></div> : null}

        {visible("buttons") ? <Section id="buttons">
          <Example title="Button variants" source="src/components/ui/button.tsx" code={'import { Button } from "@/components/ui/button";\n\n<Button variant="secondary" size="sm">Refresh</Button>\n<Button variant="destructive" size="sm">Remove</Button>\n<Button variant="dangerGhost" size="icon-sm" aria-label="Delete">\n  <Trash2 className="h-3.5 w-3.5" />\n</Button>'}>
            <div className="ui-ref-variant-grid">{BUTTONS.map(({ variant, label }) => <div key={variant}><code>{variant}</code><div className="ui-ref-row"><Button type="button" variant={variant} size="sm" onClick={previewClick}>{label}</Button><Button type="button" variant={variant} size="sm" disabled>Disabled</Button></div></div>)}</div>
            <p className="settings-field-note">Stock checked at 02:55. <Button type="button" variant="link" size="xs" onClick={previewClick}>Refresh stock</Button></p>
          </Example>
          <Example title="Sizes & loading" source="src/components/ui/button.tsx" code={'<Button size="xs">Extra small</Button>\n<Button size="sm">Small</Button>\n<Button>Default</Button>\n<Button size="lg">Large</Button>\n<Button disabled><LoaderCircle className="h-4 w-4 animate-spin" />Saving…</Button>'}>
            <div className="ui-ref-row">{(["xs", "sm", "default", "lg"] as const).map((size) => <Button key={size} type="button" size={size} variant="secondary" onClick={previewClick}>{size}</Button>)}<Button type="button" disabled><LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />Saving…</Button></div>
          </Example>
          <Example title="Customer reaction access" source="src/components/OrderReactionSettingsDialog.tsx · ui/button.tsx" code={'// Manage reactions keeps the disable action separate from limit changes.\n<Button variant="secondary" size="sm" onClick={openSettings}>Enable reactions</Button>\n<Button variant="dangerGhost" size="sm" onClick={disableReactions}>\n  <Power className="h-4 w-4" />Disable reactions\n</Button>\n// Keep existing usage and the 24-hour cycle when re-enabling.'}><div className="ui-ref-row"><Button type="button" variant="secondary" size="sm" onClick={previewClick}>Enable reactions</Button><Button type="button" variant="dangerGhost" size="sm" onClick={previewClick}><Power className="h-4 w-4" />Disable reactions</Button></div></Example>
          <Example title="Members Stock actions" source="src/pages/HomePage.tsx · community-member-row-actions" code={'<span className="community-member-row-actions">\n  <Button size="icon-sm" variant="secondary" className="community-rich-presence-action" aria-label="Rich Presence">\n    <Star className="h-3.5 w-3.5 fill-current" />\n  </Button>\n  <Button size="icon-sm" variant="dangerGhost" aria-label="Disconnect"><Power className="h-3.5 w-3.5" /></Button>\n  <Button size="icon-sm" variant="dangerGhost" aria-label="Delete"><Trash2 className="h-3.5 w-3.5" /></Button>\n</span>'}>
            <div className="ui-ref-row"><StockActions /><Button asChild variant="secondary" size="icon-sm"><a href="#buttons" aria-label="Open example" title="Open example"><ExternalLink className="h-3.5 w-3.5" /></a></Button><span className="ui-ref-hint">Try hover, keyboard focus and the star / power toggles.</span></div>
          </Example>
          <Example title="Leave all action states" source="src/components/AutoLeaveActionButton.tsx" code={'// Place after the standard row actions, with space between the groups.\n<AutoLeaveActionButton state="not-started" disabled={!canStart || !deliverySettled} onStart={openConfirmation} />\n<AutoLeaveActionButton state="running" details="10/200 processed" />\n<AutoLeaveActionButton state="completed" />\n<AutoLeaveActionButton state="failed" details="3 failed" />'}>
            <div className="ui-ref-row"><div className="ui-ref-row"><AutoLeaveActionButton state="not-started" disabled details="Delivery in progress" /><span className="ui-ref-hint">Delivery in progress</span></div>{([{ state: "not-started", label: "Not started" }, { state: "starting", label: "Starting" }, { state: "running", label: "In progress" }, { state: "completed", label: "Finished" }, { state: "failed", label: "Finished with errors" }] as const).map(({ state, label }) => <div className="ui-ref-row" key={state}><AutoLeaveActionButton state={state} onStart={previewClick} /><span className="ui-ref-hint">{label}</span></div>)}</div>
          </Example>
        </Section> : null}

        {visible("tabs") ? <Section id="tabs">
          <Example title="Inventory navigation" source="src/components/StockWorkspace.tsx · SettingsWorkspace.css" code={'<StockWorkspace category={stockCategory} onCategoryChange={setStockCategory}\n  heading={inventoryHeading}>\n  {stockCategory === "boosts" ? boostInventory : membersStock}\n</StockWorkspace>\n// Reuses the Settings sidebar; two tabs above content on narrow screens.'}><StockNavigationExample /></Example>
          <Example title="Compact tabs" source="src/index.css · stock-duration-filter" code={'<div className="stock-duration-filter" role="group" aria-label="Service">\n  <button type="button" className={value === "all" ? "is-active" : ""}\n    aria-pressed={value === "all"} onClick={() => setValue("all")}>All orders</button>\n  <button type="button" className={value === "members" ? "is-active" : ""}\n    aria-pressed={value === "members"} onClick={() => setValue("members")}>Members</button>\n</div>'}>
            <div className="stock-duration-filter" role="group" aria-label="Sample service filter">{[{ value: "all", label: "All orders" }, { value: "members", label: "Members" }, { value: "boosts", label: "Boosts" }].map((item) => <button key={item.value} type="button" className={tab === item.value ? "is-active" : ""} aria-pressed={tab === item.value} onClick={() => setTab(item.value)}>{item.label}</button>)}</div><p className="ui-ref-hint" role="status">Selected: {tab}</p>
          </Example>
          <Example title="Stock category cards" source="src/index.css · stock-category-tabs" code={'<div className="stock-category-tabs" role="group" aria-label="Stock type">\n  <button type="button" className="is-active" aria-pressed="true">\n    <Users className="h-5 w-5" /><span><strong>Members Stock</strong><small>OAuth accounts</small></span>\n  </button>\n</div>'}>
            <div className="stock-category-tabs" role="group" aria-label="Sample stock category">{[{ value: "members", label: "Members Stock", detail: "OAuth accounts", Icon: Users }, { value: "boosts", label: "Boost Stock", detail: "Server boosts", Icon: Gem }].map(({ value, label, detail, Icon }) => <button key={value} type="button" className={category === value ? "is-active" : ""} aria-pressed={category === value} onClick={() => setCategory(value)}><Icon className="h-5 w-5" /><span><strong>{label}</strong><small>{detail}</small></span></button>)}</div>
          </Example>
        </Section> : null}

        {visible("fields") ? <Section id="fields">
          <Example title="Members delivery speed" source="src/components/CommunitySpeedProfileOptions.tsx · shared/community-speed.mjs" code={'<CommunitySpeedProfileOptions value={profile} added={order.added}\n  onChange={(profile, delay) => updateDelay(delay, profile)} disabled={saving} />\n// With Custom, use balanced 3+2 rows; four presets use 4/2/1 columns.\n// Narrow cards wrap to additional rows without horizontal scrolling.\n// creation uses the existing create-order option styles.\n// Balanced Fast progresses by delivered count: members 1–250: 1–6s, 251–400: 30–60s, 401+: 30–300s.'}><MemberSpeedExample /></Example>
          <Example title="Boost services" source="src/components/BoostServiceField.tsx" code={'<BoostServiceField value={provider} onChange={setProvider} disabled={disabled} rotating={rotating} />\n// Panel stock and external services share the same option styles and are separated by a thin divider.'}><BoostServiceExample /></Example>
          <Example title="SolarixAIO stock and delivery" source="src/components/SolarixWorkspace.tsx" code={'// SolarixAIO uses provider stock and shows an order receipt.\n// Stock, confirmation and delivery results are simulated in this preview.'}><SolarixExample /></Example>
          <Example title="mBoosts stock" source="src/components/MacBoostsStockField.tsx" code={'<MacBoostsStockField stock={stock} loading={loading} error={error}\n  selected={packageId} onSelect={setPackageId} onRefresh={refreshStock} />'}><MacBoostsStockExample /></Example>
          <Example title="mBoosts delivery result" source="src/components/BoostDeliveryResult.tsx" code={'<MacBoostsDeliveryDialog receipt={receipt} submittedTarget={target}\n  error={error} onClose={close} onCheck={checkResult} />'}><MacBoostsDeliveryExample /></Example>
          <Example title="Directly join services" source="src/components/BoostServiceField.tsx" code={'<BoostServiceField purpose="join" value={provider} onChange={setProvider} disabled={disabled} />'}><DirectJoinServiceExample /></Example>
          <Example title="Rotating duration" source="src/components/RotatingDurationField.tsx · shared/rotating-duration.mjs" code={'{pool === "rotating" ? <RotatingDurationField value={days} onChange={setDays} disabled={creating} /> : null}\n// Render inside community-category-choice is-expanded, directly after the Rotating service-option.\n// Reuses the Members category amount drawer and stock-duration-filter.\n// Four adjacent boxes: 7 / 14 / 30 / Custom. The fourth box is the numeric Input itself. Default 30.'}><RotatingDurationExample /></Example>
          <Example title="Boost stock loading" source="src/components/BoostStockCounts.tsx" code={'<div className="service-grid boost-duration-grid">\n  {/* Keep the standard card widths for every provider. */}\n  <BoostStockCounts loading={loading} tokens={60} boosts={120} requiredTokens={7} />\n</div>'}>
            <BoostStockLoadingExample />
          </Example>
          <Example title="On/Off switch" source="src/components/ui/switch.tsx · switch.css" code={'<Switch checked={enabled} onCheckedChange={setEnabled} aria-label="Use bot for new orders" />\n// Green On, red Off, sliding thumb; supports keyboard, focus and disabled states.'}><div className="flex flex-wrap items-center gap-3"><Switch checked={switchOn} onCheckedChange={setSwitchOn} aria-label="Sample new-order setting" /><Switch checked disabled onCheckedChange={() => {}} aria-label="Disabled On switch" /><Switch checked={false} disabled onCheckedChange={() => {}} aria-label="Disabled Off switch" /></div></Example>
          <Example title="Inputs & compact search" source="src/components/ui/input.tsx · community-member-search" code={'import { Input } from "@/components/ui/input";\n\n<label><span className="field-label">Server invite</span><Input placeholder="discord.gg/yourcode" /></label>\n<label className="community-member-search">\n  <Search className="h-3.5 w-3.5" />\n  <Input type="search" aria-label="Search members" placeholder="Search username, name or ID…" />\n</label>'}>
            <div className="ui-ref-grid"><label className="ui-ref-field"><span className="field-label">Server invite</span><Input placeholder="discord.gg/yourcode" /></label><label className="ui-ref-field"><span className="field-label">Disabled field</span><Input disabled value="Unavailable" readOnly /></label><label className="community-member-search"><Search className="h-3.5 w-3.5" aria-hidden="true" /><Input type="search" aria-label="Sample member search" placeholder="Search username, name or ID…" /></label></div>
          </Example>
          <Example title="Paired account & proxy inputs" source="src/pages/HomePage.tsx · community-account-paired-fields / community-account-bulk-input" code={'<div className="community-account-paired-fields">\n  <label className="grid min-w-0 gap-2"><span className="field-label">Account tokens</span><textarea className="community-account-bulk-input" /></label>\n  <label className="grid min-w-0 gap-2"><span className="field-label">Auth proxies</span><textarea className="community-account-bulk-input" /></label>\n</div>'}>
            <div className="community-account-paired-fields">
              <label className="grid min-w-0 gap-2"><span className="field-label">Account tokens · one per line</span><textarea className="community-account-bulk-input" aria-label="Example account tokens" placeholder={"token_one\ntoken_two"} spellCheck={false} /></label>
              <label className="grid min-w-0 gap-2"><span className="field-label">Auth proxies · one per line</span><textarea className="community-account-bulk-input" aria-label="Example auth proxies" placeholder={"socks5://user:pass@host:1080\nhttp://user:pass@host:8080"} spellCheck={false} /></label>
            </div>
          </Example>
          <Example title="Themed dropdown & selection" source="src/components/ui/filter-dropdown.tsx" code={'<FilterDropdown label="Delivery status" className="community-member-filter" portal\n  value={status} onChange={setStatus} options={statusOptions} />\n// Long menus stay open while their own list is scrolled.\n<label className="community-member-select-all">\n  <input type="checkbox" checked={selected} onChange={event => setSelected(event.target.checked)} />\n  Select all\n</label>'}>
            <div className="ui-ref-row"><FilterDropdown label="Delivery status" className="community-member-filter" portal value={status} onChange={setStatus} options={[{ value: "all", label: "All delivery statuses" }, ...["In progress", "Needs attention", "New order", "Recovering", "Waiting", "Server access paused", "Paused", "Completed", "Partial delivery", "Error", "Cancelled", "Invalid", "Terminated"].map((label) => ({ value: label, label }))]} /><label className="community-member-select-all"><input type="checkbox" checked={checked} onChange={(event) => setChecked(event.target.checked)} />Select all</label><FilterDropdown label="Disabled dropdown" className="community-member-filter" disabled value="all" onChange={() => {}} options={[{ value: "all", label: "All statuses" }]} /></div>
          </Example>
          <Example title="Option card" source="src/index.css · boost-proxy-toggle" code={'<label className={`boost-proxy-toggle ${enabled ? "is-enabled" : ""}`}>\n  <input type="checkbox" checked={enabled} onChange={event => setEnabled(event.target.checked)} />\n  <span><Star className="h-4 w-4" /></span><strong>Eldorado sale?</strong>\n  <small>Show the promotion on the customer monitor.</small>\n</label>'}>
            <label className={`boost-proxy-toggle ${promotion ? "is-enabled" : ""}`}><input type="checkbox" checked={promotion} onChange={(event) => setPromotion(event.target.checked)} /><span><Star className="h-4 w-4" aria-hidden="true" /></span><strong>Eldorado sale?</strong><small>Show the promotion on the customer monitor.</small></label>
          </Example>
          <Example title="Gateway before authorization" source="src/pages/HomePage.tsx · onliner-enabled-card" code={'// Off by default. Independent of Connect to Onliner.\n<label className="onliner-enabled-card">\n  <input type="checkbox" checked={gatewayBeforeAuth} onChange={event => setGatewayBeforeAuth(event.target.checked)} />\n  <RadioTower className="h-4 w-4 text-[var(--app-accent)]" aria-hidden="true" />\n  <span><strong>Connect Gateway before auth</strong><small>Connects before authorization.</small></span>\n</label>'}>
            <label className="onliner-enabled-card"><input type="checkbox" checked={gatewayBeforeAuth} onChange={event => setGatewayBeforeAuth(event.target.checked)} /><RadioTower className="h-4 w-4 text-[var(--app-accent)]" aria-hidden="true" /><span><strong>Connect Gateway before auth</strong><small>Connects before authorization.</small></span></label>
          </Example>
          <Example title="Account authorization errors" source="src/pages/HomePage.tsx · community-account-bulk-errors" code={'// Keep the full safe server explanation: failed step, HTTP/network/Discord code and retry delay.\n// Tokens, proxy credentials, raw response bodies and stack traces remain private.'}>
            <div className="community-account-bulk-errors" role="alert"><div className="community-account-bulk-error-heading"><span aria-hidden="true"><TriangleAlert className="h-4 w-4" /></span><div><strong>2 accounts need attention</strong><small>Failed accounts and matching proxies remain.</small></div></div><ul>
              <li><span>Line 1</span><div><strong>Authorization failed</strong><small>Gateway connection failed: The account's proxy request timed out. Check the proxy connection. (Code ETIMEDOUT)</small></div></li>
              <li><span>Line 2</span><div><strong>Discord rate limit</strong><small>Discord OAuth authorization failed: Discord is rate limiting OAuth authorizations. Try again shortly. (HTTP 429 · Retry after 8s)</small></div></li>
            </ul></div>
          </Example>
          <Example title="Order reaction option" source="src/components/OrderReactionOption.tsx · boost-proxy-toggle · Badge · stock-duration-filter" code={'<OrderReactionOption enabled={enabled} memberCount={500} dailyLimit={limit}\n  onEnabledChange={setEnabled} onDailyLimitChange={setLimit} />'}><ReactionOptionExample /></Example>
        </Section> : null}

        {visible("badges") ? <Section id="badges">
          <Example title="Assigned order bot" source="src/components/OrderBotField.tsx · OrderPage.tsx · PublicOrderPage.tsx" code={'<OrderBotField order={order} />\n// Use the same labelled field and outline SVG fruit icon in admin and public Monitor.\n// Directly and orders without a bot assignment omit this field.'}><OrderBotFieldExample /></Example>
          <Example title="Monitor order ID" source="src/components/MonitorOrderId.tsx" code={'<MonitorOrderId orderId={order.uniqid} />'}><MonitorOrderIdExample /></Example>
          <Example title="Boost token replacement" source="src/components/BoostTokenResultRow.tsx · BoostStockStatus.tsx" code={'<BoostTokenResultRow replacementKey={replacedAt} state={state}>{row}</BoostTokenResultRow>\n<BoostTokenSubmissionBadge preview="…ab12" provider="Salta7" token={submittedToken} />\n// The reveal control uses the shared secondary xs Button and read-only field styling.\n// Only a newly assigned replacement animates.\n// Salta7 Retry reuses the same account; Replace assigns another.'}><BoostReplacementExample /></Example>
          <Example title="Boost order token download" source="src/components/DownloadBoostOrderTokensButton.tsx · OrderPage.tsx" code={'<DownloadBoostOrderTokensButton orderId={order.uniqid} tokens={allOrderTokens} />\n// Use all current token results across pages.'}>
            <div className="ui-ref-stack">
              <section className="lookup-token-panel">
                <div className="lookup-section-heading boost-token-log-heading flex-wrap">
                  <div><p className="app-kicker">Token results</p><h3>Per-token boost log</h3></div>
                  <span className="public-secure-mark boost-token-log-toolbar max-w-full flex-wrap gap-2">
                    <DownloadBoostOrderTokensButton orderId="sample-order" tokens={["sample-token-one", "sample-token-two"]} />
                    <Button className="member-log-action-button" size="xs" variant="secondary" onClick={previewClick}>Re-join all</Button>
                    <Button className="member-log-action-button" size="xs" variant="secondary" onClick={previewClick}><Sparkles className="h-3.5 w-3.5" />Humanize all</Button>
                    <span className="boost-token-log-completed"><ShieldCheck className="inline h-3.5 w-3.5" aria-hidden="true" /> 2/2 completed</span>
                  </span>
                </div>
              </section>
              <div className="ui-ref-row"><DownloadBoostOrderTokensButton orderId="sample-order" tokens={[]} /><span className="ui-ref-hint">Waiting for token results.</span></div>
            </div>
          </Example>
          <Example title="Shared status geometry" source="src/components/ui/badge.tsx · src/components/ui/badge.css" code={'import { Badge } from "@/components/ui/badge";\n\n<Badge variant="success"><CheckCircle2 className="h-3 w-3" />Active</Badge>\n<Badge variant="destructive">Inactive</Badge>\n<Badge variant="default">In progress</Badge>\n<Badge variant="secondary">Waiting</Badge>\n<Badge variant="outline">Available</Badge>'}>
            <div className="ui-ref-row"><Badge variant="success"><CheckCircle2 className="h-3 w-3" />Active</Badge><Badge variant="destructive">Inactive</Badge><Badge>In progress</Badge><Badge variant="secondary">Waiting</Badge><Badge variant="outline">Available</Badge></div>
          </Example>
          <Example title="Converted invite server checks" source="src/components/DiscordGuildChecks.tsx" code={'<DiscordGuildChecks ageRestricted={true} joinApplicationEnabled={true} />\n// Each check can independently be true, false or null when unavailable.'}>
            <div className="ui-ref-stack">
              <DiscordGuildChecks ageRestricted={true} joinApplicationEnabled={true} />
              <DiscordGuildChecks ageRestricted={false} joinApplicationEnabled={false} />
              <DiscordGuildChecks ageRestricted={null} joinApplicationEnabled={null} />
            </div>
          </Example>
          <Example title="Members Stock status fields" source="src/components/MembersStockWorkspace.tsx · ui/status-field.tsx" code={'<MembersStockBadges record={member} />\n// Same icon, label, value, geometry and state colors as Member delivery.'}>
            <div className="ui-ref-row"><MembersStockBadges record={stockPreviewMembers[0]} /><MembersStockBadges record={{ ...stockPreviewMembers[1], onlinerConnected: true, onlinerConnectionState: "error" }} /></div>
          </Example>
          <Example title="Boost member status fields" source="src/components/ui/status-field.tsx · OrderPage.tsx · PublicOrderPage.tsx" code={'<StatusField label="Join" state="joined" value="joined" icon={<Users />} />\n<StatusField label="Boost" state="failed" value="failed" icon={<Gem />} />\n// Same component and semantic colors as Members delivery.'}><div className="ui-ref-row"><StatusField label="Join" state="joined" value="joined" icon={<Users aria-hidden="true" />} /><StatusField label="Boost" state="boosted" value="boosted" icon={<Gem aria-hidden="true" />} /><StatusField label="Join" state="joining" value="joining" icon={<Users aria-hidden="true" />} /><StatusField label="Boost" state="failed" value="failed" icon={<Gem aria-hidden="true" />} /><StatusField label="Humanizer" state="success" value="Humanized" icon={<CheckCircle2 aria-hidden="true" />} /><StatusField label="Humanizer" state="partial" value="Partial" details="Username skipped: Salta7 does not support changing usernames." icon={<Sparkles aria-hidden="true" />} /><StatusField label="Re-join" state="running" value="Re-joining" icon={<RefreshCw aria-hidden="true" />} /></div></Example>
          <Example title="Member delivery log status" source="src/pages/OrderPage.tsx · ui/badge.tsx" code={'// Keep counts in shared Badges beside the action buttons.\n// Auto Leave: destructive for failures, default while running, success when finished.\n<Badge variant="destructive"><TriangleAlert />Auto Leave 50/50 · 50 failed</Badge>\n<Badge variant="success"><ShieldCheck />50/50 processed</Badge>'}>
            <div className="ui-ref-row"><Badge><RefreshCw className="animate-spin" aria-hidden="true" />Auto Leave 20/50</Badge><Badge variant="destructive"><TriangleAlert aria-hidden="true" />Auto Leave 50/50 · 50 failed</Badge><Badge variant="success"><CheckCircle2 aria-hidden="true" />Auto Leave 50/50</Badge><Badge variant="secondary"><ShieldCheck aria-hidden="true" />20/50 processed</Badge><Badge variant="success"><ShieldCheck aria-hidden="true" />50/50 processed</Badge></div>
          </Example>
        </Section> : null}

        {visible("panels") ? <Section id="panels">
          <Example title="Boost delivery controls" source="OrderPage.tsx" code={'// Pause/Resume keeps delivery resumable.\n// Cancel delivery confirms a terminal Error; automatic delivery/replacement stays stopped.'}>
            <div className="ui-ref-stack">{["Running", "Paused", "Cancelling..."].map(state => <section className="lookup-delay-control" key={state}>
              <div className="lookup-delay-heading"><p className="app-kicker">Boost delivery</p><strong>{state}</strong></div>
              <div className="lookup-delay-actions"><Button type="button" variant="secondary" size="sm" disabled={state === "Cancelling..."} onClick={previewClick}>{state === "Paused" ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}{state === "Paused" ? "Resume" : "Pause"}</Button><Button type="button" variant="destructive" size="sm" disabled={state === "Cancelling..."} onClick={previewClick}><X className="h-4 w-4" />{state === "Cancelling..." ? state : "Cancel delivery"}</Button></div>
            </section>)}</div>
          </Example>
          <Example title="Order transfer history" source="src/components/OrderTransferHistory.tsx · OrderPage.tsx" code={'<OrderTransferHistory order={order} formatTime={formatTime} />\n// Visible below the admin order header, independent of delivery status.\n// Source/destination links, original transfer count, server, date and request channel.\n// Legacy request channels remain Not recorded.'}><OrderTransferHistoryExample /></Example>
          <Example title="Console sign-in" source="src/components/ConsoleLoginCard.tsx · pages/LoginPage.tsx" code={'<ConsoleLoginCard username={username} password={password}\n  loading={loading} error={error}\n  onUsernameChange={setUsername} onPasswordChange={setPassword}\n  onSubmit={handleSubmit} />\n// /console uses this card in a centered page.\n// Shared Input, SecretField and Button retain their states.\n// Inline errors; pending requests are deduplicated. Preview never calls authentication APIs.'}><ConsoleLoginExample /></Example>
          <Example title="OAuth import/export target" source="src/components/OAuthBotTargetField.tsx" code={'<OAuthBotTargetField value={botId} onChange={setBotId} />\n// Bot selection lives inside import/export dialogs. Account sync lives in Settings → Bots.'}><OAuthBotTargetField value={stockAuthorizationBot} onChange={setStockAuthorizationBot} defaultName="Members bot" preview /></Example>
          <Example title="Members bot actions" source="src/components/BotPoolSettings.tsx · BotDirectory.tsx · BotSettingsDialog.tsx · BotServersDialog.tsx" code={'<BotPoolSettings preview />\n// Bot directory with search, account counts, aligned delivery columns and shared icon-sm actions.\n// Use for new orders is a shared sliding On/Off Switch in row actions.\n// Shared OnlinerStatusField shows the independent Bots runtime status.\n// Bot proxies edits a separate encrypted pool in the existing native dialog.\n// Antenna connects with Rich Presence off; the same dangerGhost Power action disconnects, including failed/offline profiles.\n// Save confirmations use the shared Toaster; default starts off.\n// Assignment compares PROCESS remaining members, PROCESS order count, then oldest assignment; live reservations also count.\n// Pool bot Accounts Sync includes category/All categories selection; preview totals follow the scope.\n// Edit and server management open native dialogs.\n// The default bot has no Sync action; previews only update sample state.'}><BotPoolSettings preview /></Example>
          <Example title="Onliner connection states" source="src/components/OnlinerStatusField.tsx · MembersStockWorkspace.tsx · BotPoolSettings.tsx" code={'<OnlinerStatusField state="connected" />\n// Shared by Members and Bots. Details expose runtime errors; unavailable displays Unknown.\n<Button size="icon-sm" variant="dangerGhost" aria-label="Disconnect from Onliner"><Power /></Button>'}><div className="ui-ref-row">{(["connected", "connecting", "reconnecting", "error", "disconnected"] as const).map(state => <OnlinerStatusField key={state} state={state} details={state === "error" ? "Discord rejected the saved bot token." : undefined} />)}<OnlinerStatusField state="connected" unavailable details="Status unavailable. Retrying…" /><span className="community-member-row-actions"><Button type="button" size="icon-sm" variant="dangerGhost" aria-label="Preview Disconnect from Onliner" title="Disconnect from Onliner" onClick={previewClick}><Power className="h-3.5 w-3.5" /></Button></span></div></Example>
          <Example title="Bot server loading" source="src/components/BotServersDialog.tsx · ui/skeleton.tsx" code={'<BotServersSkeleton />\n// Matching rows replace the loading text inside the server dialog.'}><BotServersSkeleton /></Example>
          <Example title="Bot directory" source="src/components/BotDirectory.tsx · BotDirectory.css" code={'<BotDirectory bots={bots} loading={loading}\n  actions={bot => <Button size="icon-sm" variant="secondary">…</Button>} />\n// One table surface; Process members shows remaining PROCESS deliveries and the PROCESS order count.\n// Narrow rows retain readable labels and move actions below on phones.'}><BotDirectory bots={[{ ...PREVIEW_POOL_BOTS[0], clientId: "999999999999999999", name: "Default Members bot", isDefault: true, activeGuildCount: 44, activeGuildCountExact: true, serverLimit: 100, authorizedAccounts: 6895, activeAccounts: 5997, deliveredMembers: 177497, totalOrders: 1305, activeOrders: 152, pendingMembers: 24087, processOrders: 4, processMembers: 879 }, ...PREVIEW_POOL_BOTS]} actions={bot => <Button size="icon-sm" variant="secondary" aria-label={`Edit ${bot.name}`} onClick={previewClick}><ShieldCheck className="h-3.5 w-3.5" /></Button>} /></Example>
          <Example title="Members Stock workspace" source="src/components/MembersStockWorkspace.tsx · MembersStockWorkspace.css" code={'// Independent pools, summary cards and one member-list surface.\n<MembersStockCategory category={pool} selected={selected} actions={poolActions} />\n<MembersStockSummary total={total} available={ready} active={active} inactive={inactive} />\n<MembersStockRow record={member} open={openId === member.id}\n  actions={rowActions} badges={statuses} onToggle={toggleDetails}>\n  <MembersStockSecret label="Access token" {...tokenControls} />\n</MembersStockRow>\n// Bulk actions appear only with a selection. Tokens load only on reveal.\n// Mobile pools scroll horizontally; all shared action geometry stays unchanged.'}><MembersStockExample /></Example>
          <Example title="Settings workspace" source="src/components/SettingsWorkspace.tsx · SettingsWorkspace.css" code={'<SettingsWorkspace integrationPreview loading={loading} error={error} onRefresh={refresh}\n  members={membersSettings} dcord={dcordSettings}\n  guilds={botServerSettings} inviteConversion={inviteConversion} />\n// Shared tabs, fields, buttons, badges and pagination.\n// Status refresh keeps edits, and server removal has its own confirmation.\n// The BoostsPanel check and invite settings use local sample data.'}><SettingsExample /></Example>
          <Example title="Orders overview cards" source="src/components/OrdersWorkspace.tsx · OrdersWorkspace.css" code={'<div className="orderdesk"><div className="od-metrics">\n  <button className="app-panel" aria-pressed={selected}>\n    <span className="od-metric-title">All orders<Layers3 /></span>\n    <strong>3,359</strong>\n    <span className="od-metric-detail">Your complete order history<ArrowUpRight /></span>\n  </button>\n</div></div>\n// Metric cards isolate their rounded surfaces and do not blur the scrolling backdrop.'}><OrderOverviewExample /></Example>
          <Example title="External boost orders" source="src/components/OrdersWorkspace.tsx" code={"// Open the unconfirmed SolarixAIO row and copy its Order Ref.\n// Use sample-solarix as its provider Order ID to preview verification."}><ExternalBoostOrdersExample /></Example>
          <Example title="Existing surface styles" source="src/index.css · app-panel / app-panel-soft / payload-panel" code={'<section className="app-panel">Main panel</section>\n<div className="app-panel-soft">Nested group</div>\n<pre className="payload-panel">Code or payload</pre>'}>
            <div className="ui-ref-grid">{["app-panel", "app-panel-soft", "payload-panel"].map((className) => <div className={`${className} ui-ref-surface`} key={className}><strong>{className}</strong><span className="ui-ref-hint">Existing console surface</span></div>)}</div>
          </Example>
          <Example title="Order detail sections" source="src/components/OrderDetailsLayout.tsx · OrderDetailDisclosure.tsx · lookup-order-sections" code={'<OrderDetailsLayout standaloneSections overview={orderOverview}\n  footer={<>\n    <OrderDetailDisclosure title="Order & server details" hint="IDs and timestamps" icon={<Server />}>{details}</OrderDetailDisclosure>\n    <OrderDetailDisclosure title="Raw order payload" kind="payload" hint="JSON" icon={<FileJson />}>{payload}</OrderDetailDisclosure>\n  </>}>\n  <div className="lookup-order-sections">\n    {reactionPanel}\n    {memberDeliveryPanel}\n  </div>\n</OrderDetailsLayout>'}><OrderSectionsExample /></Example>
          <Example title="Shared Card component" source="src/components/ui/card.tsx" code={'<Card>\n  <CardHeader><CardTitle>Members Stock</CardTitle><CardDescription>Available accounts</CardDescription></CardHeader>\n  <CardContent><Badge variant="success">Ready</Badge></CardContent>\n</Card>'}>
            <Card><CardHeader><CardTitle>Members Stock</CardTitle><CardDescription>Available accounts</CardDescription></CardHeader><CardContent><Badge variant="success"><ShieldCheck className="h-3 w-3" />Ready</Badge></CardContent></Card>
          </Example>
        </Section> : null}

        {visible("lists") ? <Section id="lists"><Example title="Boost stock actions" source="src/components/BoostTokenCheckControls.tsx · BoostStockShuffleButton.tsx · HomePage.tsx" code={'<BoostTokenCheckSelectedButton count={selectedCount} busy={checking} onCheck={checkSelected} />\n<BoostTokenCheckBadge check={tokenCheck} />\n<BoostStockShuffleButton count={selectedCount} busy={shuffling} disabled={mutating} onShuffle={shuffleSelected} />\n// Selected tokens shuffle across all pages in the current 1/3 month pool.\n// The server saves the order; unselected slots and token values stay unchanged.'}><BoostStockShuffleExample /></Example><Example title="Members Stock rows & shared pagination" source="src/pages/HomePage.tsx · src/components/ListPagination.tsx" code={'const [page, setPage] = useState(1);\nconst [pageSize, setPageSize] = useState(50);\nconst pagination = paginate(items, page, pageSize);\n\n// Shared First/Previous/Next/Last navigation; endpoints disable at list boundaries.\n// Render pagination.items, then use the shared controls:\n<ListPagination {...pagination} onChange={setPage}\n  onPageSizeChange={setPageSize} label="Members pages" showNavigationLabels />'}><MembersList /></Example><Example title="Member delivery rows" source="src/components/MemberDeliveryRow.tsx" code={'<MemberDeliveryPanel completed={processed} total={total} status={status} actions={tools}>\n  <div className="community-order-result-list humanizer-results member-delivery-list">\n    <MemberDeliveryAccordion><MemberDeliveryRow item={member} formatTime={formatTime} /></MemberDeliveryAccordion>\n  </div>\n</MemberDeliveryPanel>\n// Monitor uses audience=\"public\" for plain labels and safe notes; usernames stay masked.\n// Wrap rows in community-order-result-list humanizer-results member-delivery-list.\n// checkingProgress={memberCheckProgress} keeps the status counter and progress bar in sync with Check members.\n// operation="leaving" leavingProgress={leaveProgress} uses the current Leave all processed/total snapshot.\n// The panel starts open; its header toggles the body while toolbar buttons stay independent.\n// The list uses one Humanizer surface with dividers; status badges stay on the right.\n// Joined rows have a green leading accent; failed/blocked rows use red.\n// Missing status fields are omitted; explicit Offline/Inactive values remain visible.\n// MemberDeliveryAccordion keeps only one row open; rows start collapsed.'}><MemberDeliveryExample /></Example></Section> : null}

    {visible("feedback") ? <Section id="feedback">
          <Example title="Inactive reaction access" source="src/components/OrderReactionAccessCard.tsx" code={'// Render the whole section only when summary.canConfigure is true.\n// The server checks current category permissions and active support.\n<OrderReactionAccessCard disabled={summary.disabled}\n  dailyLimit={summary.dailyLimit} firstDayLimit={summary.firstDayLimit}\n  onManage={openSettings} />'}><ReactionAccessExample /></Example>
          <Example title="Monitor control widths" source="src/index.css · monitor-order-controls" code={'// Join delay alone uses two thirds of the row on desktop.\n<div className="monitor-order-controls is-delay-only">{delayPanel}</div>\n// Paired controls share the row equally and stack below 900px.\n<div className="monitor-order-controls is-paired">{delayPanel}{transferPanel}</div>'}><MonitorControlsExample /></Example>
          <Example title="Transfer waiting members" source="src/components/RemainingMembersTransferCard.tsx" code={'<RemainingMembersTransferCard order={order}\n  onPreview={previewServer} onTransfer={handleTransfer} />\n// Number of Members is disabled and follows eligible waiting slots.\n// Reuses the order form fields and discord.gg/ invite prefix.\n// Fields stack in narrow cards; pasted invite links become codes.\n// Only Confirm transfer creates the destination order.'}><RemainingMembersTransferExample /></Example>
          <Example title="Transfer status settings" source="src/components/DeliveryTransferSettings.tsx" code={'<DeliveryTransferSettings preview />\n// Default: Invites paused only. Empty selection disables new transfers.'}><DeliveryTransferSettings preview /></Example>
          <Example title="Order reactions & reset countdown" source="src/components/ReactionPanel.tsx · CustomerOrderReactionPanel.tsx · ReactionResetCountdown.tsx" code={'// Same allowance on the monitor and authenticated order details.\n// Enabled requests: Completed, Partial and Invites paused, with eligible delivered members.\n<CustomerOrderReactionPanel uniqid={order.uniqid}\n  summary={order.customerReactions} onUpdate={setOrder} />\n// In Orders details, add access="admin".\n// The countdown appears once the initial allowance is fully used; quotas then reset every 24 hours.\n// Open the emoji picker and scroll: only visible rows mount; search covers all emojis.'}><ReactionExample showCyclePreview /></Example>
          <Example title="Locked reaction form" source="src/components/ReactionPanel.tsx · monitor-reaction-form-lock" code={'<ReactionPanel {...props} requestEnabled={false}\n  lockReason="No members are currently available to react." />\n// The lock overlay inherits the form radius; its blur stays inside the form.'}><ReactionExample locked /></Example>
          <Example title="Account sync progress & errors" source="src/components/BotSyncProgress.tsx · BotSyncDialog.tsx" code={'<BotSyncProgress job={job} categoryName="OAuth Online" />\n// Full-width overview and progress track, then one compact failure list.\n// Expand each account row for a full-width technical response; copying stays independent.\n// Hover covers the entire row, including the copy action and expanded response. Test single/capped lists and narrow widths.\n// Connection route shows the selected endpoint, source and current account; public exit IP is not measured.\n// Recent routes keeps the last 25 attempts without credentials.\n// ETA uses persisted recent account durations; stopping waits for the in-flight result.\n// Refresh status sits at the top right of the modal header.\n// Close preserves background work. Stop requires confirmation; Escape cancels it.'}><BotSyncProgressExample /></Example>
          <Example title="Missing account proxies" source="src/components/BotSyncProxyWarning.tsx" code={'<BotSyncProxyWarning count={3} accountIds={ids} onSave={saveProxies} />\n// Sync waits for account proxies. Add them to existing stock without re-adding accounts.\n// Bulk paste or .txt upload maps lines to ordered account IDs; invalid blank/excess lines block saving.\n// Per account retains SecretField and PaginatedList; fields remain on save failure.\n// Preview needs-proxy, saving, error and locked states at narrow widths.'}><BotSyncProxyExample /></Example>
          <Example title="Background account sync" source="src/components/BotSyncNotifications.tsx" code={'<BotSyncNotifications />\n// Standard icon-sm spinner beside account actions; no header text or native tooltip.\n// Active jobs never stack blocking toasts or auto-open details.\n// Hover opens details with animation; leaving closes them. Keyboard/touch, Escape and outside click also work.\n// Completion uses a short text toast once per saved job/result.'}><BotSyncCenterExample /></Example>
          <Example title="Same-server member delivery queue" source="src/components/CommunityServerQueueNotice.tsx" code={'// Monitor: plain monitor-progress-summary directly below the waiting heading.\n// No separate alert, icon, border or duplicate description in Monitor.\n// Admin: variant="admin" replaces Order details in the existing context row.\n// Orders: variant="orders" retains the compact row notice.\n// Monitor: activeOrderId adds the shared link Button, opening the queue head in a new tab.\n// The server supplies only the active same-server head; absent or self-waits have no link.'}>
            <div className="ui-ref-stack">
              <section className="monitor-live-progress"><div className="monitor-live-progress-heading"><div><p className="app-kicker">Live delivery</p><h2>Waiting for another order</h2><CommunityServerQueueNotice activeOrderId="sample-active-order" /></div><div className="monitor-live-progress-value"><strong>8%</strong><span>Order progress</span></div></div><div className="monitor-live-progress-track"><span style={{ width: "8%" }} /></div></section>
              <div className="lookup-context-row"><CommunityServerQueueNotice variant="admin" /><div className="lookup-delay-control"><div className="lookup-delay-heading"><p className="app-kicker">Join delay</p><strong>1s between members</strong></div></div></div>
              <div className="orderdesk"><CommunityServerQueueNotice variant="orders" /></div>
            </div>
          </Example>
          <Example title="Repeated join failures" source="src/components/CommunityJoinFailureDetails.tsx" code={'<CommunityJoinFailureAlert variant="monitor" diagnostics={{ consecutiveFailures: 5, inviteCheck: "valid", checkedAt: "2026-12-22T01:00:00Z" }} onResume={resumeDelivery} />\n// Running delivery shows the warning from the third failure and omits the Resume action.'}>
            <div className="ui-ref-stack">
              <div>
                <CommunityJoinFailureAlert variant="monitor" diagnostics={{ consecutiveFailures: 5, inviteCheck: "valid", checkedAt: "2026-12-22T01:00:00Z" }} onResume={previewClick} />
                <section className="monitor-live-progress"><div className="monitor-live-progress-heading"><div><p className="app-kicker">Live delivery</p><h2>Delivery paused</h2></div><div className="monitor-live-progress-value"><strong>88%</strong><span>Order progress</span></div></div><div className="monitor-live-progress-track"><span style={{ width: "88%" }} /></div></section>
              </div>
              <div>
                <CommunityJoinFailureAlert variant="admin" diagnostics={{ consecutiveFailures: 5, inviteCheck: "rate_limited", checkedAt: "2026-12-22T01:00:00Z" }} onResume={previewClick} />
                <div className="lookup-context-row"><section className="lookup-order-note"><span className="lookup-note-icon" aria-hidden="true"><Hash className="h-4 w-4" /></span><div className="min-w-0"><p className="app-kicker">Order details</p><p>441/500 members delivered.</p></div></section><div className="lookup-delay-control"><div className="lookup-delay-heading"><p className="app-kicker">Join delay</p><strong>700s between members</strong></div></div></div>
              </div>
              <CommunityJoinFailureAlert variant="admin" diagnostics={{ consecutiveFailures: 5, inviteCheck: "unknown", checkedAt: null }} onResume={previewClick} resuming />
              <CommunityJoinFailureAlert variant="monitor" diagnostics={{ consecutiveFailures: 3, inviteCheck: "valid", checkedAt: "2026-12-22T01:00:00Z" }} />
            </div>
          </Example>
          <Example title="Server access warnings" source="src/components/CommunityInviteRestrictionAlert.tsx" code={'const copy = getCommunityInviteRestrictionCopy(order.inviteRestriction);\n<CommunityInviteRestrictionAlert copy={copy} variant="admin" checking={checking} onCheck={recheck} />\n<CommunityInviteRestrictionAlert copy={copy} variant="orders" checking={checking} onCheck={recheck} />\n// The order detail uses copy.guidance below the warning.'}>
            <ServerAccessWarningsExample onPreview={previewClick} />
          </Example>
          <Example title="Replace a missing Discord invite" source="src/components/CommunityInvalidInviteNotice.tsx" code={'<CommunityInvalidInviteNotice variant="admin" onSubmit={replaceInvite} />\n<CommunityInvalidInviteNotice variant="monitor" onSubmit={replaceInvite} />\n// Preview with wrong-server to see validation feedback.'}>
            <div className="ui-ref-stack"><CommunityInvalidInviteNotice variant="admin" onSubmit={previewInviteReplacement} joinFailureDiagnostics={{ consecutiveFailures: 3, inviteCheck: "invalid", checkedAt: "2026-12-22T01:00:00Z" }} /><CommunityInvalidInviteNotice variant="monitor" onSubmit={previewInviteReplacement} /></div>
          </Example>
          <Example title="Expired support notice" source="src/index.css · monitor-expired-support-note" code={'<div className="monitor-expired-support-note">\n  <Timer className="h-4 w-4" aria-hidden="true" />\n  <strong>Support period expired</strong>\n  <p>Member checks are no longer available for this order.</p>\n</div>'}><div className="monitor-expired-support-note"><Timer className="h-4 w-4" aria-hidden="true" /><strong>Support period expired</strong><p>Member checks are no longer available for this order.</p></div></Example>
          <Example title="Member avatar activity" source="src/components/MemberActivityAvatar.tsx · src/lib/use-member-log-order.ts" code={'<MemberActivityAvatar className="humanizer-avatar" src={avatarUrl}\n  state={state} fallback={<Users />} />\n// Processing spinner; subtle green confirmation on success.\n// Orders details and Monitor preserve a newly joined row for 200ms before reordering.'}><MemberAvatarExample /></Example>
          <Example title="Monitor profile studio" source="src/components/MonitorHumanizer.tsx · MonitorHumanizer.css" code={'<MonitorHumanizerTokens state={state} tokens={tokens} packages={packages} onApply={applyProfile} onLoadPackages={reloadPackages} />\n// Humanize all and the ShieldCheck completed counter reuse the admin capsule.\n// Humanize all and per-token Custom reuse the Add bot modal header/body/footer.\n// Salta7 and BoostsPanel monitors offer Choose pack / Custom all; packages show field counts.\n// Custom retains live profile preview and a keyboard-accessible avatar dropzone.\n// Uploads support replacement, top-right icon removal and inline validation; updates retain scoped retry.\n// Successful accounts stay locked; Partial and untouched accounts can use Custom humanize. Failed-only retry remains available.\n// Sample updates finish automatically and preview a full-width progress track at every size.'}><MonitorHumanizerExample /></Example>
          <Example title="Boost Humanizer retry" source="src/components/BoostHumanizerRetryButton.tsx · OrderPage.tsx" code={'<BoostHumanizerRetryButton count={failedCount} running={retrying} disabled={blocked} onRetry={retryFailed} />\n// Salta7 and BoostsPanel orders reuse the saved package and retry only terminal Failed accounts.\n// Successful and Partial results retain their rows; pending or uncertain tasks block resubmission.'}><BoostHumanizerRetryExample /></Example>
          <Example title="Humanizer run controls" source="src/components/HumanizerRunHeader.tsx" code={'<HumanizerRunHeader job={job} stopping={requestPending} onStop={stopRun} />\n// Stop prevents queued accounts from starting; running accounts finish.\n// Stopping is disabled; stopped and failed are distinct terminal states.'}><HumanizerRunExample /></Example>
          <Example title="Live delivery motion" source="src/components/OrdersWorkspace.css · od-delivery-cell" code={'// Only delivery cells marked live animate; respects reduced motion.\n<div className="od-delivery-cell">\n  <div className="od-status" data-tone="live"><i aria-hidden="true" />In progress</div>\n  <div className="od-progress" data-tone="live"><span style={{ width: "65%" }} /></div>\n</div>'}>
            <div className="orderdesk"><div className="ui-ref-grid">{[{ tone: "live", label: "In progress", percent: 65 }, { tone: "success", label: "Completed", percent: 100 }, { tone: "warning", label: "Paused", percent: 45 }].map(({ tone, label, percent }) => <div key={tone} className="od-delivery-cell"><div className="od-status" data-tone={tone}><i aria-hidden="true" />{label}</div><div className="od-delivery-numbers"><span><b>{percent}</b><span> / 100</span></span><small>{100 - percent} left</small></div><div className="od-progress" data-tone={tone} role="progressbar" aria-label={label + " delivery example"} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}><span style={{ width: percent + "%" }} /></div></div>)}</div></div>
          </Example>
          <Example title="Progress & skeletons" source="src/index.css · monitor-live-progress-track · ui/skeleton.tsx" code={'<div className="monitor-live-progress-track" role="progressbar" aria-valuenow={65} aria-valuemin={0} aria-valuemax={100} aria-label="Delivery">\n  <span style={{ width: "65%" }} />\n</div>\n<Skeleton className="h-4 w-40" />\n<Skeleton className="mt-2 h-3 w-24" />'}>
            <div className="ui-ref-stack"><div className="ui-ref-row"><span className="ui-ref-hint">Delivered {progress}%</span><Button type="button" size="xs" variant="secondary" onClick={() => setProgress((current) => current >= 100 ? 0 : Math.min(100, current + 10))}><Plus className="h-3 w-3" />Advance</Button></div><div className="monitor-live-progress-track" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label="Sample delivery"><span style={{ width: `${progress}%` }} /></div><div className="ui-ref-row"><Skeleton className="h-9 w-9 rounded-lg" /><div><Skeleton className="h-4 w-40" /><Skeleton className="mt-2 h-3 w-24" /></div></div></div>
          </Example>
          <Example title="Members Stock category loading" source="src/components/MembersStockWorkspace.tsx" code={'<MembersStockListSkeleton />\n// Category counts stay visible while its member list loads.'}><div className="members-stock-workspace"><MembersStockListSkeleton /></div></Example>
          <Example title="Empty state" source="src/index.css · stock-empty-state" code={'<div className="stock-empty-state">\n  <Users className="h-5 w-5" /><strong>No members found</strong>\n  <span>Try another search or clear your filters.</span>\n</div>'}><div className="stock-empty-state"><Users className="h-5 w-5" /><strong>No members found</strong><span>Try another search or clear your filters.</span></div></Example>
        </Section> : null}

        {visible("overlays") ? <Section id="overlays">
          <Example title="Order age restriction warning" source="src/components/OrderAgeRestrictionWarning.tsx · OrderConfirmationDialog.tsx" code={'<OrderAgeRestrictionWarning service="Server boosts" amount={14} invite={invite} unknown={unknown} busy={creating} onClose={cancel} onConfirm={continueOrder} />\n// Shared confirmation surface and warning tone; Go back starts focused.\n// Viewport-bounded scrolling content, visible footer and stacked mobile actions.\n// Toggle Long content to review wrapping at 320px / 390px and short heights.\n// Confirming explicitly acknowledges this draft, preserving Join Application acknowledgement.\n// Unknown stays distinct from clear. Busy locks controls, Escape and backdrop.'}><OrderAgeRestrictionExample /></Example>
          <Example title="Account profile" source="src/components/ProfileDialog.tsx · ProfileDialog.css" code={'<ProfileDialog onClose={closeProfile} />\n// Native modal; password changes require the current password.\n// Header uses ProfileAvatarButton plus a separate dangerGhost icon-sm Sign out action; modal has no header X.'}><ProfileExample /></Example>
          <Example title="Rotating stock transfer" source="src/components/RotatingBoostStockPanel.tsx" code={'// Transfer stock opens the existing modal with 1 month / 3 month source choices.\n// Each source has its own count/limit. The 30/90-day subscription starts on transfer, including time waiting in stock.\n// Keep the 3-day buffer: fresh accounts cover up to 27/87 delivery days.\n// Busy locks source, count and dismissal; errors retain the draft.\n// This empty-inventory preview uses local transfers only.'}><RotatingStockTransferExample /></Example>
          <Example title="Rotating stock removal" source="src/components/RotatingStockRemoveDialog.tsx" code={'<RotatingStockRemoveDialog count={selected.length} onConfirm={removeSelected} onClose={close} />'}><Button type="button" size="sm" variant="dangerGhost" onClick={() => setRotatingRemovalPreview(true)}><Trash2 className="h-4 w-4" />Preview bulk removal</Button></Example>
          <Example title="Confirmation dialog & help tooltip" source="src/index.css · confirm-modal / member-check-control" code={'<div className="confirm-modal" role="alertdialog" aria-modal="true" aria-labelledby="confirmation-title">\n  <span className="confirm-modal-icon"><TriangleAlert /></span>\n  <h2 id="confirmation-title">Remove sample?</h2>\n  <p>Preview the existing confirmation style.</p>\n  <div className="confirm-modal-actions">\n    <Button variant="secondary">Cancel</Button><Button variant="destructive">Remove</Button>\n  </div>\n</div>'}>
            <div className="ui-ref-row"><Button type="button" variant="secondary" size="sm" onClick={() => dialogRef.current?.showModal()}>Open sample dialog</Button><span className="member-check-control ui-ref-help"><button type="button" className="member-check-help" aria-label="About this example" aria-describedby="ui-ref-help"><CircleHelp className="h-3.5 w-3.5" /></button><span className="member-check-tooltip" role="tooltip" id="ui-ref-help">This is the existing monitor help tooltip. Hover or focus the help button.</span></span></div>
          </Example>
        </Section> : null}

        {visible("tokens") ? <Section id="tokens">
          <Example title="Font families" source="src/fonts.css · src/index.css · --app-font-*" code={'/* Self-hosted fonts, including Turkish characters. */\nbody { font-family: var(--app-font-family); } /* Inter Variable */\nh1, h2, h3, h4, h5, h6 {\n  font-family: var(--app-font-heading); /* Inter Variable */\n  font-weight: var(--app-font-heading-weight); /* 800 */\n}\ncode, pre, kbd, samp { font-family: var(--app-font-mono); } /* IBM Plex Mono */\n// Tailwind: font-sans / font-heading / font-mono'}>
            <div className="ui-ref-grid">
              <div className="app-panel-soft ui-ref-surface"><h3 className="app-title text-xl">Inter ExtraBold</h3><p className="ui-ref-hint">Page, section and card headings.</p><h4 className="text-sm">İşlem durumu · Çığ Şöleni</h4></div>
              <div className="app-panel-soft ui-ref-surface"><p className="font-semibold">Inter Variable</p><p className="ui-ref-hint">Body text, labels and controls.</p><p className="text-sm">İşlem hazır. Üyeler, bağlantılar ve ölçüler.</p><div className="ui-ref-row"><Button type="button" size="xs" variant="secondary" onClick={previewClick}>Continue</Button><Badge variant="success">Ready</Badge></div></div>
              <div className="app-panel-soft ui-ref-surface"><code className="text-sm">IBM Plex Mono</code><p className="ui-ref-hint">Code, payloads and technical values.</p><pre className="text-xs"><code>{'{ "status": "ready" }\n// Türkçe: ğ ı İ ş ç ö ü'}</code></pre></div>
            </div>
          </Example>
          <Example title="Brand mark" source="src/index.css · brand-mark / brand-gate-mark" code={'<span className="brand-mark" aria-hidden="true"><span className="brand-letter">P</span></span>\n// Public entry uses the same mark at 64px, with a 30px letter.\n<span className="brand-mark brand-gate-mark" aria-hidden="true"><span className="brand-letter">P</span></span>'}><div className="ui-ref-row"><span className="brand-mark" aria-hidden="true"><span className="brand-letter">P</span></span><span className="brand-mark brand-gate-mark" aria-hidden="true"><span className="brand-letter">P</span></span></div></Example>
          <Example title="Live theme colors" source="src/index.css · :root --app-* variables" code={'/* Use the current theme instead of adding literal colors. */\ncolor: var(--app-text);\nbackground: var(--app-control-bg);\nborder-color: var(--app-border);\n/* Prefer Button, Badge and existing surface classes where available. */'}>
            <div className="ui-ref-colors">{COLORS.map((token) => <div key={token}><span aria-hidden="true" style={{ background: `var(${token})` } as CSSProperties} /><code>{token}</code></div>)}</div>
          </Example>
          <Example title="Text hierarchy" source="src/index.css · app-kicker / field-label / --app-text-*" code={'<p className="app-kicker">Section label</p>\n<span className="field-label">Field label</span>\n<p className="text-[var(--app-text)]">Primary text</p>\n<p className="text-[var(--app-text-secondary)]">Keeps Discord accounts online.</p>\n<p className="text-[var(--app-muted)]">Muted text</p>'}>
            <div className="ui-ref-stack"><p className="app-kicker">Section label</p><span className="field-label">Field label</span><p className="text-[var(--app-text)]">Primary text</p><p className="text-[var(--app-text-secondary)]">Keeps Discord accounts online.</p><p className="text-[var(--app-muted)]">Muted text</p><p className="text-[var(--app-subtle)]">Subtle metadata</p></div>
          </Example>
        </Section> : null}
      </div>
    </div>
    {rotatingRemovalPreview ? <RotatingStockRemoveDialog count={3} onConfirm={async () => { toast.success("Sample removal previewed."); }} onClose={() => setRotatingRemovalPreview(false)} /> : null}
    <dialog ref={dialogRef} className="confirm-modal ui-ref-dialog" aria-labelledby="ui-ref-dialog-title" aria-describedby="ui-ref-dialog-description">
      <span className="confirm-modal-icon" aria-hidden="true"><TriangleAlert className="h-5 w-5" /></span><p className="app-kicker text-[var(--app-danger)]">Component preview</p><h2 id="ui-ref-dialog-title">Remove sample?</h2><p id="ui-ref-dialog-description">This example uses the console’s existing confirmation style. It only previews the action.</p>
      <div className="confirm-modal-actions"><Button type="button" variant="secondary" autoFocus onClick={() => dialogRef.current?.close()}>Cancel</Button><Button type="button" variant="destructive" onClick={() => { dialogRef.current?.close(); previewClick(); }}><Trash2 className="h-4 w-4" />Remove sample</Button></div>
    </dialog>
  </div>;
}
