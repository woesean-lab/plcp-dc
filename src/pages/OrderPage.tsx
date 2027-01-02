import { CommunitySpeedProfileOptions } from "../components/CommunitySpeedProfileOptions";
import { CommunityServerQueueNotice } from "../components/CommunityServerQueueNotice";
import { CommunityInvalidInviteNotice, isCommunityInviteMissing } from "../components/CommunityInvalidInviteNotice";
import { CommunityJoinFailureAlert, shouldShowCommunityJoinFailureAlert } from "../components/CommunityJoinFailureDetails";
import { isCommunityServerQueued } from "../../shared/community-server-queue.mjs";
import { BoostHumanizerRetryButton } from "../components/BoostHumanizerRetryButton";
import { DownloadBoostOrderTokensButton } from "../components/DownloadBoostOrderTokensButton";
import { getRotatingDurationDays } from "../../shared/rotating-duration.mjs";
import { getBoostProviderName, usesSalta7BoostHumanizer } from "../../shared/boost-providers.mjs";
import { canRetrySalta7BoostResult } from "../../shared/boost-token-retry.mjs";
import { getCommunityInviteRestrictionCopy } from "../../shared/community-invite-restriction.mjs";
import { CommunityInviteRestrictionAlert } from "../components/CommunityInviteRestrictionAlert";
import { getCommunitySpeedPattern, getCommunityDeliveryEstimateSeconds, getCommunitySpeedLabel, getCommunitySpeedDescription } from "../../shared/community-speed.mjs";
import { PaginatedList } from "../components/ListPagination";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { StatusField } from "../components/ui/status-field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Activity, Bot, CalendarPlus, Check, CircleHelp, Copy, ExternalLink, FileJson, Hash, LogIn, LogOut, MessageSquareText, Pause, Play, RefreshCw, Rocket, RotateCcw, Server, ShieldCheck, Sparkles, Timer, TriangleAlert, X, Zap } from "lucide-react";
import toast from "react-hot-toast";
import { extractBotInvite, extractBotInviteFromError, getPlainDetails } from "../lib/bot-invite";
import { cancelCommunityOrder, cancelDcordBoostOrder, checkCommunityOrderMembers, extendCommunityOrderSupport, getCommunityOrderMemberCheckProgress, getOrderStatus, leaveAllCommunityOrderMembers, pauseCommunityOrder, pauseDcordBoostOrder, rejoinDcordBoostOrder, replaceAllCommunityMembers, replaceCommunityOrderInvite, replaceDcordBoostToken, retryDcordBoostToken, restartCommunityOrder, retryFailedCommunityMembers, resumeCommunityOrder, resumeDcordBoostOrder, updateOrderDelay, type CommunityMemberCheckProgress } from "../lib/integration";
import { getOrderSupportExpiration, mergeOrderStatus } from "../lib/order-status";
import { getCommunityResultAllocation } from "../../shared/community-order-allocations.mjs";
import { getCommunityRemainingAmount, isCommunityDeliverySettled } from "../../shared/community-delivery-state.mjs";
import { OrderStatusIndicator } from "../components/OrderStatusIndicator";
import { OrderBotField } from "../components/OrderBotField";
import { OrderTransferHistory } from "../components/OrderTransferHistory";
import { CustomerOrderReactionPanel } from "../components/CustomerOrderReactionPanel";
import { OrderReactionSettingsDialog } from "../components/OrderReactionSettingsDialog";
import { OrderReactionAccessCard } from "../components/OrderReactionAccessCard";
import { MemberDeliveryAccordion, MemberDeliveryRow } from "../components/MemberDeliveryRow";
import { MemberDeliveryPanel } from "../components/MemberDeliveryPanel";
import { BoostTokenResultRow } from "../components/BoostTokenResultRow";
import { BoostTokenSubmissionBadge } from "../components/BoostStockStatus";
import { resolveSubmittedBoostToken } from "../../shared/boost-stock-token.mjs";
import { OrderDetailDisclosure } from "../components/OrderDetailDisclosure";
import { OrderDetailsLayout } from "../components/OrderDetailsLayout";
import { useMemberLogOrder } from "../lib/use-member-log-order";
import { getHumanizerPackages, startDcordOrderHumanizer, retryFailedDcordOrderHumanizer, type HumanizerJob, type HumanizerPackage } from "../lib/humanizer";
import { getServiceTitle } from "../lib/services";
import type { CommunityMemberResult, OrderProvider, OrderStatusResponse } from "../types";

const labelClass = "app-kicker";
const DISCORD_EPOCH_MS = 1_420_070_400_000n;

type DcordTokenResult = {
  index: number;
  token: string;
  status: string;
  joinStatus: string;
  boostStatus: string;
  slots: string;
  boostMessage: string;
  proxy: string;
  timing: string;
  submittedTokenPreview: string;
  submittedToken: string;
  submissionId: string;
  replaceable: boolean;
  retryable: boolean;
  retrying: boolean;
  successful: boolean;
  replacementKey: string;
  replacing: boolean;
  state: "success" | "pending" | "error";
};

function getCommunityMemberLogPriority(item: CommunityMemberResult) {
  const state = item.state.toLowerCase();
  if (item.autoLeaveStatus === "failed") return 0;
  if (["waiting", "processing"].includes(item.autoLeaveStatus ?? "")) return 1;
  if (item.onlinerLive === false) return 0;
  if (item.authorizationStatus === "inactive") return 1;
  if (item.membershipStatus === "removed") return 2;
  if (["failed", "blocked", "already_member"].includes(state)) return 3;
  if (state === "joining" || state === "replacing") return 4;
  if (item.authorizationStatus === "unknown" || item.membershipStatus === "unknown") return 5;
  if (state === "queued") return 6;
  return 7;
}

function formatDcordTiming(value: unknown) {
  const milliseconds = typeof value === "number" && Number.isFinite(value) ? value : null;
  if (milliseconds === null) return "";
  return milliseconds < 1_000 ? `${Math.round(milliseconds)}ms` : `${(milliseconds / 1_000).toFixed(1)}s`;
}

function getCommunityMemberResults(source: OrderStatusResponse | null): CommunityMemberResult[] {
  if (!Array.isArray(source?.communityResults)) return [];
  return source.communityResults.flatMap((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    const row = item as Record<string, unknown>;
    return [{
      index,
      username: typeof row.username === "string" && row.username.trim() ? row.username.trim() : `Member ${index + 1}`,
      avatarUrl: typeof row.avatarUrl === "string" && row.avatarUrl.trim() ? row.avatarUrl.trim() : null,
      categoryId: typeof row.categoryId === "string" ? row.categoryId : undefined,
      allocationId: typeof row.allocationId === "string" ? row.allocationId : undefined,
      state: typeof row.state === "string" && row.state.trim() ? row.state.trim() : "queued",
      details: typeof row.details === "string" && row.details.trim() ? row.details.trim() : "Waiting for delivery.",
      completedAt: typeof row.completedAt === "string" ? row.completedAt : undefined,
      authorizationStatus: typeof row.authorizationStatus === "string" ? row.authorizationStatus : undefined,
      authorizationDetails: typeof row.authorizationDetails === "string" ? row.authorizationDetails : undefined,
      authorizationCheckedAt: typeof row.authorizationCheckedAt === "string" ? row.authorizationCheckedAt : undefined,
      membershipStatus: typeof row.membershipStatus === "string" ? row.membershipStatus : undefined,
      membershipDetails: typeof row.membershipDetails === "string" ? row.membershipDetails : undefined,
      membershipLeaveSource: typeof row.membershipLeaveSource === "string" ? row.membershipLeaveSource : undefined,
      leaveAllStatus: row.autoLeaveStatus === "failed" ? "failed" : typeof row.leaveAllStatus === "string" ? row.leaveAllStatus : undefined,
      onlinerLive: typeof row.onlinerLive === "boolean" ? row.onlinerLive : undefined,
      onlinerConnectionState: typeof row.onlinerConnectionState === "string" ? row.onlinerConnectionState : undefined,
      onlinerDetails: typeof row.onlinerDetails === "string" ? row.onlinerDetails : undefined,
      onlinerCheckedAt: typeof row.onlinerCheckedAt === "string" ? row.onlinerCheckedAt : undefined,
      reactionState: typeof row.reactionState === "string" ? row.reactionState : undefined,
      reactionEmoji: typeof row.reactionEmoji === "string" ? row.reactionEmoji : undefined,
      reactionDetails: typeof row.reactionDetails === "string" ? row.reactionDetails : undefined,
      reactionEligible: row.reactionEligible === true,
      reactionRequestId: typeof row.reactionRequestId === "string" ? row.reactionRequestId : undefined,
      autoLeaveStatus: typeof row.autoLeaveStatus === "string" ? row.autoLeaveStatus : undefined,
      autoLeaveDetails: typeof row.autoLeaveDetails === "string" ? row.autoLeaveDetails : undefined,
      autoLeaveScheduledAt: typeof row.autoLeaveScheduledAt === "string" ? row.autoLeaveScheduledAt : undefined,
      autoLeaveAttemptedAt: typeof row.autoLeaveAttemptedAt === "string" ? row.autoLeaveAttemptedAt : undefined,
      autoLeaveCompletedAt: typeof row.autoLeaveCompletedAt === "string" ? row.autoLeaveCompletedAt : undefined,
    }];
  }).sort((left, right) => getCommunityMemberLogPriority(left) - getCommunityMemberLogPriority(right) || left.index - right.index);
}

function getDcordTokenResults(source: OrderStatusResponse | null): DcordTokenResult[] {
  const results = source?.dcordResults;
  if (!Array.isArray(results)) return [];

  return results
    .map((item, index) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) return null;
      const row = item as Record<string, unknown>;
      const token = typeof row.token === "string" ? row.token.trim() : "";
      const status = typeof row.status === "string" && row.status.trim() ? row.status.trim() : "unknown";
      const normalizedStatus = status.toLowerCase();
      const successful = row.boosted === true || normalizedStatus.includes("boosted");
      const joined = row.success === true || successful || normalizedStatus.includes("joined");
      const joinStatus = typeof row.joinStatus === "string" && row.joinStatus.trim()
        ? row.joinStatus.trim()
        : joined
          ? "joined"
          : ["queued", "pending", "waiting"].some((value) => normalizedStatus.includes(value))
            ? "waiting"
            : normalizedStatus.includes("joining") || normalizedStatus.includes("process")
              ? "joining"
              : "failed";
      const boostStatus = typeof row.boostStatus === "string" && row.boostStatus.trim()
        ? row.boostStatus.trim()
        : successful
          ? "boosted"
          : ["queued", "joining", "pending", "process", "waiting", "verifying"].some((value) => normalizedStatus.includes(value))
            ? "waiting"
            : "failed";
      const rawSlots = row.slots;
      const boostCount = typeof row.boostCount === "number" && Number.isFinite(row.boostCount) ? row.boostCount : 0;
      const slots = typeof rawSlots === "number" && Number.isFinite(rawSlots)
        ? rawSlots > 0 ? `+${rawSlots}` : "-"
        : typeof rawSlots === "string" && rawSlots.trim()
          ? rawSlots.trim()
          : successful
            ? "+2"
            : "-";
      const boostMessage = typeof row.boostMessage === "string" && row.boostMessage.trim()
        ? row.boostMessage.trim()
        : typeof row.boost_message === "string" && row.boost_message.trim()
          ? row.boost_message.trim()
          : "";
      const proxy = typeof row.proxy === "string" && row.proxy.trim() ? row.proxy.trim() : "";
      const timing = [
        ["Proxy", formatDcordTiming(row.proxyCheckMs)],
        ["Accepted", formatDcordTiming(row.dcordAcceptedMs)],
        [getBoostProviderName(source?.boostProvider), formatDcordTiming(row.dcordElapsedMs)],
        ["Total", formatDcordTiming(row.totalMs)]
      ].filter(([, value]) => value).map(([label, value]) => `${label} ${value}`).join(" · ");
      const isPending = [joinStatus, boostStatus, status].some((value) =>
        ["queued", "joining", "pending", "process", "waiting", "verifying"].some((stateValue) => value.toLowerCase().includes(stateValue))
      );
      const isFailed = [joinStatus, boostStatus, status].some((value) =>
        ["failed", "error", "skipped"].some((stateValue) => value.toLowerCase().includes(stateValue))
      );
      const state = successful
        ? "success"
        : isFailed
          ? "error"
          : isPending
            ? "pending"
            : "error";
      const replaceable = boostCount <= 0;

      const replacementKey = typeof row.replacedAt === "string" ? row.replacedAt : "";
      const retrying = row.retrying === true && state === "pending";
      const replacing = Boolean(replacementKey) && state === "pending" && !retrying;
      const retryable = source?.boostProvider === "salta7" && canRetrySalta7BoostResult(row);
      const submittedTokenPreview = typeof row.submittedTokenPreview === "string" && /^(?:…[A-Za-z0-9_.-]{4}|••••)$/.test(row.submittedTokenPreview) ? row.submittedTokenPreview : "";
      const submittedToken = resolveSubmittedBoostToken(token, submittedTokenPreview);
      const submissionId = typeof row.dcordTaskId === "string" ? row.dcordTaskId : submittedTokenPreview;
      return { index, token, status, joinStatus, boostStatus, slots, boostMessage, proxy, timing, submittedTokenPreview, submittedToken, submissionId, replaceable, retryable, retrying, successful, state, replacementKey, replacing };
    })
    .filter((item): item is DcordTokenResult => Boolean(item));
}

function formatJson(value: unknown) {
  return JSON.stringify(value, null, 2);
}

function formatTime(value?: number | string) {
  if (!value) return "-";
  const numericValue = typeof value === "number" ? value : /^\d+$/.test(value.trim()) ? Number(value) : null;
  const normalizedValue = numericValue === null ? value : numericValue < 1_000_000_000_000 ? numericValue * 1000 : numericValue;
  const date = new Date(normalizedValue);
  if (Number.isNaN(date.getTime())) return "-";

  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short"
  }).format(date);
}

function formatTemplateNumber(value?: number) {
  return typeof value === "number" && Number.isFinite(value)
    ? new Intl.NumberFormat("en-US").format(value)
    : "-";
}

function formatDelay(value?: string | number) {
  if (typeof value === "number" && !Number.isNaN(value)) return `${value}s`;
  if (typeof value === "string" && value.trim()) return value;
  return "-";
}

function formatCountdown(seconds: number) {
  const safeSeconds = Math.max(0, Math.ceil(seconds));
  const minutes = Math.floor(safeSeconds / 60);
  const remainder = safeSeconds % 60;
  return minutes > 0 ? `${minutes}m ${String(remainder).padStart(2, "0")}s` : `${remainder}s`;
}

function formatEstimatedDuration(remaining?: number, delay?: number) {
  if (typeof remaining !== "number" || typeof delay !== "number" || !Number.isFinite(remaining) || !Number.isFinite(delay)) {
    return null;
  }
  if (remaining <= 0) return "Completion imminent";

  const totalSeconds = Math.max(Math.ceil(remaining * delay), 0);
  if (totalSeconds < 60) return "Less than 1 minute remaining";

  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor((totalSeconds % 86_400) / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  const parts: string[] = [];
  if (days) parts.push(`${days} ${days === 1 ? "day" : "days"}`);
  if (hours) parts.push(`${hours} ${hours === 1 ? "hour" : "hours"}`);
  if (minutes || parts.length === 0) parts.push(`${minutes} ${minutes === 1 ? "minute" : "minutes"}`);
  return `About ${parts.join(" ")} remaining`;
}

function formatTemplateDelay(value?: string | number) {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value !== "string") return "-";

  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? String(parsed) : value.trim() || "-";
}

function getStringField(source: OrderStatusResponse | null, keys: string[]) {
  if (!source) return "";

  for (const key of keys) {
    const value = source[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }

  return "";
}

function getNumberField(source: OrderStatusResponse | null, keys: string[]) {
  if (!source) return undefined;

  for (const key of keys) {
    const value = source[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.trim()) {
      const parsed = Number.parseFloat(value);
      if (Number.isFinite(parsed)) return parsed;
    }
  }

  return undefined;
}

function normalizeOrderService(value: string, isDcordProvider: boolean) {
  if (isDcordProvider) return "DCORD-BOOSTS";
  const normalized = value.trim().toUpperCase().replace(/[\s_]+/g, "-");
  if (["OFFLINE", "ONLINE", "PREMIUM", "NFT"].includes(normalized)) return `OAUTH-${normalized}`;
  return normalized || "UNKNOWN";
}

function getDiscordServerCreatedAt(serverId: string) {
  if (!/^\d{17,20}$/.test(serverId)) return undefined;

  try {
    const timestamp = Number((BigInt(serverId) >> 22n) + DISCORD_EPOCH_MS);
    return Number.isFinite(timestamp) ? timestamp : undefined;
  } catch {
    return undefined;
  }
}

function isTerminalStatus(status?: string) {
  const normalized = String(status ?? "").toLowerCase();
  return ["completed", "partial", "canceled", "cancelled", "terminated", "invalid", "error"].some((value) => normalized.includes(value));
}

function OrderDetailsSkeleton() {
  return (
    <section
      className="lookup-page tab-slide-in relative grid min-w-0 gap-4"
      role="status"
      aria-live="polite"
      aria-busy="true"
      aria-label="Loading order details"
    >
      <article className="app-panel lookup-workspace" aria-hidden="true">
        <header className="lookup-workspace-header">
          <div className="lookup-order-identity">
            <Skeleton className="h-10 w-10 shrink-0" />
            <div className="min-w-0">
              <Skeleton className="h-5 w-44 max-w-full" />
              <div className="mt-3 flex gap-2">
                <Skeleton className="h-9 w-24" />
                <Skeleton className="h-9 w-36" />
              </div>
            </div>
          </div>
          <div className="lookup-workspace-actions">
            <Skeleton className="h-9 w-28" />
            <Skeleton className="h-10 w-32" />
            <Skeleton className="h-10 w-10" />
          </div>
        </header>

        <section className="lookup-live-progress">
          <div className="lookup-progress-heading">
            <div>
              <Skeleton className="h-3 w-20" />
              <Skeleton className="mt-2 h-5 w-40" />
            </div>
            <div className="grid justify-items-end gap-2">
              <Skeleton className="h-8 w-16" />
              <Skeleton className="h-2.5 w-20" />
            </div>
          </div>
          <div className="lookup-progress-stats">
            {Array.from({ length: 3 }).map((_, index) => (
              <div key={index}>
                <Skeleton className="h-2.5 w-16" />
                <Skeleton className="mt-2 h-5 w-12" />
              </div>
            ))}
          </div>
          <Skeleton className="h-2 w-full" />
          <div className="lookup-progress-foot">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-3 w-36" />
          </div>
        </section>

        <div className="lookup-metrics">
          <div><Skeleton className="h-3 w-20" /><Skeleton className="mt-2 h-5 w-28" /></div>
          <div><Skeleton className="h-3 w-20" /><Skeleton className="mt-2 h-5 w-16" /></div>
        </div>

        <div className="lookup-context-row">
          <section className="lookup-order-note">
            <Skeleton className="h-9 w-9 shrink-0" />
            <div className="min-w-0 flex-1">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="mt-2 h-4 w-72 max-w-full" />
            </div>
          </section>
          <section className="lookup-delay-control">
            <Skeleton className="h-9 w-20" />
            <Skeleton className="h-10 w-20" />
            <Skeleton className="h-10 w-24" />
          </section>
        </div>
      </article>
    </section>
  );
}

export default function OrderPage() {
  const [params, setParams] = useSearchParams();
  const [uniqid, setUniqid] = useState(params.get("uniqid") ?? "");
  const providerParam = params.get("provider");
  const provider = (["dcord", "community"].includes(providerParam ?? "")
    ? providerParam
    : uniqid.toLowerCase().startsWith("dcord_") ? "dcord" : "community") as OrderProvider;
  const [result, setResult] = useState<OrderStatusResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [updatingDelay, setUpdatingDelay] = useState(false);
  const [togglingDeliveryPause, setTogglingDeliveryPause] = useState(false);
  const [restartingOrder, setRestartingOrder] = useState(false);
  const [resumingDcordOrder, setResumingDcordOrder] = useState(false);
  const [togglingDcordPause, setTogglingDcordPause] = useState(false);
  const [cancellingDcordOrder, setCancellingDcordOrder] = useState(false);
  const [startingDcordRejoin, setStartingDcordRejoin] = useState(false);
  const [showCancelDcordModal, setShowCancelDcordModal] = useState(false);
  const [cancellingCommunityOrder, setCancellingCommunityOrder] = useState(false);
  const [showCancelCommunityModal, setShowCancelCommunityModal] = useState(false);
  const [showExtendCommunityModal, setShowExtendCommunityModal] = useState(false);
  const [reactionSettingsOrder, setReactionSettingsOrder] = useState<string | null>(null);
  const [communityExtensionMonths, setCommunityExtensionMonths] = useState(1);
  const [extendingCommunityOrder, setExtendingCommunityOrder] = useState(false);
  const [replacingTokenIndex, setReplacingTokenIndex] = useState<number | null>(null);
  const [retryingTokenIndex, setRetryingTokenIndex] = useState<number | null>(null);
  const boostTokenActionPending = useRef(false);
  const [dcordReplaceQueue, setDcordReplaceQueue] = useState<number[]>([]);
  const [replacingAllCommunityMembers, setReplacingAllCommunityMembers] = useState(false);
  const [retryingFailedCommunityMembers, setRetryingFailedCommunityMembers] = useState(false);
  const [checkingCommunityMembers, setCheckingCommunityMembers] = useState(false);
  const [leavingAllCommunityMembers, setLeavingAllCommunityMembers] = useState(false);
  const [showLeaveAllCommunityModal, setShowLeaveAllCommunityModal] = useState(false);
  const [communityMemberCheckProgress, setCommunityMemberCheckProgress] = useState<CommunityMemberCheckProgress | null>(null);
  const [communityCheckNeedsBot, setCommunityCheckNeedsBot] = useState(false);
  const [deliveryClock, setDeliveryClock] = useState(() => Date.now());
  const [delayDraft, setDelayDraft] = useState("");
  const [showHumanizeAllModal, setShowHumanizeAllModal] = useState(false);
  const [humanizerPackages, setHumanizerPackages] = useState<HumanizerPackage[]>([]);
  const [selectedHumanizerPackageId, setSelectedHumanizerPackageId] = useState("");
  const [loadingHumanizerPackages, setLoadingHumanizerPackages] = useState(false);
  const [humanizingAll, setHumanizingAll] = useState(false);
  const [retryingHumanizer, setRetryingHumanizer] = useState(false);
  const humanizerActionPending = useRef(false);
  const [humanizerOrderJob, setHumanizerOrderJob] = useState<HumanizerJob | null>(null);
  const [pageLoading, setPageLoading] = useState(true);
  const [secondsUntilRefresh, setSecondsUntilRefresh] = useState(2);
  const refreshInFlightRef = useRef(false);
  const inviteUpdateRevision = useRef(0);
  const activeDcordRejoinStartedAtRef = useRef("");
  const isDcordProvider = provider === "dcord";
  const isBoostsPanel = result?.boostProvider === "boostspanel";
  const usesSalta7Humanizer = usesSalta7BoostHumanizer(result?.boostProvider);
  const boostProviderName = getBoostProviderName(result?.boostProvider);
  const isCommunityProvider = provider === "community";

  const botInvite = useMemo(() => extractBotInvite(result), [result]);
  const normalizedStatus = String(result?.status ?? "").trim().toUpperCase();
  const nextMemberTimestamp = typeof result?.nextMemberAt === "string" ? Date.parse(result.nextMemberAt) : Number.NaN;
  const nextMemberSeconds = normalizedStatus === "PROCESS" && Number.isFinite(nextMemberTimestamp)
    ? Math.max(0, Math.ceil((nextMemberTimestamp - deliveryClock) / 1_000))
    : null;
  const terminal = isTerminalStatus(result?.status);
  const isErrorStatus = ["ERROR", "INVALID", "TERMINATED"].includes(normalizedStatus);
  const isInviteMissing = isCommunityProvider && isCommunityInviteMissing(result);
  const isServerQueued = isCommunityServerQueued(result);
  const isWaitingForBot = !isInviteMissing && !isServerQueued && normalizedStatus === "WAITING" && Boolean(botInvite);
  const isRecoveringDelivery = normalizedStatus === "RECOVERING";
  const isWaitingForDcord = isDcordProvider && normalizedStatus === "WAITING";
  const isDeliveryPaused = isCommunityProvider && normalizedStatus === "PAUSED";
  const showJoinFailureAlert = isCommunityProvider && shouldShowCommunityJoinFailureAlert(result);
  const resumeFromJoinFailureAlert = showJoinFailureAlert && isDeliveryPaused;
  const isDcordDeliveryCancelled = result?.deliveryCancelled === true;
  const isDcordDeliveryPaused = isDcordProvider && normalizedStatus === "PAUSED";
  const canCancelCommunityOrder = isCommunityProvider && ["WAITING", "PROCESS", "PAUSED", "ERROR", "PARTIAL"].includes(normalizedStatus);
  const waitingForBotDetails = getPlainDetails(result?.details)
    || "Discord has not detected the configured delivery bot in the target server yet.";
  const isInvitesPaused = !isInviteMissing && normalizedStatus.includes("INVITE") && normalizedStatus.includes("PAUSED");
  const inviteRestrictionCopy = isInvitesPaused && isCommunityProvider ? getCommunityInviteRestrictionCopy(result?.inviteRestriction) : null;
  const serverId = getStringField(result, ["serverId", "server_id", "guildId", "guild_id", "id"]);
  const serverName = getStringField(result, ["serverName", "server_name", "guildName", "guild_name"]);
  const serverCreatedAt = getDiscordServerCreatedAt(serverId);
  const serviceType = normalizeOrderService(getStringField(result, ["service", "type"]), isDcordProvider);
  const serviceName = isCommunityProvider && typeof result?.categoryName === "string" ? result.categoryName : getServiceTitle(serviceType);
  const joinMethod = isCommunityProvider
    ? result?.joinMethod === "experimental_join" || result?.experimentalJoin === true
      ? "experimental_join"
      : result?.joinMethod === "directly"
        ? "directly"
        : "create_invite"
    : null;
  const joinMethodLabel = joinMethod === "experimental_join" ? "Experimental Join" : joinMethod === "directly" ? `Directly · ${result?.directJoinProvider === "dcord" ? "Dcord" : "Salta7"}` : "Create Invite";
  const JoinMethodIcon = joinMethod === "experimental_join" ? Sparkles : joinMethod === "directly" ? Zap : Bot;
  const serverMemberCount = getNumberField(result, [
    "serverMemberCount",
    "approximateMemberCount",
    "approximate_member_count",
    "memberCount",
    "member_count",
    "members"
  ]);
  const totalAmount = getNumberField(result, ["amount", "quantity"]);
  const addedAmount = getNumberField(result, ["added"]);
  const remainingAmount = isCommunityProvider ? getCommunityRemainingAmount(result, totalAmount, addedAmount)
    : typeof totalAmount === "number" && typeof addedAmount === "number" ? Math.max(totalAmount - addedAmount, 0) : undefined;
  const isResumableCommunityError = isCommunityProvider && !isInviteMissing && normalizedStatus === "ERROR" && (remainingAmount ?? 0) > 0;
  const progress = typeof totalAmount === "number" && typeof addedAmount === "number" && totalAmount > 0
    ? Math.min(Math.max(addedAmount / totalAmount, 0), 1)
    : null;
  const progressPercent = progress === null ? 0 : Math.round(progress * 100);
  const categoryAllocations = Array.isArray(result?.categoryAllocations) ? result.categoryAllocations : [];
  const currentDelay = getNumberField(result, ["delay"]);
  const speedProfile = typeof result?.speedProfile === "string" ? result.speedProfile : "custom";
  const speedPattern = getCommunitySpeedPattern(speedProfile, addedAmount);
  const balancedActiveDelay = typeof result?.activeDelay === "number" ? result.activeDelay : speedPattern?.[0];
  const estimatedCompletionSeconds = getCommunityDeliveryEstimateSeconds(speedProfile, currentDelay, totalAmount, addedAmount);
  const expiration = getOrderSupportExpiration(result);
  const estimatedCompletion = isDcordProvider || terminal || isInvitesPaused || isDeliveryPaused || isInviteMissing
    ? null
    : formatEstimatedDuration(1, estimatedCompletionSeconds);
  const dcordTokenResults = getDcordTokenResults(result);
  const dcordTokenCount = getNumberField(result, ["tokenCount"]);
  const hasQueuedDcordTokens = dcordTokenResults.some((item) => item.status.toLowerCase() === "queued");
  const boostsPanelNeedsReview = isBoostsPanel && !hasQueuedDcordTokens && dcordTokenResults.some(item => item.status === "verifying");
  const dcordCompletedTokenCount = dcordTokenResults.filter((item) => item.state !== "pending").length;
  const dcordRejoinJob = result?.dcordRejoinJob;
  const dcordRejoinRunning = dcordRejoinJob?.status === "running";
  const dcordRejoinResults = Array.isArray(dcordRejoinJob?.results) ? dcordRejoinJob.results : [];
  const storedHumanizerOrderJob = result?.humanizerJob && typeof result.humanizerJob === "object" && !Array.isArray(result.humanizerJob)
    ? result.humanizerJob as HumanizerJob
    : null;
  const effectiveHumanizerOrderJob = humanizerOrderJob ?? storedHumanizerOrderJob;
  const humanizerOrderCompleted = effectiveHumanizerOrderJob?.completed ?? 0;
  const humanizerOrderTotal = effectiveHumanizerOrderJob?.total ?? dcordTokenResults.length;
  const humanizedTokenCount = effectiveHumanizerOrderJob?.results.filter((item) => item.state === "success").length ?? 0;
  const allOrderTokensHumanized = humanizerOrderTotal > 0 && humanizedTokenCount >= humanizerOrderTotal;
  const failedHumanizerCount = effectiveHumanizerOrderJob?.results.filter(item => item.state === "failed" && !item.taskPending && !item.transportUncertain).length ?? 0;
  const humanizerRetryBlocked = humanizingAll || ["queued", "running"].includes(String(result?.humanizerStatus))
    || !["completed", "failed"].includes(effectiveHumanizerOrderJob?.status ?? "")
    || effectiveHumanizerOrderJob?.results.some(item => item.taskPending || item.transportUncertain);
  const replaceableDcordTokenIndices = dcordTokenResults
    .filter((item) => item.state === "error" && item.replaceable)
    .map((item) => item.index);
  const communityMemberResults = useMemo(() => getCommunityMemberResults(result), [result]);
  const displayedCommunityMembers = useMemberLogOrder(communityMemberResults, uniqid ?? "");
  const autoLeaveJob = result?.autoLeaveJob;
  const autoLeaveRunning = autoLeaveJob?.status === "running";
  const leaveUpdatedAt = Date.parse(result?.membersLeaveJob?.updatedAt ?? result?.membersLeaveJob?.startedAt ?? "");
  const manualLeaveRunning = ["starting", "running"].includes(result?.membersLeaveJob?.status ?? "")
    && (!Number.isFinite(leaveUpdatedAt) || leaveUpdatedAt > Date.now() - 5 * 60_000);
  const leaveAttemptBeforeStart = useRef<string | undefined>();
  const leaveAttemptTotal = useRef(0);
  const currentLeaveProgress = result?.membersLeaveJob;
  const leaveProgress = autoLeaveRunning ? autoLeaveJob : leavingAllCommunityMembers && currentLeaveProgress?.startedAt === leaveAttemptBeforeStart.current
    ? { processed: 0, total: leaveAttemptTotal.current } : currentLeaveProgress;
  const reactionDeliveryRunning = result?.customerReactions?.requests.some((request) => request.assignedCount > request.completedCount + request.failedCount + request.cancelledCount) === true;
  const autoReplacePending = result?.autoReplace === true && !result.autoReplaceStopped && ["PARTIAL", "ERROR"].includes(normalizedStatus);
  const refreshComplete = terminal && !autoReplacePending && !autoLeaveRunning && !manualLeaveRunning && !leavingAllCommunityMembers && !reactionDeliveryRunning;
  const communityMemberJoining = communityMemberResults.some((item) => item.state.toLowerCase() === "joining");
  const showNextMemberActivity = isCommunityProvider && normalizedStatus === "PROCESS" && typeof remainingAmount === "number" && remainingAmount > 0;
  const nextMemberActivityValue = nextMemberSeconds !== null && nextMemberSeconds > 0
    ? formatCountdown(nextMemberSeconds)
    : communityMemberJoining ? "Joining now" : "Preparing...";
  const nextMemberActivityLabel = nextMemberSeconds !== null && nextMemberSeconds > 0
    ? "Next member in"
    : communityMemberJoining ? "Member delivery" : "Next member";
  const communityReplacementRunning = communityMemberResults.some((item) => item.state.toLowerCase() === "replacing");
  const communityReplacementStatusAllowed = !isInviteMissing && ["PARTIAL", "COMPLETED", "ERROR"].includes(normalizedStatus);
  const communityCompletedCount = communityMemberResults.filter((item) => !["queued", "joining", "replacing"].includes(item.state.toLowerCase())).length;
  const communityMembersStillInServerCount = communityMemberResults.filter((item) => item.state.toLowerCase() === "joined" && item.membershipStatus !== "removed" && item.leaveAllStatus !== "failed").length;
  const communityLeaveFailed = communityMemberResults.some((item) => item.state.toLowerCase() === "joined" && item.membershipStatus !== "removed" && item.leaveAllStatus === "failed");
  const leaveAllCommunityUsed = Boolean(result?.publicLeaveAllRequestedAt || result?.membersLeaveAllRequestedAt || result?.membersLeftAt || autoLeaveJob);
  const canLeaveAllCommunityMembers = isCommunityProvider && isCommunityDeliverySettled(result)
    && communityMembersStillInServerCount > 0 && !leavingAllCommunityMembers && !checkingCommunityMembers
    && !autoLeaveRunning && !manualLeaveRunning && !replacingAllCommunityMembers && !retryingFailedCommunityMembers;
  const leaveAllUnavailableReason = communityMembersStillInServerCount === 0 && communityLeaveFailed
    ? "Failed members will not be retried."
    : communityMembersStillInServerCount === 0 && leaveAllCommunityUsed
    ? "All delivered members have left."
    : !isCommunityDeliverySettled(result)
    ? "Wait for member delivery and replacements to finish before using Leave all."
    : "Wait for the current member operation to finish.";
  const inactiveCommunityMemberCount = communityMemberResults.filter((item) => item.authorizationStatus === "inactive").length;
  const failedCommunityMemberCount = communityMemberResults.filter((item) => item.state.toLowerCase() === "failed").length;
  const isOnlinerReplacementEligible = (item: CommunityMemberResult) => {
    if (item.onlinerLive !== false) return false;
    const allocation = getCommunityResultAllocation({ categoryAllocations, categoryId: result?.categoryId }, item);
    if ((allocation?.checkReplacementEnabled ?? result?.categoryCheckReplacementEnabled) === false) return false;
    const expirationValue = allocation?.expiredAt ?? result?.expiredAt ?? result?.expired_at;
    const expirationTime = expirationValue ? new Date(expirationValue).getTime() : Number.NaN;
    if (Number.isFinite(expirationTime) && expirationTime <= Date.now()) return false;
    const checkedAt = item.onlinerCheckedAt ? new Date(item.onlinerCheckedAt).getTime() : Number.NaN;
    return Number.isFinite(checkedAt) && checkedAt >= Date.now() - 5 * 60_000;
  };
  const replaceableCommunityMemberIndices = communityMemberResults
    .filter((item) => item.membershipStatus !== "removed" && (["failed", "blocked", "already_member"].includes(item.state.toLowerCase()) || isOnlinerReplacementEligible(item)))
    .map((item) => item.index);
  const summary = isDcordProvider
    ? [
        { label: "Duration", value: result?.boostStockPool === "rotating" ? `${getRotatingDurationDays(result)} Days · Rotating stock` : result?.duration === 1 || result?.duration === 3 ? `${result.duration} Month` : "-" },
        { label: "Token progress", value: `${dcordCompletedTokenCount}/${result?.tokenCount ?? "-"}` }
      ]
    : [
        { label: "Expiration", value: formatTime(expiration ?? undefined) },
        { label: "Join delay", value: speedPattern ? `${getCommunitySpeedLabel(speedProfile)} · ${balancedActiveDelay}s` : formatDelay(result?.delay) }
      ];

  useEffect(() => {
    const incoming = params.get("uniqid");
    if (incoming) {
      setUniqid(incoming);
      void lookup(incoming);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!result || window.location.hash !== "#member-log") return;
    const frame = window.requestAnimationFrame(() => document.getElementById("member-log")?.scrollIntoView({ behavior: "smooth", block: "start" }));
    return () => window.cancelAnimationFrame(frame);
  }, [result?.uniqid]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setPageLoading(false);
    }, 300);

    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (normalizedStatus !== "PROCESS" || !Number.isFinite(nextMemberTimestamp) || nextMemberTimestamp <= Date.now()) return;
    setDeliveryClock(Date.now());
    const timer = window.setInterval(() => setDeliveryClock(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [nextMemberTimestamp, normalizedStatus]);

  useEffect(() => {
    if (!showCancelDcordModal && !showCancelCommunityModal && !showExtendCommunityModal && !showLeaveAllCommunityModal && !showHumanizeAllModal) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !cancellingDcordOrder) setShowCancelDcordModal(false);
      if (event.key === "Escape" && !cancellingCommunityOrder) setShowCancelCommunityModal(false);
      if (event.key === "Escape" && !extendingCommunityOrder) setShowExtendCommunityModal(false);
      if (event.key === "Escape" && !leavingAllCommunityMembers) setShowLeaveAllCommunityModal(false);
      if (event.key === "Escape" && !humanizingAll) setShowHumanizeAllModal(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [showCancelDcordModal, showCancelCommunityModal, showExtendCommunityModal, showLeaveAllCommunityModal, showHumanizeAllModal, cancellingDcordOrder, cancellingCommunityOrder, extendingCommunityOrder, leavingAllCommunityMembers, humanizingAll]);

  useEffect(() => {
    const jobId = typeof result?.humanizerJobId === "string" ? result.humanizerJobId : "";
    const status = String(result?.humanizerStatus ?? "").toLowerCase();
    if (!jobId || !["queued", "running"].includes(status)) return;
    setHumanizingAll(true);
    let active = true;
    let requestRunning = false;
    let finished = false;
    const poll = async () => {
      if (requestRunning || finished) return;
      requestRunning = true;
      try {
        const target = String(result?.uniqid ?? uniqid).trim();
        if (!target) return;
        const updated = await getOrderStatus(target, "dcord");
        if (!active) return;
        setResult((current) => mergeOrderStatus(current, updated));
        const job = updated.humanizerJob as HumanizerJob | undefined;
        if (!job || job.id !== jobId) return;
        setHumanizerOrderJob(job);
        if (!active || ["queued", "running"].includes(job.status)) return;
        finished = true;
        setHumanizingAll(false);
        setRetryingHumanizer(false);
        const partial = job.results.filter(result => result.state === "partial").length;
        toast.success(updated.boostProvider === "salta7" && partial
          ? `Humanizer finished: ${job.succeeded} complete, ${partial} partial, ${job.failed - partial} failed.`
          : `Humanizer finished: ${job.succeeded}/${job.total} tokens updated.`);
      } catch {
        // Keep the order page usable while the job endpoint is temporarily unavailable.
      } finally {
        requestRunning = false;
      }
    };
    const timer = window.setInterval(() => void poll(), 1_000);
    void poll();
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [result?.humanizerJobId, result?.humanizerStatus, result?.uniqid, uniqid]);

  useEffect(() => {
    if (!dcordRejoinRunning) return;
    if (dcordRejoinJob?.startedAt) activeDcordRejoinStartedAtRef.current = dcordRejoinJob.startedAt;
    const target = String(result?.uniqid ?? uniqid).trim();
    if (!target) return;
    let active = true;
    let requestRunning = false;
    const poll = async () => {
      if (requestRunning) return;
      requestRunning = true;
      try {
        const updated = await getOrderStatus(target, "dcord");
        if (active) setResult((current) => mergeOrderStatus(current, updated));
      } catch {
        // Keep the latest progress visible and retry on the next poll.
      } finally {
        requestRunning = false;
      }
    };
    const timer = window.setInterval(() => void poll(), 1_000);
    void poll();
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [dcordRejoinJob?.startedAt, dcordRejoinRunning, result?.uniqid, uniqid]);

  useEffect(() => {
    if (!dcordRejoinJob?.completedAt || !activeDcordRejoinStartedAtRef.current) return;
    if (activeDcordRejoinStartedAtRef.current !== dcordRejoinJob.startedAt) return;
    activeDcordRejoinStartedAtRef.current = "";
    if (dcordRejoinJob.failed > 0) {
      toast.error(`Re-join finished: ${dcordRejoinJob.succeeded}/${dcordRejoinJob.total} joined, ${dcordRejoinJob.failed} failed.`);
    } else {
      toast.success(`Re-join completed: ${dcordRejoinJob.succeeded}/${dcordRejoinJob.total} joined.`);
    }
  }, [dcordRejoinJob?.completedAt, dcordRejoinJob?.failed, dcordRejoinJob?.startedAt, dcordRejoinJob?.succeeded, dcordRejoinJob?.total]);

  useEffect(() => {
    const target = String(result?.uniqid ?? uniqid).trim();
    const refreshEvery = 2;
    setSecondsUntilRefresh(refreshComplete ? 0 : refreshEvery);
    if (!target || refreshComplete) return;

    let remaining = refreshEvery;

    const timer = window.setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        remaining = refreshEvery;
        if (!refreshInFlightRef.current) {
          refreshInFlightRef.current = true;
          const revision = inviteUpdateRevision.current;
          void getOrderStatus(target, provider)
            .then((data) => {
              if (revision === inviteUpdateRevision.current) setResult((current) => mergeOrderStatus(current, data));
            })
            .catch(() => {
              // Keep the last loaded admin order visible and retry on the next cycle.
            })
            .finally(() => {
              refreshInFlightRef.current = false;
            });
        }
      }
      setSecondsUntilRefresh(remaining);
    }, 1000);

    return () => window.clearInterval(timer);
  }, [provider, refreshComplete, result?.uniqid, uniqid]);

  async function lookup(customId?: string) {
    const target = (customId ?? uniqid).trim();
    if (!target) {
      toast.error("Order ID is required.");
      return;
    }

    setLoading(true);

    try {
      const data = await getOrderStatus(target, provider);
      setResult(data);
      setCommunityCheckNeedsBot(false);
      setDelayDraft(String(typeof data.delay === "number" ? data.delay : data.delay ?? ""));
      toast.success(`Loaded ${target}.`);
      setParams({ uniqid: target, provider });
    } catch (error) {
      setResult(null);
      toast.error(error instanceof Error ? error.message : "Order could not be found.");
    } finally {
      setLoading(false);
    }
  }

  async function openHumanizeAllModal() {
    setShowHumanizeAllModal(true);
    if (humanizerPackages.length || loadingHumanizerPackages) return;
    try {
      setLoadingHumanizerPackages(true);
      const packages = await getHumanizerPackages();
      setHumanizerPackages(packages);
      setSelectedHumanizerPackageId((current) => current || packages[0]?.id || "");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Humanizer packages could not be loaded.");
    } finally {
      setLoadingHumanizerPackages(false);
    }
  }

  async function handleHumanizeAll() {
    const target = String(result?.uniqid ?? uniqid).trim();
    if (!target || humanizingAll || humanizerActionPending.current) return;
    if (!selectedHumanizerPackageId) {
      toast.error("Choose a Humanizer package.");
      return;
    }
    try {
      humanizerActionPending.current = true;
      setHumanizerOrderJob(null);
      setHumanizingAll(true);
      const data = await startDcordOrderHumanizer(target, selectedHumanizerPackageId);
      setHumanizerOrderJob(data.job);
      setResult((current) => mergeOrderStatus(current, data.order));
      setShowHumanizeAllModal(false);
      toast.success(`Humanizer started for ${data.job.total} assigned tokens.`);
    } catch (error) {
      setHumanizingAll(false);
      toast.error(error instanceof Error ? error.message : "Humanizer could not be started.");
    } finally {
      humanizerActionPending.current = false;
    }
  }

  async function handleRetryFailedHumanizer() {
    const target = String(result?.uniqid ?? uniqid).trim();
    const jobId = effectiveHumanizerOrderJob?.id;
    if (!target || !jobId || !failedHumanizerCount || humanizerRetryBlocked || humanizerActionPending.current) return;
    humanizerActionPending.current = true;
    setRetryingHumanizer(true);
    setHumanizingAll(true);
    try {
      const data = await retryFailedDcordOrderHumanizer(target, jobId);
      setHumanizerOrderJob(data.job);
      setResult(current => mergeOrderStatus(current, data.order));
      toast.success(`Humanizer retry started for ${failedHumanizerCount} failed tokens.`);
    } catch (error) {
      setRetryingHumanizer(false);
      setHumanizingAll(false);
      toast.error(error instanceof Error ? error.message : "Humanizer retry could not be started.");
    } finally {
      humanizerActionPending.current = false;
    }
  }

  async function handleUpdateDelay(delayOverride?: number, nextSpeedProfile: "safe" | "balanced" | "balanced2" | "fast" | "custom" = "custom") {
    const target = (result?.uniqid ?? uniqid).trim();
    const delay = delayOverride ?? Number.parseInt(delayDraft, 10);

    if (!target) {
      toast.error("Order ID is required.");
      return;
    }

    if (!Number.isFinite(delay) || delay < 0) {
      toast.error("Delay must be zero or a positive number.");
      return;
    }

    try {
      setUpdatingDelay(true);
      setDelayDraft(String(delay));
      setResult((current) => (current ? { ...current, delay, ...(isCommunityProvider ? { speedProfile: nextSpeedProfile } : {}) } : current));
      const updated = await updateOrderDelay(target, delay, provider, isCommunityProvider ? nextSpeedProfile : undefined);
      if (updated && typeof updated === "object" && !Array.isArray(updated)) {
        setResult((current) => mergeOrderStatus(current, updated as OrderStatusResponse));
      }
      toast.success(delay === 0 ? "Delay cancelled." : "Delay updated.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Delay could not be updated.");
      void lookup(target);
    } finally {
      setUpdatingDelay(false);
    }
  }

  async function handleToggleDeliveryPause() {
    const target = String(result?.uniqid ?? uniqid).trim();
    if (!target || !isCommunityProvider || isInviteMissing || togglingDeliveryPause || (terminal && !isResumableCommunityError)) return;

    try {
      setTogglingDeliveryPause(true);
      const data = isDeliveryPaused || isResumableCommunityError
        ? await resumeCommunityOrder(target)
        : await pauseCommunityOrder(target);
      setResult((current) => mergeOrderStatus(current, data));
      toast.success(isDeliveryPaused || isResumableCommunityError ? "Delivery resumed." : "Delivery paused.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Delivery state could not be changed.");
    } finally {
      setTogglingDeliveryPause(false);
    }
  }

  async function handleReplaceInvite(invite: string) {
    const target = String(result?.uniqid ?? uniqid).trim();
    const updated = await replaceCommunityOrderInvite(target, invite);
    inviteUpdateRevision.current += 1;
    setResult((current) => current?.uniqid === target ? mergeOrderStatus(current, updated) : current);
    toast.success("Discord invite updated.");
  }

  async function handleExtendCommunityOrder() {
    const target = String(result?.uniqid ?? uniqid).trim();
    if (!target || !isCommunityProvider || extendingCommunityOrder) return;

    try {
      setExtendingCommunityOrder(true);
      const updated = await extendCommunityOrderSupport(target, communityExtensionMonths);
      setResult((current) => mergeOrderStatus(current, updated));
      setShowExtendCommunityModal(false);
      toast.success(`Support period extended by ${communityExtensionMonths} month${communityExtensionMonths === 1 ? "" : "s"}.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Support period could not be extended.");
    } finally {
      setExtendingCommunityOrder(false);
    }
  }

  async function handleRestartOrder() {
    const target = String(result?.uniqid ?? uniqid).trim();
    if (!target || !isInvitesPaused || restartingOrder) return;

    try {
      setRestartingOrder(true);
      if (!isCommunityProvider) return;
      const restarted = await restartCommunityOrder(target);
      setResult((current) => mergeOrderStatus(current, restarted));
      toast.success("Server restriction checked.");

      try {
        const data = await getOrderStatus(target, provider);
        setResult((current) => mergeOrderStatus(current, data));
      } catch {
        // Live refresh will verify the updated status on the next cycle.
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Order could not be restarted.");
    } finally {
      setRestartingOrder(false);
    }
  }

  async function handleResumeDcordOrder() {
    const target = String(result?.uniqid ?? uniqid).trim();
    if (!target || !isWaitingForDcord || !hasQueuedDcordTokens || resumingDcordOrder) return;

    try {
      setResumingDcordOrder(true);
      const data = await resumeDcordBoostOrder(target);
      setResult((current) => mergeOrderStatus(current, data));
      toast.success("Dcord delivery check started.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Dcord delivery could not be resumed.");
    } finally {
      setResumingDcordOrder(false);
    }
  }

  async function handleToggleDcordPause() {
    const target = String(result?.uniqid ?? uniqid).trim();
    if (!target || !isDcordProvider || terminal || togglingDcordPause || cancellingDcordOrder) return;

    try {
      setTogglingDcordPause(true);
      const data = isDcordDeliveryPaused
        ? await resumeDcordBoostOrder(target)
        : await pauseDcordBoostOrder(target);
      setResult((current) => mergeOrderStatus(current, data));
      toast.success(isDcordDeliveryPaused ? "Boost delivery resumed." : "Boost delivery paused.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Boost delivery state could not be changed.");
    } finally {
      setTogglingDcordPause(false);
    }
  }

  async function handleRejoinDcordOrder() {
    const target = String(result?.uniqid ?? uniqid).trim();
    if (!target || startingDcordRejoin || dcordRejoinRunning) return;
    try {
      setStartingDcordRejoin(true);
      const data = await rejoinDcordBoostOrder(target);
      if (data.dcordRejoinJob?.startedAt) activeDcordRejoinStartedAtRef.current = data.dcordRejoinJob.startedAt;
      setResult((current) => mergeOrderStatus(current, data));
      toast.success("Re-join started. Boost delivery will not run.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Re-join could not be started.");
    } finally {
      setStartingDcordRejoin(false);
    }
  }

  async function handleCancelDcordOrder() {
    const target = String(result?.uniqid ?? uniqid).trim();
    if (!target || !isDcordProvider || terminal || cancellingDcordOrder || togglingDcordPause) return;

    try {
      setCancellingDcordOrder(true);
      const data = await cancelDcordBoostOrder(target);
      setResult((current) => mergeOrderStatus(current, data));
      toast.success("Delivery cancelled. Order marked as Error.");
      setShowCancelDcordModal(false);
      setDcordReplaceQueue([]);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Dcord delivery could not be cancelled.");
    } finally {
      setCancellingDcordOrder(false);
    }
  }

  async function handleCancelCommunityOrder() {
    const target = String(result?.uniqid ?? uniqid).trim();
    if (!target || !canCancelCommunityOrder || cancellingCommunityOrder) return;

    try {
      setCancellingCommunityOrder(true);
      const data = await cancelCommunityOrder(target);
      setResult(data);
      setShowCancelCommunityModal(false);
      toast.success("Members delivery cancelled.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Members delivery could not be cancelled.");
    } finally {
      setCancellingCommunityOrder(false);
    }
  }

  async function handleReplaceDcordToken(resultIndex: number) {
    if (isDcordDeliveryCancelled || cancellingDcordOrder || boostTokenActionPending.current || retryingTokenIndex !== null) return;
    const target = String(result?.uniqid ?? uniqid).trim();
    if (!target) {
      toast.error("Order ID is required.");
      return;
    }

    try {
      boostTokenActionPending.current = true;
      setReplacingTokenIndex(resultIndex);
      const payload = await replaceDcordBoostToken(target, resultIndex);
      setResult((current) => mergeOrderStatus(current, payload.order));
      toast.success("Replacement token started.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Token could not be replaced.");
    } finally {
      boostTokenActionPending.current = false;
      setReplacingTokenIndex(null);
    }
  }

  async function handleRetryDcordToken(resultIndex: number) {
    const target = String(result?.uniqid ?? uniqid).trim();
    if (isDcordDeliveryCancelled || cancellingDcordOrder || !target || boostTokenActionPending.current || replacingTokenIndex !== null || dcordReplaceQueue.length || normalizedStatus === "PROCESS") return;
    boostTokenActionPending.current = true;
    setRetryingTokenIndex(resultIndex);
    try {
      const updated = await retryDcordBoostToken(target, resultIndex);
      setResult(current => mergeOrderStatus(current, updated));
      toast.success("Account retry started.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Account could not be retried.");
    } finally {
      boostTokenActionPending.current = false;
      setRetryingTokenIndex(null);
    }
  }

  function handleReplaceAllDcordTokens() {
    const target = String(result?.uniqid ?? uniqid).trim();
    if (isDcordDeliveryCancelled || cancellingDcordOrder || !target || boostTokenActionPending.current || replacingTokenIndex !== null || retryingTokenIndex !== null || normalizedStatus === "PROCESS" || !replaceableDcordTokenIndices.length) return;
    setDcordReplaceQueue(replaceableDcordTokenIndices);
    toast.success(`${replaceableDcordTokenIndices.length} token replacement${replaceableDcordTokenIndices.length === 1 ? "" : "s"} queued.`);
  }

  useEffect(() => {
    const nextIndex = dcordReplaceQueue[0];
    const target = String(result?.uniqid ?? uniqid).trim();
    if (isDcordDeliveryCancelled || cancellingDcordOrder || nextIndex === undefined || !target || boostTokenActionPending.current || replacingTokenIndex !== null || retryingTokenIndex !== null || normalizedStatus === "PROCESS") return;

    void (async () => {
      try {
        boostTokenActionPending.current = true;
        setReplacingTokenIndex(nextIndex);
        const payload = await replaceDcordBoostToken(target, nextIndex);
        setResult((current) => mergeOrderStatus(current, payload.order));
        setDcordReplaceQueue((current) => current.slice(1));
      } catch (error) {
        setDcordReplaceQueue([]);
        toast.error(error instanceof Error ? error.message : "Bulk token replacement stopped.");
      } finally {
        boostTokenActionPending.current = false;
        setReplacingTokenIndex(null);
      }
    })();
  }, [dcordReplaceQueue, isDcordDeliveryCancelled, cancellingDcordOrder, normalizedStatus, replacingTokenIndex, retryingTokenIndex, result?.uniqid, uniqid]);

  async function handleCheckCommunityMembers() {
    const target = String(result?.uniqid ?? uniqid).trim();
    if (!target || checkingCommunityMembers) return;
    try {
      setCheckingCommunityMembers(true);
      setCommunityMemberCheckProgress({ active: true, total: communityMemberResults.length, checked: 0, stage: "starting" });
      let progressRequestRunning = false;
      const progressTimer = window.setInterval(() => {
        if (progressRequestRunning) return;
        progressRequestRunning = true;
        void getCommunityOrderMemberCheckProgress(target)
          .then(setCommunityMemberCheckProgress)
          .catch(() => {})
          .finally(() => { progressRequestRunning = false; });
      }, 500);
      try {
      const data = await checkCommunityOrderMembers(target);
      setResult(data.order);
      setCommunityCheckNeedsBot(false);
      toast.success(`${data.summary.onliner.live} Online, ${data.summary.onliner.offline} Offline${data.summary.onliner.skipped ? ` · ${data.summary.onliner.skipped} skipped by category` : ""}.`);
      } finally {
        window.clearInterval(progressTimer);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Members could not be checked.";
      if (/add the bot to .*discord server/i.test(message)) {
        const errorBotInvite = extractBotInviteFromError(error);
        if (errorBotInvite) setResult((current) => current ? { ...current, botInvite: errorBotInvite } : current);
        setCommunityCheckNeedsBot(true);
      }
      toast.error(message);
    } finally {
      setCheckingCommunityMembers(false);
      setCommunityMemberCheckProgress(null);
    }
  }

  async function handleLeaveAllCommunityMembers() {
    const target = String(result?.uniqid ?? uniqid).trim();
    if (!target || !canLeaveAllCommunityMembers) return;
    try {
      leaveAttemptBeforeStart.current = result?.membersLeaveJob?.startedAt;
      leaveAttemptTotal.current = communityMembersStillInServerCount;
      setLeavingAllCommunityMembers(true);
      setShowLeaveAllCommunityModal(false);
      const data = await leaveAllCommunityOrderMembers(target);
      setResult(data.order);
      toast.success(`${data.summary.left} left, ${data.summary.alreadyLeft} already outside${data.summary.failed ? `, ${data.summary.failed} failed` : ""}.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Members could not leave the server.");
    } finally {
      setLeavingAllCommunityMembers(false);
    }
  }

  async function handleReplaceAllCommunityMembers() {
    const target = String(result?.uniqid ?? uniqid).trim();
    if (!target || !communityReplacementStatusAllowed || communityReplacementRunning || !replaceableCommunityMemberIndices.length) return;
    try {
      setReplacingAllCommunityMembers(true);
      const data = await replaceAllCommunityMembers(target);
      setResult((current) => mergeOrderStatus(current, data));
      setCommunityCheckNeedsBot(false);
      toast.success("Available replacement members started with the order delay.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Bulk replacement could not be started.";
      if (/add the bot to .*discord server/i.test(message)) {
        const errorBotInvite = extractBotInviteFromError(error);
        if (errorBotInvite) setResult((current) => current ? { ...current, botInvite: errorBotInvite } : current);
        setCommunityCheckNeedsBot(true);
      }
      toast.error(message);
    } finally {
      setReplacingAllCommunityMembers(false);
    }
  }

  async function handleRetryFailedCommunityMembers() {
    const target = String(result?.uniqid ?? uniqid).trim();
    if (!target || retryingFailedCommunityMembers || !communityReplacementStatusAllowed || !failedCommunityMemberCount) return;
    try {
      setRetryingFailedCommunityMembers(true);
      const data = await retryFailedCommunityMembers(target);
      setResult((current) => mergeOrderStatus(current, data));
      toast.success(`${failedCommunityMemberCount} failed member${failedCommunityMemberCount === 1 ? "" : "s"} queued again.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed members could not be retried.");
    } finally {
      setRetryingFailedCommunityMembers(false);
    }
  }

  async function copyBotInvite() {
    if (!botInvite) return;
    try {
      await navigator.clipboard.writeText(botInvite);
      toast.success("Bot invite link copied.");
    } catch {
      toast.error("Bot invite link could not be copied.");
    }
  }

  async function copyPublicMonitorLink() {
    const target = String(result?.uniqid ?? uniqid).trim();
    if (!target) return;

    try {
      await navigator.clipboard.writeText(getPublicMonitorLink(target));
      toast.success("Public monitor link copied.");
    } catch {
      toast.error("Public monitor link could not be copied.");
    }
  }

  function openPublicMonitorLink() {
    const target = String(result?.uniqid ?? uniqid).trim();
    if (!target) return;
    window.open(getPublicMonitorLink(target), "_blank", "noopener,noreferrer");
  }

  function getPublicMonitorLink(target: string) {
    const url = new URL(`/monitor/${encodeURIComponent(target)}`, window.location.origin);
    url.searchParams.set("eldorado", result?.isEldoradoSale === false ? "0" : "1");
    return url.toString();
  }

  async function copyDeliveryTemplate() {
    const target = String(result?.uniqid ?? uniqid).trim();

    if (!target) {
      toast.error("Order ID is required.");
      return;
    }

    const deliveryTiming = getCommunitySpeedDescription(speedProfile, formatTemplateDelay(result?.delay));
    const reactions = result?.customerReactions;
    const formatReactionCount = (count: number) => count.toLocaleString("en-US");
    const reactionInstructions = reactions && reactions.dailyLimit > 0
      ? [
          "✨ MESSAGE REACTIONS",
          ...(reactions.enabled ? [
            `Current limit: ${formatReactionCount(reactions.todayLimit)} reactions.`,
            `Daily limit: ${formatReactionCount(reactions.dailyLimit)} reactions.`,
            `Used: ${formatReactionCount(reactions.used)} · Remaining: ${formatReactionCount(reactions.remaining)}`,
            "Open Reactions on your order monitor and paste a Discord message link to send reactions.",
            reactions.resetsAt === null ? "Available during your support period. The first reset occurs 24 hours after all initial reactions are delivered. Later resets occur every 24 hours."
              : "Available during your support period. Reaction allowances renew every 24 hours.",
            ...(!reactions.ready ? ["Reactions become available after member delivery."] : [])
          ] : [reactions.disabled ? "Reactions are currently disabled for this order." : "Reactions are currently unavailable for this order."])
        ]
      : [];
    const isExperimentalJoin = result?.joinMethod === "experimental_join" || result?.experimentalJoin === true;
    const requiredPermissionLine = isExperimentalJoin
      ? "🔑 Required bot permissions: Manage Server, Kick Members, and Create Invite."
      : "🔑 Required bot permission: Create Invite.";
    const permissionNotice = isExperimentalJoin
      ? "These permissions are mandatory for Experimental Join and must remain enabled until delivery is complete."
      : "The bot uses Create Invite for this order. You can remove the bot after delivery is complete.";
    const botInstructions = botInvite
      ? [
          "Please add the Members bot to your Discord server so we can begin delivery.",
          "",
          requiredPermissionLine,
          "",
          permissionNotice,
          "",
          "🤖 Add Bot:",
          botInvite,
          ""
        ]
      : result?.joinMethod === "directly"
        ? []
        : [
            "✅ The Members bot has already been added to your Discord server.",
            "",
            requiredPermissionLine,
            "",
            permissionNotice,
            "",
            "Please keep the bot in the server until delivery is complete.",
            ""
          ];
    const message = isCommunityProvider
      ? [
          ...botInstructions,
          "📊 Order Monitor:",
          getPublicMonitorLink(target),
          "",
          "🛡️ CHECK MEMBERS & REPLACEMENT",
          "If you purchased Online Members, use Check Members during the guarantee period. Offline members can be replaced within the guarantee period.",
          ...(reactionInstructions.length ? ["", ...reactionInstructions] : []),
          "",
          `⚙️ Time between joins: ${deliveryTiming}`,
          "Adjust it from the order monitor."
        ].join("\n")
      : [
          "Please add our bot to your server to start the delivery.",
          "",
          "🔑 Required Permission: Create Invite.",
          "",
          "You can remove the bot from your server after all members have been added.",
          "",
          "🤖 Add Bot:",
          botInvite,
          "",
          "📊 Order Monitor:",
          getPublicMonitorLink(target),
          "",
          `⚙️ Join Delay: ${formatTemplateDelay(result?.delay)} seconds (Fully customizable.)`
        ].join("\n");

    try {
      await navigator.clipboard.writeText(message);
      toast.success("Delivery template copied.");
    } catch {
      toast.error("Delivery template could not be copied.");
    }
  }

  const shell = "app-panel";
  if (pageLoading || (loading && !result)) {
    return <OrderDetailsSkeleton />;
  }

  return (
    <section className="lookup-page tab-slide-in relative grid min-w-0 gap-4">
      {result ? (
        <OrderDetailsLayout standaloneSections={isCommunityProvider} overview={<>
          <header className="lookup-workspace-header">
            <div className="lookup-order-identity">
              <span className="lookup-provider-mark" aria-hidden="true">
                {isDcordProvider || isCommunityProvider ? <Bot className="h-4 w-4" /> : <FileJson className="h-4 w-4" />}
              </span>
              <div className="min-w-0">
                <h2>{serverName || serverId || "Discord server"}</h2>
                <div className="lookup-order-labels">
                  <OrderStatusIndicator status={isInviteMissing ? "PAUSED" : result.status ?? "UNKNOWN"} label={inviteRestrictionCopy ? "Server access paused" : undefined} />
                  {result.autoReplace ? <Badge variant={result.autoReplaceStopped ? "secondary" : "default"}><RefreshCw aria-hidden="true" />Auto-replace · {result.autoReplaceRounds ?? 0} rounds{result.autoReplaceStopped === "limit_reached" ? " · Limit reached" : result.autoReplaceStopped ? " · Stopped" : ""}</Badge> : null}
                  <span className="lookup-service-name">
                    <small>Service</small>
                    <strong>{serviceName}{isDcordProvider ? ` · ${boostProviderName}` : ""}</strong>
                    <code>{isDcordProvider ? `${boostProviderName.toUpperCase()}-BOOSTS` : serviceType}</code>
                  </span>
                  {isCommunityProvider ? <OrderBotField order={result} /> : null}
                  {joinMethod ? (
                    <span className="lookup-join-method" data-join-method={joinMethod}>
                      <small>Join method</small>
                      <strong><JoinMethodIcon className="h-3.5 w-3.5" aria-hidden="true" /> {joinMethodLabel}</strong>
                    </span>
                  ) : null}
                </div>
              </div>
            </div>

            <div className="lookup-workspace-actions">
              <span className="lookup-live-refresh" data-active={!terminal}>
                <span aria-hidden="true" />
                {terminal ? "Refresh complete" : `Live refresh · ${secondsUntilRefresh}s`}
              </span>
              {!isDcordProvider && result?.isEldoradoSale !== false ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  title="Copy delivery template message"
                  onClick={() => void copyDeliveryTemplate()}
                >
                  <MessageSquareText className="h-4 w-4" aria-hidden="true" /> Delivery template
                </Button>
              ) : null}
              <Button type="button" variant="secondary" size="sm" onClick={() => void copyPublicMonitorLink()}>
                <Copy className="h-4 w-4" aria-hidden="true" /> Monitor link
              </Button>
              {canCancelCommunityOrder ? (
                <Button type="button" variant="destructive" size="sm" onClick={() => setShowCancelCommunityModal(true)} disabled={cancellingCommunityOrder}>
                  <X className="h-4 w-4" aria-hidden="true" />
                  {cancellingCommunityOrder ? "Cancelling..." : "Cancel order"}
                </Button>
              ) : null}
              <Button type="button" variant="secondary" size="icon" onClick={openPublicMonitorLink} title="Open monitor" aria-label="Open monitor">
                <ExternalLink className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          </header>

          {isCommunityProvider ? <OrderTransferHistory order={result} formatTime={formatTime} /> : null}

          <section className="lookup-live-progress">
            <div className="lookup-progress-heading">
              <div>
                <p className="app-kicker">Live delivery</p>
                <h3>{isInviteMissing ? "Delivery paused" : normalizedStatus === "COMPLETED" ? "Order completed" : isErrorStatus ? "Delivery stopped" : normalizedStatus === "PARTIAL" ? "Delivery incomplete" : isRecoveringDelivery ? "Restoring delivery" : isDeliveryPaused || isDcordDeliveryPaused || isInvitesPaused ? "Delivery paused" : isServerQueued ? "Waiting for another order" : isWaitingForBot ? "Waiting for bot" : isWaitingForDcord ? boostsPanelNeedsReview ? "Delivery needs verification" : `Waiting for ${boostProviderName}` : "Delivery in progress"}</h3>
              </div>
              <div className="lookup-progress-value">
                <strong>{progress === null ? "-" : `${progressPercent}%`}</strong>
                <span>Order progress</span>
              </div>
            </div>
            <div className="lookup-progress-stats">
              <div>
                <small>Delivered</small>
                <strong>{formatTemplateNumber(addedAmount)}</strong>
              </div>
              <div>
                <small>Total ordered</small>
                <strong>{formatTemplateNumber(totalAmount)}</strong>
              </div>
              <div className="is-remaining">
                <small>Remaining</small>
                <strong>{formatTemplateNumber(remainingAmount)}</strong>
              </div>
            </div>
            {categoryAllocations.length > 1 ? (
              <div className="category-progress-grid">
                {categoryAllocations.map((allocation) => {
                  const categoryProgress = allocation.amount > 0 ? Math.min((allocation.added ?? 0) / allocation.amount, 1) : 0;
                  return <div key={allocation.allocationId || allocation.categoryId} className="category-progress-item">
                    <span><strong>{allocation.categoryName ?? allocation.categoryId}</strong><small>{allocation.added ?? 0}/{allocation.amount}</small></span>
                    <i><b style={{ width: `${categoryProgress * 100}%` }} /></i>
                  </div>;
                })}
              </div>
            ) : null}
            <div className="lookup-progress-track" aria-label={progress === null ? "Progress unavailable" : `${progressPercent}% complete`}>
              <span style={{ width: progress === null ? "0%" : `${Math.max(progress * 100, 4)}%` }} />
            </div>
            <div className="lookup-progress-foot">
              <span><Activity className="h-3.5 w-3.5" /> {formatTemplateNumber(remainingAmount)} remaining</span>
              {!isServerQueued && estimatedCompletion ? <span><Timer className="h-3.5 w-3.5" /> {estimatedCompletion}</span> : null}
            </div>
          </section>

          <div className="lookup-metrics" aria-label="Order summary">
            {summary.map((item) => (
              <div key={item.label} className={item.label === "Expiration" && isCommunityProvider && expiration ? "lookup-expiration-metric" : undefined}>
                <span>{item.label}</span>
                <strong title={item.value}>{item.value}</strong>
                {item.label === "Expiration" && isCommunityProvider && expiration ? (
                  <Button type="button" variant="secondary" size="xs" onClick={() => setShowExtendCommunityModal(true)}>
                    <CalendarPlus className="h-3.5 w-3.5" aria-hidden="true" /> Extend period
                  </Button>
                ) : null}
              </div>
            ))}
          </div>

          {isInviteMissing ? <CommunityInvalidInviteNotice key={result.uniqid} variant="admin" onSubmit={handleReplaceInvite} disabled={cancellingCommunityOrder} joinFailureDiagnostics={result.joinFailureDiagnostics} /> : null}

          {inviteRestrictionCopy ? (
            <CommunityInviteRestrictionAlert copy={inviteRestrictionCopy} variant="admin" checking={restartingOrder} onCheck={() => void handleRestartOrder()} />
          ) : isInvitesPaused && !isDcordProvider ? (
            <section className="lookup-invites-warning" role="alert">
              <span className="lookup-invites-warning-icon" aria-hidden="true"><TriangleAlert className="h-4 w-4" /></span>
              <div>
                <p className="app-kicker">Invites paused</p>
                <strong>Discord invites need attention</strong>
                <span>Confirm that the server invite works, then restart the order.</span>
              </div>
              <Button type="button" variant="destructive" size="sm" onClick={() => void handleRestartOrder()} disabled={restartingOrder}>
                <RotateCcw className={`h-4 w-4 ${restartingOrder ? "animate-spin" : ""}`} aria-hidden="true" />
                {restartingOrder ? "Checking..." : "Restart order"}
              </Button>
            </section>
          ) : null}

          {showJoinFailureAlert ? <CommunityJoinFailureAlert variant="admin" diagnostics={result.joinFailureDiagnostics}
            onResume={resumeFromJoinFailureAlert ? () => void handleToggleDeliveryPause() : undefined} resuming={togglingDeliveryPause} /> : null}

          {!isInviteMissing ? <div className="lookup-context-row">
            {isServerQueued ? <CommunityServerQueueNotice variant="admin" /> : <section className={`lookup-order-note ${isWaitingForBot ? "is-action" : ""} ${isErrorStatus ? "is-error" : ""}`}>
              <span className="lookup-note-icon" aria-hidden="true">
                {isWaitingForBot ? <Bot className="h-4 w-4" /> : isErrorStatus ? <TriangleAlert className="h-4 w-4" /> : <Hash className="h-4 w-4" />}
              </span>
              <div className="min-w-0">
                <p className={labelClass}>{isWaitingForBot ? "Action required" : isErrorStatus ? "Delivery error" : "Order details"}</p>
                {isWaitingForBot ? (
                  <p>{waitingForBotDetails}</p>
                ) : resumeFromJoinFailureAlert ? (
                  <p>{typeof addedAmount === "number" && typeof totalAmount === "number" ? `${addedAmount}/${totalAmount} members delivered.` : "Delivery paused."}</p>
                ) : (
                  <p>{inviteRestrictionCopy?.guidance ?? result.error ?? getPlainDetails(result.details)}</p>
                )}
              </div>
              {isWaitingForBot ? (
                <div className="lookup-note-actions">
                  <Button type="button" variant="secondary" size="sm" onClick={() => void copyBotInvite()}>
                    <Copy className="h-4 w-4" aria-hidden="true" /> Copy invite
                  </Button>
                  <Button asChild size="sm">
                    <a href={botInvite ?? undefined} target="_blank" rel="noreferrer">
                      <Bot className="h-4 w-4" aria-hidden="true" /> Add bot <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  </Button>
                </div>
              ) : isWaitingForDcord ? (
                <div className="lookup-note-actions">
                  {hasQueuedDcordTokens ? (
                    <Button type="button" variant="secondary" size="sm" onClick={() => void handleResumeDcordOrder()} disabled={resumingDcordOrder}>
                      <RotateCcw className={`h-4 w-4 ${resumingDcordOrder ? "animate-spin" : ""}`} aria-hidden="true" />
                      {resumingDcordOrder ? "Starting..." : "Resume delivery"}
                    </Button>
                  ) : null}
                  <Button type="button" variant="destructive" size="sm" onClick={() => setShowCancelDcordModal(true)} disabled={cancellingDcordOrder || resumingDcordOrder}>
                    <X className="h-4 w-4" aria-hidden="true" />
                    {cancellingDcordOrder ? "Cancelling..." : "Cancel delivery"}
                  </Button>
                </div>
              ) : isResumableCommunityError ? (
                <div className="lookup-note-actions">
                  <Button type="button" variant="secondary" size="sm" onClick={() => void handleToggleDeliveryPause()} disabled={togglingDeliveryPause}>
                    <RotateCcw className={`h-4 w-4 ${togglingDeliveryPause ? "animate-spin" : ""}`} aria-hidden="true" />
                    {togglingDeliveryPause ? "Resuming..." : "Resume delivery"}
                  </Button>
                </div>
              ) : null}
            </section>}

            {!terminal && isDcordProvider ? (
              <section className="lookup-delay-control">
                <div className="lookup-delay-heading">
                  <p className={labelClass}>Boost delivery</p>
                  <strong>{isDcordDeliveryPaused ? "Paused" : "Running"}</strong>
                </div>
                <div className="lookup-delay-actions">
                  <Button type="button" variant="secondary" size="sm" onClick={() => void handleToggleDcordPause()} disabled={togglingDcordPause || cancellingDcordOrder}>
                    {isDcordDeliveryPaused ? <Play className="h-4 w-4" aria-hidden="true" /> : <Pause className="h-4 w-4" aria-hidden="true" />}
                    {togglingDcordPause ? "Updating..." : isDcordDeliveryPaused ? "Resume" : "Pause"}
                  </Button>
                  <Button type="button" variant="destructive" size="sm" onClick={() => setShowCancelDcordModal(true)} disabled={togglingDcordPause || cancellingDcordOrder}>
                    <X className="h-4 w-4" aria-hidden="true" />
                    {cancellingDcordOrder ? "Cancelling..." : "Cancel delivery"}
                  </Button>
                </div>
              </section>
            ) : null}

            {!terminal && !isInvitesPaused && !isDcordProvider ? (
              <section className={`lookup-delay-control ${isCommunityProvider ? "has-speed-profiles" : ""}`}>
                <div className="lookup-delay-heading">
                  <p className={labelClass}>Join delay</p>
                  <strong>{speedPattern ? `${getCommunitySpeedLabel(speedProfile)} · ${balancedActiveDelay}s` : formatDelay(result.delay)}</strong>
                </div>
                {isCommunityProvider ? (
                  <CommunitySpeedProfileOptions className="lookup-speed-profile-options" value={speedProfile} added={addedAmount} disabled={updatingDelay}
                    onChange={(profile, delay) => void handleUpdateDelay(delay, profile)} />
                ) : null}
                <div className="lookup-delay-actions">
                  <Input
                    type="number"
                    min={1}
                    max={1200}
                    value={delayDraft}
                    onChange={(event) => setDelayDraft(event.target.value)}
                    placeholder="Delay"
                  />
                  <Button type="button" variant="secondary" size="sm" onClick={() => void handleUpdateDelay(undefined, "custom")} disabled={updatingDelay}>
                    {updatingDelay ? "Updating..." : isCommunityProvider ? "Apply custom" : "Update"}
                  </Button>
                  {isCommunityProvider && !resumeFromJoinFailureAlert ? (
                    <Button type="button" variant="secondary" size="sm" onClick={() => void handleToggleDeliveryPause()} disabled={togglingDeliveryPause}>
                      {isDeliveryPaused ? <Play className="h-4 w-4" aria-hidden="true" /> : <Pause className="h-4 w-4" aria-hidden="true" />}
                      {togglingDeliveryPause ? "Updating..." : isDeliveryPaused ? "Resume" : "Pause"}
                    </Button>
                  ) : null}
                  {isCommunityProvider ? (
                    <Button type="button" variant="secondary" size="sm" onClick={() => void handleUpdateDelay(0)} disabled={updatingDelay || Number(result.delay) === 0}>
                      <X className="h-4 w-4" aria-hidden="true" />
                      {Number(result.delay) === 0 ? "Delay cancelled" : "Cancel delay"}
                    </Button>
                  ) : null}
                </div>
                {showNextMemberActivity ? (
                  <span className="lookup-next-member" role="status" aria-live="polite">
                    <Activity className="h-4 w-4" aria-hidden="true" />
                    {nextMemberActivityLabel} <strong>{nextMemberActivityValue}</strong>
                  </span>
                ) : null}
              </section>
            ) : null}
          </div> : null}

          </>} footer={<>
          <OrderDetailDisclosure title="Order & server details" hint="IDs and timestamps" icon={<Server className="h-4 w-4" />}>
            <div className="lookup-technical-grid">
              <div><span>Order ID</span><strong className="is-mono" title={result.uniqid}>{result.uniqid}</strong></div>
              <div><span>Server ID</span><strong className="is-mono" title={serverId || "-"}>{serverId || "-"}</strong></div>
              <div><span>Current members</span><strong>{formatTemplateNumber(serverMemberCount)}</strong></div>
              <div><span>Order created</span><strong>{result.createdAt ? formatTime(result.createdAt) : result.created_at ? formatTime(result.created_at) : "-"}</strong></div>
              <div><span>Server created</span><strong>{formatTime(serverCreatedAt)}</strong></div>
            </div>
          </OrderDetailDisclosure>

          <OrderDetailDisclosure title="Raw order payload" kind="payload" hint="JSON" icon={<FileJson className="h-4 w-4" />}>
            <div className="payload-panel overflow-auto p-4">
              <pre className="m-0 whitespace-pre-wrap break-words text-[12px] leading-5 text-[var(--app-text-secondary)]">{formatJson(result)}</pre>
            </div>
          </OrderDetailDisclosure>
          </>}>
          <div className={isCommunityProvider ? "lookup-order-sections" : undefined}>
          {isCommunityProvider && result.customerReactions?.canConfigure ? <div className="lookup-reaction-section">
            {result.customerReactions.enabled ? <CustomerOrderReactionPanel key={`reaction-panel:${result.uniqid}`} uniqid={result.uniqid} summary={result.customerReactions} access="admin" onEditSettings={() => setReactionSettingsOrder(result.uniqid)} onUpdate={(order) => setResult((current) => mergeOrderStatus(current, order))} />
              : <OrderReactionAccessCard key={`reaction-access:${result.uniqid}`} disabled={result.customerReactions.disabled} dailyLimit={result.customerReactions.dailyLimit} firstDayLimit={result.customerReactions.firstDayLimit} onManage={() => setReactionSettingsOrder(result.uniqid)} />}
            {reactionSettingsOrder ? <OrderReactionSettingsDialog key={`reaction-settings:${reactionSettingsOrder}`} uniqid={reactionSettingsOrder} onClose={() => setReactionSettingsOrder(null)} onSaved={(order) => setResult((current) => mergeOrderStatus(current, order))} /> : null}
          </div> : null}

          {isDcordProvider ? (
            <section className="lookup-token-panel">
              <div className="lookup-section-heading boost-token-log-heading flex-wrap">
                <div>
                  <p className="app-kicker">Token results</p>
                  <h3>Per-token boost log</h3>
                </div>
                <span className="public-secure-mark boost-token-log-toolbar max-w-full flex-wrap gap-2">
                  <DownloadBoostOrderTokensButton orderId={result.uniqid ?? uniqid} tokens={dcordTokenResults.map(item => item.token)} />
                  {!isBoostsPanel && ["COMPLETED", "PARTIAL", "ERROR"].includes(normalizedStatus) && dcordTokenResults.length ? (
                    <Button className="member-log-action-button" type="button" variant="secondary" size="xs" onClick={() => void handleRejoinDcordOrder()} disabled={startingDcordRejoin || dcordRejoinRunning}>
                      <LogIn className={`h-3.5 w-3.5 ${dcordRejoinRunning ? "animate-pulse" : ""}`} aria-hidden="true" />
                      {startingDcordRejoin
                        ? "Starting..."
                        : dcordRejoinRunning
                          ? `Re-joining ${dcordRejoinJob?.completed ?? 0}/${dcordRejoinJob?.total ?? dcordTokenResults.length}`
                          : "Re-join all"}
                    </Button>
                  ) : null}
                  {dcordRejoinJob && !dcordRejoinRunning ? (
                    <StatusField label="Re-join" state={dcordRejoinJob.failed > 0 ? "failed" : "active"} value={`${dcordRejoinJob.succeeded}/${dcordRejoinJob.total}${dcordRejoinJob.failed > 0 ? ` · ${dcordRejoinJob.failed} failed` : ""}`} details={dcordRejoinJob.failed > 0 ? `${dcordRejoinJob.failed} token(s) failed to re-join.` : "All assigned tokens re-joined successfully."} icon={<LogIn aria-hidden="true" />} />
                  ) : null}
                  {dcordTokenResults.length ? (
                    <Button className="member-log-action-button" type="button" variant="secondary" size="xs" onClick={() => void openHumanizeAllModal()} disabled={humanizingAll || allOrderTokensHumanized}>
                      <Sparkles className={`h-3.5 w-3.5 ${humanizingAll ? "animate-pulse" : ""}`} aria-hidden="true" />
                      {humanizingAll
                        ? `Humanizing ${humanizerOrderCompleted}/${humanizerOrderTotal || "..."}`
                        : effectiveHumanizerOrderJob
                          ? `Humanized ${humanizedTokenCount}/${humanizerOrderTotal}`
                          : "Humanize all"}
                    </Button>
                  ) : null}
                  {usesSalta7Humanizer ? <BoostHumanizerRetryButton count={failedHumanizerCount}
                    running={retryingHumanizer} disabled={humanizerRetryBlocked}
                    onRetry={() => void handleRetryFailedHumanizer()} /> : null}
                  {replaceableDcordTokenIndices.length || dcordReplaceQueue.length ? (
                    <Button type="button" variant="secondary" size="xs" onClick={handleReplaceAllDcordTokens} disabled={replacingTokenIndex !== null || retryingTokenIndex !== null || isDcordDeliveryCancelled || cancellingDcordOrder || normalizedStatus === "PROCESS" || dcordReplaceQueue.length > 0}>
                      <RefreshCw className={`h-3.5 w-3.5 ${dcordReplaceQueue.length > 0 || replacingTokenIndex !== null ? "animate-spin" : ""}`} aria-hidden="true" />
                      {dcordReplaceQueue.length > 0 ? `Replacing all (${dcordReplaceQueue.length})` : "Replace all"}
                    </Button>
                  ) : null}
                  <span className="boost-token-log-completed"><ShieldCheck className="inline h-3.5 w-3.5" aria-hidden="true" /> {dcordCompletedTokenCount}/{dcordTokenCount ?? "-"} completed</span>
                </span>
              </div>

              {dcordTokenResults.length ? (
                <div className="public-token-results-list">
                  <div className="public-token-results-head" aria-hidden="true">
                    <span />
                    <span>Token</span>
                    <span className="public-token-result-flow boost-status-flow"><span /><span>Join</span><span>Boost</span><span>Slots</span></span>
                  </div>
                  <PaginatedList key={uniqid} items={dcordTokenResults} label="Token result pages">{(pageItems, pageStart) => (<>
                  {pageItems.map((item, pageIndex) => {
                    const index = pageStart + pageIndex;
                    const humanizerResult = effectiveHumanizerOrderJob?.results[index];
                    const humanizerState = humanizerResult?.state;
                    const rejoinResult = dcordRejoinResults.find((entry) => entry.index === item.index);
                    return (
                    <BoostTokenResultRow key={item.index} replacementKey={item.replacementKey} state={item.state}>
                      <span className="public-token-result-index">{String(index + 1).padStart(2, "0")}</span>
                      <span className="public-token-result-main">
                        <span className="public-token-result-title">
                          <strong>{item.token ? item.token.replace(/^recovered\|\s*/i, "") : `Token ${item.index + 1}`}</strong>
                          {humanizerState ? (
                            <StatusField label="Humanizer" state={humanizerState} value={humanizerState === "success" ? "Humanized" : humanizerState === "partial" ? "Partial" : humanizerState === "running" ? "Humanizing" : humanizerState === "failed" ? "Failed" : "Waiting"} details={humanizerResult?.error || humanizerResult?.changed.join(", ")} icon={<Sparkles className={humanizerState === "running" ? "animate-pulse" : ""} aria-hidden="true" />} />
                          ) : null}
                          {rejoinResult ? (
                            <StatusField label="Re-join" state={rejoinResult.state} value={rejoinResult.state === "success" ? "Re-joined" : rejoinResult.state === "failed" ? "Failed" : rejoinResult.state === "running" ? "Re-joining" : "Waiting"} details={rejoinResult.message} icon={<LogIn className={rejoinResult.state === "running" ? "animate-pulse" : ""} aria-hidden="true" />} />
                          ) : null}
                        </span>
                        <small>{item.boostMessage || item.status}{item.proxy ? ` · Proxy: ${item.proxy}` : ""}{rejoinResult?.message ? ` · Re-join: ${rejoinResult.message}` : ""}</small>
                        {item.submittedTokenPreview ? <span className="mt-1 block">
                          <BoostTokenSubmissionBadge key={item.submissionId} preview={item.submittedTokenPreview}
                            token={item.submittedToken} provider={result?.boostProvider === "salta7" ? "Salta7" : "Dcord"} />
                        </span> : null}
                        {item.timing ? <small className="public-token-result-timing">{item.timing}</small> : null}
                        {usesSalta7Humanizer && humanizerResult?.error ? <small title={humanizerResult.error}>Humanizer: {humanizerResult.error}</small> : null}
                      </span>
                      <span className="public-token-result-flow boost-status-flow">
                        <span className="public-token-result-action">
                          {item.state === "error" && item.replaceable && normalizedStatus !== "CANCELLED" ? (
                            <Button type="button" variant="ghost" size="xs" className="public-token-replace-button" onClick={() => void handleReplaceDcordToken(item.index)} disabled={replacingTokenIndex !== null || retryingTokenIndex !== null || isDcordDeliveryCancelled || cancellingDcordOrder || normalizedStatus === "PROCESS" || dcordReplaceQueue.length > 0}>
                              {replacingTokenIndex === item.index ? "Replacing..." : normalizedStatus === "PROCESS" ? "Wait" : "Replace"}
                            </Button>
                          ) : null}
                          {item.state === "error" && item.retryable && normalizedStatus !== "CANCELLED" ? (
                            <Button type="button" variant="ghost" size="xs" className="public-token-replace-button public-token-retry-button" onClick={() => void handleRetryDcordToken(item.index)} disabled={replacingTokenIndex !== null || retryingTokenIndex !== null || isDcordDeliveryCancelled || cancellingDcordOrder || normalizedStatus === "PROCESS" || dcordReplaceQueue.length > 0}>
                              {retryingTokenIndex === item.index ? "Retrying..." : "Retry"}
                            </Button>
                          ) : null}
                        </span>
                        <StatusField label="Join" state={item.joinStatus} value={item.joinStatus} icon={<LogIn aria-hidden="true" />} />
                        <StatusField label="Boost" state={item.retrying ? "running" : item.replacing ? "replacing" : item.boostStatus} value={item.retrying ? "Retrying" : item.replacing ? "Replacing" : item.boostStatus} icon={item.retrying || item.replacing ? <RefreshCw className="animate-spin" aria-hidden="true" /> : <Rocket aria-hidden="true" />} />
                        <span className="public-token-result-slots">{item.slots}</span>
                      </span>
                    </BoostTokenResultRow>
                    );
                  })}
                  </>)}</PaginatedList>
                </div>
              ) : (
                <p className="public-token-results-empty">Waiting for token results.</p>
              )}
            </section>
          ) : null}

          {isCommunityProvider ? (
            <div className="lookup-reaction-section lookup-member-section">
              <MemberDeliveryPanel key={uniqid} id="member-log"
                completed={communityCompletedCount} total={communityMemberResults.length || result.amount || 0} status={normalizedStatus}
                checkingProgress={communityMemberCheckProgress}
                leavingProgress={leaveProgress}
                operation={checkingCommunityMembers ? "checking" : leavingAllCommunityMembers || manualLeaveRunning || autoLeaveRunning ? "leaving" : communityReplacementRunning || replacingAllCommunityMembers ? "replacing" : retryingFailedCommunityMembers ? "retrying" : undefined}
                attention={communityMemberResults.some(item => ["failed", "blocked", "already_member"].includes(item.state.toLowerCase()))}
                actions={<>
                  {communityMembersStillInServerCount > 0 || leaveAllCommunityUsed ? (
                    <Button className="member-log-action-button" type="button" variant="dangerGhost" size="sm" onClick={() => { if (canLeaveAllCommunityMembers) setShowLeaveAllCommunityModal(true); }} disabled={!canLeaveAllCommunityMembers} title={!canLeaveAllCommunityMembers ? leaveAllUnavailableReason : undefined}>
                      <LogOut className={`h-3.5 w-3.5 ${leavingAllCommunityMembers ? "animate-pulse" : ""}`} aria-hidden="true" />
                      {leavingAllCommunityMembers || manualLeaveRunning ? "Leaving..." : communityMembersStillInServerCount === 0 && communityLeaveFailed ? "Leave all failed" : communityMembersStillInServerCount === 0 && leaveAllCommunityUsed ? "Leave all used" : `Leave all (${communityMembersStillInServerCount})`}
                    </Button>
                  ) : null}
                  {["COMPLETED", "PARTIAL"].includes(normalizedStatus) ? (
                    <>
                      <span className="member-check-control">
                        <Button className="member-log-action-button" type="button" variant="accentGhost" size="sm" onClick={() => void handleCheckCommunityMembers()} disabled={checkingCommunityMembers || leavingAllCommunityMembers || manualLeaveRunning || autoLeaveRunning}>
                          <ShieldCheck className={`h-3.5 w-3.5 ${checkingCommunityMembers ? "animate-pulse" : ""}`} aria-hidden="true" />
                          {checkingCommunityMembers
                            ? `Checking ${communityMemberCheckProgress?.checked ?? 0}/${communityMemberCheckProgress?.total || communityMemberResults.length || "..."}`
                            : "Check members"}
                        </Button>
                        <button type="button" className="member-check-help" aria-label="What does Check members do?" aria-describedby="admin-member-check-description">
                          <CircleHelp className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <span id="admin-member-check-description" className="member-check-tooltip" role="tooltip">
                          Checks whether members are still in your server and online.
                        </span>
                      </span>
                    </>
                  ) : null}
                  {!isInviteMissing && failedCommunityMemberCount > 0 ? (
                    <Button className="member-log-action-button" type="button" variant="accentGhost" size="sm" onClick={() => void handleRetryFailedCommunityMembers()} disabled={!communityReplacementStatusAllowed || communityReplacementRunning || replacingAllCommunityMembers || retryingFailedCommunityMembers}>
                      <RotateCcw className={`h-3.5 w-3.5 ${retryingFailedCommunityMembers ? "animate-spin" : ""}`} aria-hidden="true" />
                      {retryingFailedCommunityMembers ? "Retrying..." : `Retry failed (${failedCommunityMemberCount})`}
                    </Button>
                  ) : null}
                  {!isInviteMissing && replaceableCommunityMemberIndices.length ? (
                    <Button className="member-log-action-button" type="button" variant="accentGhost" size="sm" onClick={() => void handleReplaceAllCommunityMembers()} disabled={!communityReplacementStatusAllowed || communityReplacementRunning || replacingAllCommunityMembers}>
                      <RefreshCw className={`h-3.5 w-3.5 ${replacingAllCommunityMembers || communityReplacementRunning ? "animate-spin" : ""}`} aria-hidden="true" />
                      {replacingAllCommunityMembers || communityReplacementRunning ? "Replacing all..." : `Replace all (${replaceableCommunityMemberIndices.length})`}
                    </Button>
                  ) : null}
                  {autoLeaveJob ? <Badge variant={autoLeaveJob.failed > 0 ? "destructive" : autoLeaveRunning ? "default" : "success"} title={autoLeaveJob.nextRunAt ? `Next attempt: ${formatTime(autoLeaveJob.nextRunAt)}` : undefined}>
                    {autoLeaveJob.failed > 0 ? <TriangleAlert aria-hidden="true" /> : autoLeaveRunning ? <RefreshCw className="animate-spin" aria-hidden="true" /> : <Check aria-hidden="true" />} Auto Leave {autoLeaveJob.processed}/{autoLeaveJob.total}
                    {autoLeaveJob.failed ? ` · ${autoLeaveJob.failed} failed` : ""}
                  </Badge> : null}

                 </>}
              >

              {!isInviteMissing && communityCheckNeedsBot && botInvite ? (
                <div className="monitor-member-check-bot-alert" role="alert">
                  <span><Bot className="h-4 w-4" aria-hidden="true" /><strong>Bot access is required to check or replace members.</strong></span>
                  <div className="monitor-member-check-bot-actions">
                    <Button type="button" size="xs" variant="secondary" onClick={() => void copyBotInvite()}>
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" /> Copy link
                    </Button>
                    <Button asChild size="xs">
                      <a href={botInvite} target="_blank" rel="noreferrer">
                        <Bot className="h-3.5 w-3.5" aria-hidden="true" /> Add bot
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </a>
                    </Button>
                  </div>
                </div>
              ) : null}

              {communityMemberResults.length ? (
                <div className="community-order-result-list humanizer-results member-delivery-list">
                  <MemberDeliveryAccordion key={uniqid}>
                  <PaginatedList key={uniqid} items={displayedCommunityMembers} label="Member result pages">{(pageItems) => (<>
                  {pageItems.map((item) => <MemberDeliveryRow key={item.index} item={item} formatTime={formatTime} />)}
                  </>)}</PaginatedList>
                  </MemberDeliveryAccordion>
                </div>
              ) : (
                <p className="public-token-results-empty">Waiting for member results.</p>
              )}
              {inactiveCommunityMemberCount > 0 ? <p className="public-token-results-empty">{inactiveCommunityMemberCount} member OAuth authorization is inactive.</p> : null}
            </MemberDeliveryPanel>
            </div>
          ) : null}

          </div>
        </OrderDetailsLayout>
      ) : (
        <div className={`${shell} lookup-empty-state`}>
          <span className="lookup-empty-icon" aria-hidden="true"><FileJson className="h-5 w-5" /></span>
          <div>
            <strong>No order selected</strong>
          </div>
        </div>
      )}
      {showHumanizeAllModal ? createPortal(
        <div
          className="confirm-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !humanizingAll) setShowHumanizeAllModal(false);
          }}
        >
          <div className="confirm-modal lookup-humanize-all-modal" role="dialog" aria-modal="true" aria-labelledby="humanize-all-title">
            <span className="confirm-modal-icon is-success" aria-hidden="true"><Sparkles className="h-5 w-5" /></span>
            <p className="app-kicker text-[var(--app-accent)]">Boost Humanizer</p>
            <h2 id="humanize-all-title">Humanize all tokens</h2>
            <p>Updates <strong>{dcordTokenResults.length}</strong> accounts with a saved package.</p>
            <div className="boost-humanizer-package-field">
              <span className="boost-order-label">Humanizer package</span>
              {loadingHumanizerPackages ? (
                <div className="boost-humanizer-package-empty"><Sparkles className="h-4 w-4 animate-pulse" /> Loading packages...</div>
              ) : humanizerPackages.length ? (
                <div className="boost-humanizer-package-grid">
                  {humanizerPackages.map((humanizerPackage) => {
                    const selected = selectedHumanizerPackageId === humanizerPackage.id;
                    return (
                      <button
                        key={humanizerPackage.id}
                        type="button"
                        className={selected ? "is-selected" : ""}
                        aria-pressed={selected}
                        onClick={() => setSelectedHumanizerPackageId(humanizerPackage.id)}
                      >
                        <span><Sparkles className="h-4 w-4" /><strong>{humanizerPackage.name}</strong></span>
                        <small>{humanizerPackage.enabledFields.length} profile field{humanizerPackage.enabledFields.length === 1 ? "" : "s"} · {humanizerPackage.concurrency} workers</small>
                        {selected ? <Check className="h-4 w-4" aria-hidden="true" /> : null}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="boost-humanizer-package-empty">No saved package found. Create one from the Humanizer page first.</div>
              )}
            </div>
            <div className="confirm-modal-actions">
              <Button type="button" variant="secondary" disabled={humanizingAll} onClick={() => setShowHumanizeAllModal(false)}>Cancel</Button>
              <Button type="button" disabled={humanizingAll || loadingHumanizerPackages || !selectedHumanizerPackageId} onClick={() => void handleHumanizeAll()}>
                <Sparkles className={`h-4 w-4 ${humanizingAll ? "animate-pulse" : ""}`} aria-hidden="true" />
                {humanizingAll ? "Starting..." : "Humanize all"}
              </Button>
            </div>
          </div>
        </div>,
        document.body
      ) : null}
      {showLeaveAllCommunityModal ? createPortal(
        <div
          className="confirm-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !leavingAllCommunityMembers) setShowLeaveAllCommunityModal(false);
          }}
        >
          <div className="confirm-modal" role="alertdialog" aria-modal="true" aria-labelledby="leave-all-members-title" aria-describedby="leave-all-members-description">
            <span className="confirm-modal-icon" aria-hidden="true"><LogOut className="h-5 w-5" /></span>
            <p className="app-kicker text-[var(--app-danger)]">Leave server</p>
            <h2 id="leave-all-members-title">Make all members leave?</h2>
            <p id="leave-all-members-description">
              All {communityMembersStillInServerCount} remaining accounts in this order will leave server {serverId || "-"} through their assigned proxies. Missing tokens or proxies fail.
            </p>
            <div className="confirm-modal-actions">
              <Button autoFocus type="button" variant="secondary" disabled={leavingAllCommunityMembers} onClick={() => setShowLeaveAllCommunityModal(false)}>Cancel</Button>
              <Button type="button" variant="destructive" disabled={!canLeaveAllCommunityMembers} title={!canLeaveAllCommunityMembers ? leaveAllUnavailableReason : undefined} onClick={() => void handleLeaveAllCommunityMembers()}>
                <LogOut className={`h-4 w-4 ${leavingAllCommunityMembers ? "animate-pulse" : ""}`} aria-hidden="true" />
                {leavingAllCommunityMembers ? "Leaving..." : "Yes, leave all"}
              </Button>
            </div>
          </div>
        </div>,
        document.body
      ) : null}
      {showExtendCommunityModal ? createPortal(
        <div
          className="confirm-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !extendingCommunityOrder) setShowExtendCommunityModal(false);
          }}
        >
          <div className="confirm-modal lookup-extend-modal" role="dialog" aria-modal="true" aria-labelledby="extend-community-title">
            <span className="confirm-modal-icon is-success" aria-hidden="true"><CalendarPlus className="h-5 w-5" /></span>
            <p className="app-kicker text-[var(--app-accent)]">Support period</p>
            <h2 id="extend-community-title">Extend this order</h2>
            <p>Current expiration: <strong>{formatTime(expiration ?? undefined)}</strong>.</p>
            <div className="lookup-extension-options" aria-label="Extension duration">
              {[1, 2, 3, 4, 5, 6].map((months) => (
                <button
                  key={months}
                  type="button"
                  aria-pressed={communityExtensionMonths === months}
                  className={communityExtensionMonths === months ? "is-selected" : ""}
                  onClick={() => setCommunityExtensionMonths(months)}
                >
                  <strong>{months}</strong><small>{months === 1 ? "month" : "months"}</small>
                </button>
              ))}
            </div>
            <div className="confirm-modal-actions">
              <Button type="button" variant="secondary" disabled={extendingCommunityOrder} onClick={() => setShowExtendCommunityModal(false)}>Cancel</Button>
              <Button type="button" disabled={extendingCommunityOrder} onClick={() => void handleExtendCommunityOrder()}>
                <CalendarPlus className={`h-4 w-4 ${extendingCommunityOrder ? "animate-pulse" : ""}`} aria-hidden="true" />
                {extendingCommunityOrder ? "Extending..." : `Extend ${communityExtensionMonths} month${communityExtensionMonths === 1 ? "" : "s"}`}
              </Button>
            </div>
          </div>
        </div>,
        document.body
      ) : null}
      {showCancelDcordModal ? createPortal(
        <div
          className="confirm-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !cancellingDcordOrder) setShowCancelDcordModal(false);
          }}
        >
          <div className="confirm-modal" role="alertdialog" aria-modal="true" aria-labelledby="cancel-dcord-title" aria-describedby="cancel-dcord-description">
            <span className="confirm-modal-icon" aria-hidden="true"><TriangleAlert className="h-5 w-5" /></span>
            <p className="app-kicker text-[var(--app-danger)]">Cancel delivery</p>
            <h2 id="cancel-dcord-title">Cancel boost delivery?</h2>
            <p id="cancel-dcord-description">
              Stops new submissions and marks this order as Error. Automatic delivery and replacement will not resume.
              Already accepted tasks may still finish at the provider; their accounts will not be returned to stock without confirmation.
            </p>
            <div className="confirm-modal-actions">
              <Button autoFocus type="button" variant="secondary" disabled={cancellingDcordOrder} onClick={() => setShowCancelDcordModal(false)}>Keep delivery</Button>
              <Button type="button" variant="destructive" disabled={cancellingDcordOrder} onClick={() => void handleCancelDcordOrder()}>
                <X className={`h-4 w-4 ${cancellingDcordOrder ? "animate-spin" : ""}`} aria-hidden="true" />
                {cancellingDcordOrder ? "Cancelling..." : "Cancel delivery"}
              </Button>
            </div>
          </div>
        </div>,
        document.body
      ) : null}
      {showCancelCommunityModal ? createPortal(
        <div
          className="confirm-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !cancellingCommunityOrder) setShowCancelCommunityModal(false);
          }}
        >
          <div className="confirm-modal" role="alertdialog" aria-modal="true" aria-labelledby="cancel-community-title" aria-describedby="cancel-community-description">
            <span className="confirm-modal-icon" aria-hidden="true"><TriangleAlert className="h-5 w-5" /></span>
            <p className="app-kicker text-[var(--app-danger)]">Cancel Members delivery</p>
            <h2 id="cancel-community-title">Stop this order?</h2>
            <p id="cancel-community-description">
              Stops delivery and returns reserved members to stock. Delivered and in-flight members may remain in the server.
            </p>
            <div className="confirm-modal-actions">
              <Button autoFocus type="button" variant="secondary" disabled={cancellingCommunityOrder} onClick={() => setShowCancelCommunityModal(false)}>Keep running</Button>
              <Button type="button" variant="destructive" disabled={cancellingCommunityOrder} onClick={() => void handleCancelCommunityOrder()}>
                <X className={`h-4 w-4 ${cancellingCommunityOrder ? "animate-spin" : ""}`} aria-hidden="true" />
                {cancellingCommunityOrder ? "Cancelling..." : "Cancel order"}
              </Button>
            </div>
          </div>
        </div>,
        document.body
      ) : null}
    </section>
  );
}
