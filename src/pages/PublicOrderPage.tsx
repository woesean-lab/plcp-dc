import { CommunitySpeedProfileOptions } from "../components/CommunitySpeedProfileOptions";
import { getRotatingDurationDays } from "../../shared/rotating-duration.mjs";
import { getCommunitySpeedPattern, getCommunityDeliveryEstimateSeconds, getCommunitySpeedLabel, getCommunitySpeedPresetDelay } from "../../shared/community-speed.mjs";
import { PaginatedList } from "../components/ListPagination";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { RemainingMembersTransferCard } from "../components/RemainingMembersTransferCard";
import { previewPublicCommunityOrderTransfer, transferPublicCommunityOrderMembers } from "../lib/integration";
import { getCommunityDeliveryTransfer } from "../../shared/community-delivery-transfer.mjs";
import { Button } from "@/components/ui/button";
import { StatusField } from "../components/ui/status-field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Activity, Bot, CalendarDays, CircleHelp, Copy, ExternalLink, LogIn, LogOut, Pause, Play, RefreshCw, Rocket, RotateCcw, ShieldCheck, Star, Timer, TriangleAlert } from "lucide-react";
import toast from "react-hot-toast";
import { extractBotInvite, extractBotInviteFromError } from "../lib/bot-invite";
import { getServiceTitle, isBoostService } from "../lib/services";
import { checkPublicCommunityOrderMembers, getPublicCommunityOrderMemberCheckProgress, getPublicOrderStatus, leaveAllPublicCommunityOrderMembers, pausePublicCommunityOrder, pausePublicDcordBoostOrder, replaceAllCommunityMembers, replaceDcordBoostToken, restartPublicCommunityOrder, resumePublicCommunityOrder, resumePublicDcordBoostOrder, updatePublicOrderDelay, type CommunityMemberCheckProgress } from "../lib/integration";
import { getOrderSupportExpiration, mergeOrderStatus } from "../lib/order-status";
import { getCommunityResultAllocation } from "../../shared/community-order-allocations.mjs";
import { getCommunityRemainingAmount } from "../../shared/community-delivery-state.mjs";
import { OrderStatusIndicator } from "../components/OrderStatusIndicator";
import { OrderBotField } from "../components/OrderBotField";
import { CustomerOrderReactionPanel } from "../components/CustomerOrderReactionPanel";
import { MemberDeliveryAccordion, MemberDeliveryRow } from "../components/MemberDeliveryRow";
import { MemberDeliveryPanel } from "../components/MemberDeliveryPanel";
import { BoostTokenResultRow } from "../components/BoostTokenResultRow";
import { useMemberLogOrder } from "../lib/use-member-log-order";
import type { CommunityDeliveryTransferPreview, OrderStatusResponse } from "../types";

const AUTO_REFRESH_SECONDS = 10;
const DELAY_UPDATE_COOLDOWN_SECONDS = 60;
const ELDORADO_STORE_URL = "https://www.eldorado.gg/users/PulcipStore/shop/CustomItem?gameId=217&searchQuery=members";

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
  replaceable: boolean;
  successful: boolean;
  replacementKey: string;
  replacing: boolean;
  state: "success" | "pending" | "error";
};

type CommunityMemberResult = {
  index: number;
  username: string;
  avatarUrl: string | null;
  categoryId?: string;
  allocationId?: string;
  state: string;
  details: string;
  completedAt?: string;
  authorizationStatus?: string;
  membershipStatus?: string;
  membershipDetails?: string;
  membershipLeaveSource?: string;
  leaveAllStatus?: string;
  onlinerLive?: boolean;
  onlinerConnectionState?: string;
  onlinerDetails?: string;
  onlinerCheckedAt?: string;
  reactionEligible?: boolean;
  reactionEmoji?: string;
  reactionState?: string;
  reactionDetails?: string;
  reactionCompletedAt?: string;
  reactionRequestId?: string;
};

function getCommunityMemberLogPriority(item: CommunityMemberResult) {
  const state = item.state.toLowerCase();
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

function maskUsername(value: string) {
  const username = value.trim();
  if (username.length <= 1) return "*";
  if (username.length === 2) return `${username[0]}*`;
  return `${username[0]}${"*".repeat(username.length - 2)}${username[username.length - 1]}`;
}

function getCommunityMemberResults(source: OrderStatusResponse | null): CommunityMemberResult[] {
  if (!Array.isArray(source?.communityResults)) return [];
  return source.communityResults.flatMap((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    const row = item as Record<string, unknown>;
    return [{
      index,
      username: typeof row.username === "string" && row.username.trim() ? maskUsername(row.username) : `Member ${index + 1}`,
      avatarUrl: typeof row.avatarUrl === "string" && row.avatarUrl.trim() ? row.avatarUrl.trim() : null,
      categoryId: typeof row.categoryId === "string" ? row.categoryId : undefined,
      allocationId: typeof row.allocationId === "string" ? row.allocationId : undefined,
      state: typeof row.state === "string" && row.state.trim() ? row.state.trim() : "queued",
      details: typeof row.details === "string" && row.details.trim() ? row.details.trim() : "Waiting for delivery.",
      completedAt: typeof row.completedAt === "string" ? row.completedAt : undefined,
      authorizationStatus: typeof row.authorizationStatus === "string" ? row.authorizationStatus : undefined,
      membershipStatus: typeof row.membershipStatus === "string" ? row.membershipStatus : undefined,
      membershipDetails: typeof row.membershipDetails === "string" ? row.membershipDetails : undefined,
      membershipLeaveSource: typeof row.membershipLeaveSource === "string" ? row.membershipLeaveSource : undefined,
      leaveAllStatus: typeof row.leaveAllStatus === "string" ? row.leaveAllStatus : undefined,
      onlinerLive: typeof row.onlinerLive === "boolean" ? row.onlinerLive : undefined,
      onlinerConnectionState: typeof row.onlinerConnectionState === "string" ? row.onlinerConnectionState : undefined,
      onlinerDetails: typeof row.onlinerDetails === "string" ? row.onlinerDetails : undefined,
      onlinerCheckedAt: typeof row.onlinerCheckedAt === "string" ? row.onlinerCheckedAt : undefined,
      reactionEligible: row.reactionEligible === true,
      reactionEmoji: typeof row.reactionEmoji === "string" ? row.reactionEmoji : undefined,
      reactionState: typeof row.reactionState === "string" ? row.reactionState : undefined,
      reactionDetails: typeof row.reactionDetails === "string" ? row.reactionDetails : undefined,
      reactionCompletedAt: typeof row.reactionCompletedAt === "string" ? row.reactionCompletedAt : undefined,
      reactionRequestId: typeof row.reactionRequestId === "string" ? row.reactionRequestId : undefined,
    }];
  }).sort((left, right) => getCommunityMemberLogPriority(left) - getCommunityMemberLogPriority(right) || left.index - right.index);
}

function formatNumber(value?: number) {
  return typeof value === "number" && Number.isFinite(value)
    ? new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(value)
    : "-";
}

function formatCountdown(seconds: number) {
  const safeSeconds = Math.max(0, Math.ceil(seconds));
  const minutes = Math.floor(safeSeconds / 60);
  const remainder = safeSeconds % 60;
  return minutes > 0 ? `${minutes}m ${String(remainder).padStart(2, "0")}s` : `${remainder}s`;
}

function parseNumber(value: string | null | undefined) {
  if (!value) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function parseTimestamp(value?: number | string) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }

  if (typeof value === "string" && value.trim()) {
    const asNumber = Number(value);
    if (Number.isFinite(asNumber)) {
      return asNumber;
    }

    const asDate = new Date(value);
    if (!Number.isNaN(asDate.getTime())) {
      return asDate.getTime();
    }
  }

  return undefined;
}

function formatDateTime(value?: number | string) {
  const timestamp = parseTimestamp(value);
  if (!timestamp) return "-";

  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "-";

  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short"
  }).format(date);
}

function formatDuration(totalSeconds?: number) {
  if (typeof totalSeconds !== "number" || !Number.isFinite(totalSeconds) || totalSeconds < 0) return "-";
  if (totalSeconds < 60) return `about ${Math.ceil(totalSeconds)} sec`;

  const minutes = Math.ceil(totalSeconds / 60);
  if (minutes < 60) return `about ${minutes} min`;

  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  return `about ${hours}h${remainingMinutes ? ` ${remainingMinutes}m` : ""}`;
}

function getDcordTokenResults(source: OrderStatusResponse | null): DcordTokenResult[] {
  const results = source?.dcordResults;
  if (!Array.isArray(results)) return [];

  return results
    .map((item, index) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) return null;
      const row = item as Record<string, unknown>;
      const token = typeof row.token === "string" && row.token.trim() ? row.token.trim() : `Token ${index + 1}`;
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
        [source?.boostProvider === "salta7" ? "Salta7" : "Dcord", formatDcordTiming(row.dcordElapsedMs)],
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
      const replacing = Boolean(replacementKey) && state === "pending";
      return { index, token, status, joinStatus, boostStatus, slots, boostMessage, proxy, timing, replaceable, successful, state, replacementKey, replacing };
    })
    .filter((item): item is DcordTokenResult => Boolean(item));
}

export default function PublicOrderPage() {
  const { uniqid = "" } = useParams();
  const [searchParams] = useSearchParams();
  const [status, setStatus] = useState<OrderStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [autoRefreshing, setAutoRefreshing] = useState(false);
  const [liveStreamConnected, setLiveStreamConnected] = useState(false);
  const [updatingDelay, setUpdatingDelay] = useState(false);
  const [togglingDeliveryPause, setTogglingDeliveryPause] = useState(false);
  const [togglingDcordPause, setTogglingDcordPause] = useState(false);
  const [restartingOrder, setRestartingOrder] = useState(false);
  const [replacingTokenIndex, setReplacingTokenIndex] = useState<number | null>(null);
  const [replacingAllCommunityMembers, setReplacingAllCommunityMembers] = useState(false);
  const [leavingAllMembers, setLeavingAllMembers] = useState(false);
  const [showLeaveAllModal, setShowLeaveAllModal] = useState(false);
  const leaveAllDialogRef = useRef<HTMLDialogElement>(null);
  const leaveAllInFlightRef = useRef(false);
  const leaveAttemptBeforeStart = useRef<string | undefined>();
  const leaveAttemptTotal = useRef(0);
  const [checkingCommunityMembers, setCheckingCommunityMembers] = useState(false);
  const [communityMemberCheckProgress, setCommunityMemberCheckProgress] = useState<CommunityMemberCheckProgress | null>(null);
  const [communityCheckNeedsBot, setCommunityCheckNeedsBot] = useState(false);
  const [delayDraft, setDelayDraft] = useState("");
  const [error, setError] = useState("");
  const [completedTransfer, setCompletedTransfer] = useState<{ sourceId: string; monitorPath: string } | null>(null);
  const [secondsUntilRefresh, setSecondsUntilRefresh] = useState(AUTO_REFRESH_SECONDS);
  const [delayUpdateCooldown, setDelayUpdateCooldown] = useState(0);
  const [restartCooldown, setRestartCooldown] = useState(0);
  const [supportClock, setSupportClock] = useState(() => Date.now());
  const [deliveryClock, setDeliveryClock] = useState(() => Date.now());
  const [showExtensionModal, setShowExtensionModal] = useState(false);
  const refreshInFlightRef = useRef(false);
  const countdownRef = useRef(AUTO_REFRESH_SECONDS);
  const delayUpdateInFlightRef = useRef(false);
  const delayUpdateCooldownUntilRef = useRef(0);
  const restartInFlightRef = useRef(false);
  const restartCooldownUntilRef = useRef(0);

  useEffect(() => {
    const previousTitle = document.title;
    document.title = "Pulcip Monitor";
    return () => {
      document.title = previousTitle;
    };
  }, []);

  useEffect(() => {
    if (!showExtensionModal) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setShowExtensionModal(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [showExtensionModal]);

  useEffect(() => {
    if (!showLeaveAllModal) return;
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    if (!leaveAllDialogRef.current?.open) leaveAllDialogRef.current?.showModal();
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
      if (previousFocus instanceof HTMLElement) previousFocus.focus({ preventScroll: true });
    };
  }, [showLeaveAllModal]);

  function syncDelayUpdateCooldown(data: OrderStatusResponse) {
    const remaining = Number(data.delayUpdateCooldownSeconds);
    if (!Number.isFinite(remaining) || remaining <= 0) return;

    const cooldownUntil = Date.now() + Math.ceil(remaining) * 1000;
    if (cooldownUntil > delayUpdateCooldownUntilRef.current) {
      delayUpdateCooldownUntilRef.current = cooldownUntil;
      setDelayUpdateCooldown(Math.ceil(remaining));
    }
  }

  function syncRestartCooldown(data: OrderStatusResponse) {
    const remaining = Number(data.restartCooldownSeconds);
    if (!Number.isFinite(remaining) || remaining <= 0) return;

    const cooldownUntil = Date.now() + Math.ceil(remaining) * 1000;
    if (cooldownUntil > restartCooldownUntilRef.current) {
      restartCooldownUntilRef.current = cooldownUntil;
      setRestartCooldown(Math.ceil(remaining));
    }
  }

  const seed = useMemo(
    () => ({
      service: searchParams.get("service") ?? undefined,
      serverName: searchParams.get("serverName") ?? undefined,
      amount: parseNumber(searchParams.get("amount")),
      isEldoradoSale: searchParams.get("eldorado") === "1" ? true : searchParams.get("eldorado") === "0" ? false : undefined,
      delay: parseNumber(searchParams.get("delay")),
      createdAt: searchParams.get("createdAt") ?? undefined
    }),
    [searchParams]
  );
  const refreshStatusService = typeof status?.service === "string" ? status.service : undefined;
  const refreshServiceType = seed.service ?? refreshStatusService ?? status?.type;
  const isBoostRefresh = status?.provider === "dcord" || isBoostService(refreshServiceType);
  const refreshSeconds = isBoostRefresh || (status?.provider === "community" && !liveStreamConnected)
    ? 2
    : AUTO_REFRESH_SECONDS;

  useEffect(() => {
    if (!uniqid) {
      setError("Order link is missing.");
      setLoading(false);
      return;
    }

    let active = true;

    async function loadStatus() {
      try {
        setLoading(true);
        setError("");
        const data = await getPublicOrderStatus(uniqid);
        if (!active) return;
        syncDelayUpdateCooldown(data);
        syncRestartCooldown(data);
        setStatus(data);
      } catch (err) {
        if (!active) return;
        setStatus(null);
        setError(err instanceof Error ? err.message : "Order could not be loaded.");
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void loadStatus();

    return () => {
      active = false;
    };
  }, [uniqid]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const remaining = Math.max(0, Math.ceil((delayUpdateCooldownUntilRef.current - Date.now()) / 1000));
      setDelayUpdateCooldown((current) => (current === remaining ? current : remaining));
      const restartRemaining = Math.max(0, Math.ceil((restartCooldownUntilRef.current - Date.now()) / 1000));
      setRestartCooldown((current) => (current === restartRemaining ? current : restartRemaining));
    }, 1000);

    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!uniqid) return;

    let active = true;
    countdownRef.current = refreshSeconds;
    setSecondsUntilRefresh(refreshSeconds);

    const timer = window.setInterval(() => {
      countdownRef.current -= 1;
      if (countdownRef.current <= 0) {
        countdownRef.current = refreshSeconds;
        if (!refreshInFlightRef.current) {
          refreshInFlightRef.current = true;
          setAutoRefreshing(true);
          void getPublicOrderStatus(uniqid)
            .then((data) => {
              if (active) {
                syncDelayUpdateCooldown(data);
                syncRestartCooldown(data);
                setStatus((current) => mergeOrderStatus(current, data));
              }
            })
            .catch(() => {
              // Keep the last known stats visible and retry on the next cycle.
            })
            .finally(() => {
              refreshInFlightRef.current = false;
              if (active) setAutoRefreshing(false);
            });
        }
      }
      setSecondsUntilRefresh(countdownRef.current);
    }, 1000);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [uniqid, refreshSeconds]);

  useEffect(() => {
    if (!uniqid || status?.provider !== "community") return;
    const stream = new EventSource(`/api/public/orders/${encodeURIComponent(uniqid)}/stream`);
    stream.onopen = () => setLiveStreamConnected(true);
    stream.onmessage = (event) => {
      try {
        const nextStatus = JSON.parse(event.data) as OrderStatusResponse;
        setStatus((current) => mergeOrderStatus(current, nextStatus));
      } catch {
        // Keep the last valid status; the stream will deliver the next update.
      }
    };
    stream.onerror = () => setLiveStreamConnected(false);
    return () => {
      stream.close();
      setLiveStreamConnected(false);
    };
  }, [status?.provider, uniqid]);

  const isInitialLoading = loading && !status && !error;
  const statusService = typeof status?.service === "string" ? status.service : undefined;
  const serviceType = seed.service ?? statusService ?? status?.type;
  const isBoostOrder = status?.provider === "dcord" || isBoostService(serviceType);
  const isCommunityOrder = status?.provider === "community";
  const showEldoradoPromotion = status
    ? status.isEldoradoSale !== false
    : seed.isEldoradoSale === true;
  const serverName = status?.serverName ?? seed.serverName ?? "Order monitor";
  const serviceName = isCommunityOrder && typeof status?.categoryName === "string"
    ? status.categoryName
    : serviceType ? getServiceTitle(serviceType) : "Service unavailable";
  const statusLabel = status?.status ?? (error ? "UNAVAILABLE" : "PENDING");
  const totalMembers =
    typeof status?.amount === "number" ? status.amount : typeof status?.quantity === "number" ? status.quantity : seed.amount;
  const membersAdded = typeof status?.added === "number" ? status.added : undefined;
  const membersRemaining = isCommunityOrder ? getCommunityRemainingAmount(status, totalMembers, membersAdded)
    : typeof totalMembers === "number" && typeof membersAdded === "number" ? Math.max(totalMembers - membersAdded, 0) : undefined;
  const currentDelay = typeof status?.delay === "number" ? status.delay : parseNumber(status?.delay) ?? seed.delay;
  const speedProfile = typeof status?.speedProfile === "string" ? status.speedProfile : "custom";
  const speedPattern = getCommunitySpeedPattern(speedProfile, membersAdded);
  const balancedActiveDelay = typeof status?.activeDelay === "number" ? status.activeDelay : speedPattern?.[0];
  const estimatedCompletionSeconds = !isBoostOrder ? getCommunityDeliveryEstimateSeconds(speedProfile, currentDelay, totalMembers, membersAdded) : undefined;
  const createdAt = parseTimestamp(status?.createdAt ?? status?.created_at) ?? parseTimestamp(seed.createdAt);
  const expiredAt = parseTimestamp(getOrderSupportExpiration(status) ?? undefined);
  const supportExpired = expiredAt !== undefined && expiredAt <= supportClock;
  const normalizedStatus = String(status?.status ?? "").trim().toUpperCase();
  const nextMemberTimestamp = parseTimestamp(status?.nextMemberAt ?? undefined);
  const nextMemberSeconds = normalizedStatus === "PROCESS" && nextMemberTimestamp !== undefined
    ? Math.max(0, Math.ceil((nextMemberTimestamp - deliveryClock) / 1_000))
    : null;
  const isCompleted = normalizedStatus === "COMPLETED";
  const isWaiting = normalizedStatus === "WAITING";
  const isWaitingForBot = isWaiting && ["discord_401", "discord_403", "discord_404", "discord_missing"].includes(String(status?.waitingCode ?? ""));
  const isRecoveringDelivery = normalizedStatus === "RECOVERING";
  const isDeliveryPaused = isCommunityOrder && normalizedStatus === "PAUSED";
  const isDcordDeliveryPaused = isBoostOrder && normalizedStatus === "PAUSED";
  const isGuildAccessRestricted = isCommunityOrder && status?.waitingCode === "discord_guild_invites_limited";
  const isInvitesPaused = normalizedStatus.includes("INVITE") && normalizedStatus.includes("PAUSED");
  const isErrorStatus = ["ERROR", "INVALID", "TERMINATED"].includes(normalizedStatus);
  const isResumableCommunityError = isCommunityOrder && normalizedStatus === "ERROR" && (membersRemaining ?? 0) > 0;
  const isTerminalStatus = ["COMPLETED", "PARTIAL", "CANCELED", "CANCELLED", "TERMINATED", "INVALID", "ERROR"].some(
    (value) => normalizedStatus.includes(value)
  );
  const botInvite = useMemo(() => extractBotInvite(status), [status]);
  const progress =
    typeof totalMembers === "number" && typeof membersAdded === "number" && totalMembers > 0
      ? Math.min(Math.max(membersAdded / totalMembers, 0), 1)
      : null;
  const progressPercent = progress === null ? 0 : Math.round(progress * 100);
  const categoryAllocations = Array.isArray(status?.categoryAllocations) ? status.categoryAllocations : [];
  const dcordTokenResults = getDcordTokenResults(status);
  const dcordTokenCount = typeof status?.tokenCount === "number" ? status.tokenCount : "-";
  const dcordCompletedTokenCount = dcordTokenResults.filter((item) => item.state !== "pending").length;
  const communityMemberResults = useMemo(() => getCommunityMemberResults(status), [status]);
  const displayedCommunityMembers = useMemberLogOrder(communityMemberResults, uniqid ?? "");
  const communityMemberJoining = communityMemberResults.some((item) => item.state.toLowerCase() === "joining");
  const showNextMemberActivity = isCommunityOrder && normalizedStatus === "PROCESS" && typeof membersRemaining === "number" && membersRemaining > 0;
  const nextMemberActivityValue = nextMemberSeconds !== null && nextMemberSeconds > 0
    ? formatCountdown(nextMemberSeconds)
    : communityMemberJoining ? "Joining now" : "Preparing...";
  const nextMemberActivityLabel = nextMemberSeconds !== null && nextMemberSeconds > 0
    ? "Next member joins in"
    : communityMemberJoining ? "Member delivery" : "Next member";
  const communityCompletedCount = communityMemberResults.filter((item) => !["queued", "joining", "replacing"].includes(item.state.toLowerCase())).length;
  const eligibleLeaveMembers = communityMemberResults.filter((item) => item.state.toLowerCase() === "joined" && item.membershipStatus !== "removed" && item.leaveAllStatus !== "failed").length;
  const communityLeaveFailed = communityMemberResults.some((item) => item.state.toLowerCase() === "joined" && item.membershipStatus !== "removed" && item.leaveAllStatus === "failed");
  const leaveRunning = ["starting", "running"].includes(status?.memberLeaveProgress?.status ?? "");
  const canLeaveAllMembers = Boolean(uniqid && status?.canPublicLeaveAll && !status.publicLeaveAllUsed
    && eligibleLeaveMembers > 0 && !leavingAllMembers && !leaveRunning && !checkingCommunityMembers && !replacingAllCommunityMembers);
  const leaveProgress = leavingAllMembers && status?.memberLeaveProgress?.startedAt === leaveAttemptBeforeStart.current
    ? { processed: 0, total: leaveAttemptTotal.current } : status?.memberLeaveProgress;
  const isOnlinerReplacementEligible = (item: CommunityMemberResult) => {
    if (item.state.toLowerCase() === "cancelled") return false;
    if (item.onlinerLive !== false) return false;
    const allocation = getCommunityResultAllocation({ categoryAllocations, categoryId: status?.categoryId }, item);
    if ((allocation?.checkReplacementEnabled ?? status?.categoryCheckReplacementEnabled) === false) return false;
    const expirationValue = allocation?.expiredAt ?? status?.expiredAt ?? status?.expired_at;
    const expirationTime = expirationValue ? new Date(expirationValue).getTime() : Number.NaN;
    if (Number.isFinite(expirationTime) && expirationTime <= Date.now()) return false;
    const checkedAt = item.onlinerCheckedAt ? new Date(item.onlinerCheckedAt).getTime() : Number.NaN;
    return Number.isFinite(checkedAt) && checkedAt >= Date.now() - 5 * 60_000;
  };
  const replaceableCommunityMemberIndices = communityMemberResults
    .filter((item) => item.membershipStatus !== "removed" && (["failed", "blocked", "already_member"].includes(item.state.toLowerCase()) || isOnlinerReplacementEligible(item)))
    .map((item) => item.index);
  const inactiveCommunityMemberCount = communityMemberResults.filter((item) => item.authorizationStatus === "inactive").length;
  const communityReplacementRunning = communityMemberResults.some((item) => item.state.toLowerCase() === "replacing");
  const communityReplacementStatusAllowed = ["PARTIAL", "COMPLETED", "ERROR"].includes(normalizedStatus);
  const canManageDcordTokens = status?.canManageDcordTokens === true;
  const canManageCommunityMembers = status?.canManageCommunityMembers === true && !supportExpired;
  const boostDuration = status?.boostStockPool === "rotating" ? `${getRotatingDurationDays(status)} Days` : status?.duration === 1 || status?.duration === 3
    ? `${status.duration} ${status.duration === 1 ? "Month" : "Months"}`
    : "-";
  useEffect(() => {
    if (expiredAt === undefined || expiredAt <= supportClock) return;
    const timer = window.setTimeout(() => setSupportClock(Date.now()), Math.min(expiredAt - supportClock + 50, 30_000));
    return () => window.clearTimeout(timer);
  }, [expiredAt, supportClock]);

  useEffect(() => {
    if (normalizedStatus !== "PROCESS" || nextMemberTimestamp === undefined || nextMemberTimestamp <= Date.now()) return;
    setDeliveryClock(Date.now());
    const timer = window.setInterval(() => setDeliveryClock(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [nextMemberTimestamp, normalizedStatus]);
  useEffect(() => {
    if (typeof currentDelay === "number" && Number.isFinite(currentDelay)) {
      setDelayDraft(String(currentDelay));
    }
  }, [currentDelay]);

  async function handleUpdateDelay(profileOverride: "safe" | "balanced" | "balanced2" | "fast" | "custom" = "custom") {
    if (isTerminalStatus || isInvitesPaused || delayUpdateInFlightRef.current || delayUpdateCooldownUntilRef.current > Date.now()) return;

    const profileDelay = getCommunitySpeedPresetDelay(profileOverride);
    const nextDelay = profileDelay ?? Number.parseInt(delayDraft, 10);

    if (!Number.isFinite(nextDelay) || nextDelay < 0) {
      toast.error("Delay must be a positive number.");
      return;
    }

    if (!uniqid) {
      toast.error("Order ID is missing.");
      return;
    }

    try {
      delayUpdateInFlightRef.current = true;
      setUpdatingDelay(true);
      const nextSpeedProfile = isCommunityOrder ? profileOverride : undefined;
      await updatePublicOrderDelay(uniqid, nextDelay, nextSpeedProfile);
      setStatus((current) => current ? { ...current, delay: nextDelay, ...(nextSpeedProfile ? { speedProfile: nextSpeedProfile } : {}) } : current);
      try {
        const verifiedStatus = await getPublicOrderStatus(uniqid);
        syncDelayUpdateCooldown(verifiedStatus);
        setStatus((current) => mergeOrderStatus(current, verifiedStatus));
      } catch {
        // Keep the last server-confirmed value until the next automatic refresh.
      }
      delayUpdateCooldownUntilRef.current = Date.now() + DELAY_UPDATE_COOLDOWN_SECONDS * 1000;
      setDelayUpdateCooldown(DELAY_UPDATE_COOLDOWN_SECONDS);
      toast.success(`${nextSpeedProfile ? `${getCommunitySpeedLabel(nextSpeedProfile)} profile` : "Delay"} updated.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Delay could not be updated.");
    } finally {
      delayUpdateInFlightRef.current = false;
      setUpdatingDelay(false);
    }
  }

  async function handleToggleDeliveryPause() {
    if (!uniqid || !isCommunityOrder || togglingDeliveryPause || (isTerminalStatus && !isResumableCommunityError)) return;

    try {
      setTogglingDeliveryPause(true);
      const data = isDeliveryPaused || isResumableCommunityError
        ? await resumePublicCommunityOrder(uniqid)
        : await pausePublicCommunityOrder(uniqid);
      setStatus((current) => mergeOrderStatus(current, data));
      toast.success(isDeliveryPaused || isResumableCommunityError ? "Delivery resumed." : "Delivery paused.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Delivery state could not be changed.");
    } finally {
      setTogglingDeliveryPause(false);
    }
  }

  async function handleToggleDcordPause() {
    if (!uniqid || !isBoostOrder || !canManageDcordTokens || isTerminalStatus || togglingDcordPause) return;

    try {
      setTogglingDcordPause(true);
      const data = isDcordDeliveryPaused
        ? await resumePublicDcordBoostOrder(uniqid)
        : await pausePublicDcordBoostOrder(uniqid);
      setStatus((current) => mergeOrderStatus(current, data));
      toast.success(isDcordDeliveryPaused ? "Boost delivery resumed." : "Boost delivery paused.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Boost delivery state could not be changed.");
    } finally {
      setTogglingDcordPause(false);
    }
  }

  async function handleRestartOrder() {
    if (!isInvitesPaused || !uniqid || restartInFlightRef.current || restartCooldownUntilRef.current > Date.now()) return;

    try {
      restartInFlightRef.current = true;
      setRestartingOrder(true);
      if (!isCommunityOrder) return;
      const restarted = await restartPublicCommunityOrder(uniqid);
      setStatus((current) => mergeOrderStatus(current, restarted));
      restartCooldownUntilRef.current = Date.now() + DELAY_UPDATE_COOLDOWN_SECONDS * 1000;
      setRestartCooldown(DELAY_UPDATE_COOLDOWN_SECONDS);
      toast.success("Restart request sent successfully.");

      try {
        const verifiedStatus = await getPublicOrderStatus(uniqid);
        syncDelayUpdateCooldown(verifiedStatus);
        syncRestartCooldown(verifiedStatus);
        setStatus((current) => mergeOrderStatus(current, verifiedStatus));
      } catch {
        // Automatic refresh will verify the updated status shortly.
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Order could not be restarted.");
    } finally {
      restartInFlightRef.current = false;
      setRestartingOrder(false);
    }
  }

  async function copyBotInviteLink() {
    if (!botInvite) return;

    try {
      await navigator.clipboard.writeText(botInvite);
      toast.success("Bot link copied.");
    } catch {
      toast.error("Bot invite link could not be copied.");
    }
  }

  async function copyOrderIdForExtension() {
    try {
      await navigator.clipboard.writeText(uniqid);
      toast.success("Order ID copied.");
    } catch {
      toast.error("Order ID could not be copied.");
    }
  }

  async function handleReplaceDcordToken(resultIndex: number) {
    if (!uniqid || replacingTokenIndex !== null || normalizedStatus === "PROCESS") return;

    try {
      setReplacingTokenIndex(resultIndex);
      const payload = await replaceDcordBoostToken(uniqid, resultIndex);
      setStatus((current) => mergeOrderStatus(current, payload.order));
      toast.success("Replacement token tried.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Token could not be replaced.");
    } finally {
      setReplacingTokenIndex(null);
    }
  }

  async function handleLeaveAllMembers() {
    if (!canLeaveAllMembers || leaveAllInFlightRef.current) return;
    leaveAllInFlightRef.current = true;
    setShowLeaveAllModal(false);
    leaveAttemptBeforeStart.current = status?.memberLeaveProgress?.startedAt;
    leaveAttemptTotal.current = eligibleLeaveMembers;
    setLeavingAllMembers(true);
    try {
      const result = await leaveAllPublicCommunityOrderMembers(uniqid);
      setStatus((current) => mergeOrderStatus(current, result.order));
      if (result.summary.failed) toast.error("Leave all finished with some failures. Contact support for help.");
      else toast.success("All delivered members have left the server.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Members could not leave the server.");
      // A lost response can still mean the leave operation started on the server.
      try {
        const latest = await getPublicOrderStatus(uniqid);
        setStatus((current) => mergeOrderStatus(current, latest));
      } catch { /* The live stream or next refresh will reconcile the state. */ }
    } finally {
      leaveAllInFlightRef.current = false;
      setLeavingAllMembers(false);
    }
  }

  async function handleCheckCommunityMembers() {
    if (!uniqid || checkingCommunityMembers) return;
    try {
      setCheckingCommunityMembers(true);
      setCommunityMemberCheckProgress({ active: true, total: communityMemberResults.length, checked: 0, stage: "starting" });
      let progressRequestRunning = false;
      const progressTimer = window.setInterval(() => {
        if (progressRequestRunning) return;
        progressRequestRunning = true;
        void getPublicCommunityOrderMemberCheckProgress(uniqid)
          .then(setCommunityMemberCheckProgress)
          .catch(() => {})
          .finally(() => { progressRequestRunning = false; });
      }, 500);
      try {
      const data = await checkPublicCommunityOrderMembers(uniqid);
      setStatus(data.order);
      setCommunityCheckNeedsBot(false);
      toast.success(`${data.summary.onliner.live} Online, ${data.summary.onliner.offline} Offline${data.summary.onliner.skipped ? ` · ${data.summary.onliner.skipped} skipped by category` : ""}.`);
      } finally {
        window.clearInterval(progressTimer);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Members could not be checked.";
      if (/add the bot to .*discord server/i.test(message)) {
        const errorBotInvite = extractBotInviteFromError(err);
        if (errorBotInvite) setStatus((current) => current ? { ...current, botInvite: errorBotInvite } : current);
        setCommunityCheckNeedsBot(true);
      }
      toast.error(message);
    } finally {
      setCheckingCommunityMembers(false);
      setCommunityMemberCheckProgress(null);
    }
  }

  async function handleReplaceAllCommunityMembers() {
    if (!uniqid || !communityReplacementStatusAllowed || communityReplacementRunning || !replaceableCommunityMemberIndices.length) return;
    try {
      setReplacingAllCommunityMembers(true);
      const data = await replaceAllCommunityMembers(uniqid);
      setStatus((current) => mergeOrderStatus(current, data));
      setCommunityCheckNeedsBot(false);
      toast.success("Available replacement members started with the order delay.");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Bulk replacement could not be started.";
      if (/add the bot to .*discord server/i.test(message)) {
        const errorBotInvite = extractBotInviteFromError(err);
        if (errorBotInvite) setStatus((current) => current ? { ...current, botInvite: errorBotInvite } : current);
        setCommunityCheckNeedsBot(true);
      }
      toast.error(message);
    } finally {
      setReplacingAllCommunityMembers(false);
    }
  }

  const delayUpdatePanel = !isBoostOrder && !isTerminalStatus ? (
    <div className="monitor-control-panel">
      <div className="monitor-panel-heading">
        <span className="monitor-panel-icon"><Timer className="h-4 w-4" aria-hidden="true" /></span>
        <div>
          <p className="app-kicker">Delivery control</p>
          <h2>Join delay</h2>
        </div>
        {currentDelay !== 0 ? (
          <strong className="monitor-current-delay">{speedPattern ? `${getCommunitySpeedLabel(speedProfile)} · ${balancedActiveDelay}s` : typeof currentDelay === "number" ? `${currentDelay}s` : "-"}</strong>
        ) : null}
      </div>

      {isCommunityOrder ? (
        <CommunitySpeedProfileOptions value={speedProfile} added={membersAdded} disabled={isInvitesPaused || updatingDelay || delayUpdateCooldown > 0}
          onChange={profile => void handleUpdateDelay(profile)} />
      ) : null}

      <div className="monitor-delay-controls">
        <Input
          type="number"
          min={1}
          max={1200}
          value={delayDraft}
          onChange={(event) => setDelayDraft(event.target.value)}
          placeholder="Seconds"
          aria-label="Delay in seconds"
        />
        <Button
          type="button"
          variant="secondary"
          onClick={() => void handleUpdateDelay("custom")}
          disabled={isInvitesPaused || updatingDelay || delayUpdateCooldown > 0}
        >
          <Timer className="h-4 w-4" aria-hidden="true" />
          {isInvitesPaused ? "Invites paused" : updatingDelay ? "Updating..." : delayUpdateCooldown > 0 ? `Wait ${delayUpdateCooldown}s` : isCommunityOrder ? "Apply custom" : "Update delay"}
        </Button>
        {isCommunityOrder ? (
          <Button
            type="button"
            variant="secondary"
            onClick={() => void handleToggleDeliveryPause()}
            disabled={isInvitesPaused || togglingDeliveryPause}
          >
            {isDeliveryPaused ? <Play className="h-4 w-4" aria-hidden="true" /> : <Pause className="h-4 w-4" aria-hidden="true" />}
            {togglingDeliveryPause ? "Updating..." : isDeliveryPaused ? "Resume" : "Pause"}
          </Button>
        ) : null}
      </div>

      {showNextMemberActivity ? (
        <div className="next-member-countdown" role="status" aria-live="polite">
          <span><Activity className="h-4 w-4" aria-hidden="true" /> {nextMemberActivityLabel}</span>
          <strong>{nextMemberActivityValue}</strong>
        </div>
      ) : null}

      <div className="monitor-safety-note" role="note">
        <TriangleAlert className="h-4 w-4" aria-hidden="true" />
        <p>
          Time between member joins.
        </p>
      </div>
    </div>
  ) : null;

  async function handleDeliveryTransfer(invite: string, preview: CommunityDeliveryTransferPreview) {
    if (!status) throw new Error("Order could not be found.");
    const sourceId = status.uniqid;
    // Open during the confirmation click, before awaiting the API response.
    let monitorTab: Window | null = null;
    try {
      monitorTab = window.open("about:blank", "_blank");
      if (monitorTab) { monitorTab.opener = null; monitorTab.document.title = "Preparing monitor…"; }
    } catch { /* The source monitor will retain a direct link. */ }
    const closePendingTab = () => { try { monitorTab?.close(); } catch { /* Already closed. */ } };
    let result;
    try { result = await transferPublicCommunityOrderMembers(sourceId, invite, preview); }
    catch (error) { closePendingTab(); throw error; }
    setCompletedTransfer({ sourceId, monitorPath: result.monitorPath });
    try { if (monitorTab && !monitorTab.closed) monitorTab.location.replace(result.monitorPath); }
    catch { closePendingTab(); }
    // Keep the source order current without navigating away or retrying a successful transfer.
    void getPublicOrderStatus(sourceId).then(source => {
      setStatus(current => current?.uniqid === sourceId ? mergeOrderStatus(current, source) : current);
    }).catch(() => {});
  }

  const transferMonitorPath = status?.remainingTransfer
    ? `/monitor/${encodeURIComponent(status.remainingTransfer.orderId)}`
    : completedTransfer?.sourceId === uniqid ? completedTransfer.monitorPath : null;
  const transferEligibility = getCommunityDeliveryTransfer(status, Date.now(), status?.deliveryTransferStatuses ?? []);
  const transferPanel = isCommunityOrder && status && transferEligibility.statusAllowed && (transferEligibility.count > 0 || status.remainingTransfer) ? (
    <RemainingMembersTransferCard key={status.uniqid} order={status} onPreview={invite => previewPublicCommunityOrderTransfer(status.uniqid, invite)} onTransfer={handleDeliveryTransfer} />
  ) : null;

  const boostDeliveryControl = isBoostOrder && canManageDcordTokens && !isTerminalStatus ? (
    <div className="monitor-control-panel">
      <div className="monitor-panel-heading">
        <span className="monitor-panel-icon">{isDcordDeliveryPaused ? <Pause className="h-4 w-4" aria-hidden="true" /> : <Rocket className="h-4 w-4" aria-hidden="true" />}</span>
        <div>
          <p className="app-kicker">Delivery control</p>
          <h2>{isDcordDeliveryPaused ? "Boost delivery paused" : "Boost delivery running"}</h2>
        </div>
      </div>
      <div className="monitor-delay-controls">
        <Button type="button" variant="secondary" onClick={() => void handleToggleDcordPause()} disabled={togglingDcordPause}>
          {isDcordDeliveryPaused ? <Play className="h-4 w-4" aria-hidden="true" /> : <Pause className="h-4 w-4" aria-hidden="true" />}
          {togglingDcordPause ? "Updating..." : isDcordDeliveryPaused ? "Resume" : "Pause"}
        </Button>
      </div>
      <div className="monitor-safety-note" role="note">
        <TriangleAlert className="h-4 w-4" aria-hidden="true" />
        <p>Pauses new joins. Submitted joins continue.</p>
      </div>
    </div>
  ) : null;

  if (isInitialLoading) {
    return (
      <section className="session-loading-screen app-shell" role="status" aria-live="polite" aria-label="Loading order monitor">
        <span className="brand-mark" aria-hidden="true"><span className="brand-letter">P</span></span>
        <span>
          <span className="brand-eyebrow">Pulcip</span>
          <strong>Loading secure session…</strong>
        </span>
      </section>
    );
  }

  return (
    <section className="monitor-page app-shell min-h-screen text-[var(--app-text)]">
      <div className="app-ambient app-ambient-one" aria-hidden="true" />
      <div className="app-ambient app-ambient-two" aria-hidden="true" />

      <main className={`monitor-frame${isCommunityOrder ? " is-community" : ""}`}>
        <header className="monitor-topbar">
          <div className="monitor-brand">
            <span className="brand-mark" aria-hidden="true"><span className="brand-letter">P</span></span>
            <span><span className="brand-eyebrow">Pulcip</span><strong>Monitor</strong></span>
          </div>

          <div className="monitor-topbar-actions">
            <span className="lookup-live-refresh monitor-live-refresh" data-active={!isTerminalStatus} aria-live="polite">
              <span aria-hidden="true" />
              {isTerminalStatus
                ? "Refresh complete"
                : isCommunityOrder && liveStreamConnected
                  ? "Live refresh · connected"
                  : autoRefreshing ? "Updating order" : `Live refresh · ${secondsUntilRefresh}s`}
            </span>
            {showEldoradoPromotion ? <Button asChild variant="secondary" size="sm" className="monitor-store-action">
              <a href={ELDORADO_STORE_URL} target="_blank" rel="noreferrer">
                <Star className="monitor-store-star h-3.5 w-3.5" fill="currentColor" aria-hidden="true" />
                <span>
                  <strong>Eldorado Top Seller</strong>
                  <small>30,000+ sales · 99.7% positive</small>
                </span>
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </Button> : null}
          </div>
        </header>

        <article className="monitor-surface">
          <div className="monitor-identity">
            <span className="monitor-order-mark" aria-hidden="true"><Activity className="h-4 w-4" /></span>
            <div className="monitor-server-copy">
              <h1>{isInitialLoading ? <Skeleton className="h-9 w-64 max-w-[70vw]" /> : serverName}</h1>
              <div className="monitor-order-labels">
                <OrderStatusIndicator status={statusLabel} loading={isInitialLoading} />
                <span className="lookup-service-name">
                  <small>Service</small>
                  {isInitialLoading ? <Skeleton className="h-3 w-14" /> : <strong>{serviceName}{isBoostOrder ? ` · ${status?.boostProvider === "salta7" ? "Salta7" : "Dcord"}` : ""}</strong>}
                </span>
                {!isInitialLoading && isCommunityOrder && status ? <OrderBotField order={status} /> : null}
              </div>
            </div>
            <div className="monitor-order-context">
              {isBoostOrder ? (
                <div>
                  <Timer className="h-4 w-4" aria-hidden="true" />
                  <span><small>Duration</small><strong>{boostDuration}</strong></span>
                </div>
              ) : null}
              <div>
                <CalendarDays className="h-4 w-4" aria-hidden="true" />
                <span><small>Created</small><strong>{isInitialLoading ? "Loading..." : formatDateTime(createdAt)}</strong></span>
              </div>
              {isCommunityOrder && expiredAt ? (
                <div className={`monitor-support-context ${supportExpired ? "is-expired" : ""}`}>
                  <Timer className="h-4 w-4" aria-hidden="true" />
                  <span>
                    <small>{supportExpired ? "Expired" : "Expires"}</small>
                    <strong>{formatDateTime(expiredAt)}</strong>
                    {!supportExpired ? (
                      <Button type="button" className="monitor-extend-button" size="xs" onClick={() => setShowExtensionModal(true)}>
                        <Timer className="h-3.5 w-3.5" aria-hidden="true" /> Extend period
                      </Button>
                    ) : null}
                  </span>
                </div>
              ) : null}
            </div>
          </div>

          {loading && !status ? (
            <div className="monitor-loading-grid">
              {Array.from({ length: 3 }).map((_, index) => <Skeleton key={index} className="h-28 w-full" />)}
            </div>
          ) : error ? (
            <div className="monitor-error">
              <TriangleAlert className="h-5 w-5" aria-hidden="true" />
              <div><strong>Unable to load this order</strong><p>{error}</p></div>
            </div>
          ) : (
            <div className={`monitor-content ${isBoostOrder ? "is-boost-monitor" : ""}`}>
              {isWaitingForBot && botInvite ? (
                <div className="monitor-bot-alert">
                  <span><Bot className="h-4 w-4" aria-hidden="true" /><strong>To continue delivery, please add the bot to your Discord server.</strong></span>
                  <Button type="button" size="xs" variant="secondary" onClick={() => void copyBotInviteLink()}>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" /> Copy bot link
                  </Button>
                  <Button asChild size="xs">
                    <a href={botInvite} target="_blank" rel="noreferrer">
                      <Bot className="h-3.5 w-3.5" aria-hidden="true" /> Add bot
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </a>
                  </Button>
                </div>
              ) : null}

              {isGuildAccessRestricted ? (
                <div className="monitor-restart-warning" role="alert">
                  <span className="monitor-warning-icon" aria-hidden="true"><TriangleAlert className="h-5 w-5" /></span>
                  <div>
                    <p className="app-kicker">Server access limited</p>
                    <h2>Discord has temporarily limited new members for this server</h2>
                    <p>Delivery paused by Discord. Member accounts remain active.</p>
                  </div>
                  <Button type="button" variant="destructive" onClick={() => void handleRestartOrder()} disabled={restartingOrder || restartCooldown > 0}>
                    <RotateCcw className={`h-4 w-4 ${restartingOrder ? "animate-spin" : ""}`} aria-hidden="true" />
                    {restartingOrder ? "Checking..." : restartCooldown > 0 ? `Wait ${restartCooldown}s` : "Check server restriction"}
                  </Button>
                </div>
              ) : null}

              {isErrorStatus ? (
                <div className="monitor-error" role="alert">
                  <TriangleAlert className="h-5 w-5" aria-hidden="true" />
                  <div><strong>Delivery stopped</strong><p>{typeof status?.details === "string" ? status.details : "The order could not continue."}</p></div>
                  {isResumableCommunityError ? (
                    <Button className="monitor-error-action" type="button" variant="secondary" size="sm" onClick={() => void handleToggleDeliveryPause()} disabled={togglingDeliveryPause}>
                      <RotateCcw className={`h-4 w-4 ${togglingDeliveryPause ? "animate-spin" : ""}`} aria-hidden="true" />
                      {togglingDeliveryPause ? "Resuming..." : "Resume delivery"}
                    </Button>
                  ) : null}
                </div>
              ) : null}

              <section className="monitor-live-progress">
                <div className="monitor-live-progress-heading">
                  <div>
                    <p className="app-kicker">Live delivery</p>
                    <h2>{status?.remainingTransfer ? "Waiting members transferred" : isCompleted ? "Order completed" : isErrorStatus ? "Delivery stopped" : normalizedStatus === "PARTIAL" ? "Delivery incomplete" : isRecoveringDelivery ? "Restoring delivery" : isDeliveryPaused || isDcordDeliveryPaused || isInvitesPaused ? "Delivery paused" : isWaiting ? "Waiting to start" : "Delivery in progress"}</h2>
                    <p className="monitor-progress-summary">
                      {status?.remainingTransfer ? `${status.remainingTransfer.amount} members moved to another order. Support end dates are unchanged.` : isCompleted ? "Order completed." : isErrorStatus ? "Delivery failed." : "Delivery status updates automatically."}
                    </p>
                    {transferMonitorPath ? <Button asChild variant="link" size="sm"><Link to={transferMonitorPath} target="_blank" rel="noopener noreferrer">Open new monitor<ExternalLink className="h-3.5 w-3.5" aria-hidden="true" /></Link></Button> : null}
                  </div>
                  <div className="monitor-live-progress-value">
                    <strong>{progress === null ? "-" : `${progressPercent}%`}</strong>
                    <span>Order progress</span>
                  </div>
                </div>
                <div className="monitor-live-progress-stats">
                  <div><small>Delivered</small><strong>{formatNumber(membersAdded)}</strong></div>
                  <div><small>Total ordered</small><strong>{formatNumber(totalMembers)}</strong></div>
                  <div className="is-remaining">
                    <small>Remaining</small>
                    <strong>{formatNumber(membersRemaining)}</strong>
                    {!isBoostOrder && !isDeliveryPaused && !isInvitesPaused && currentDelay !== 0 && estimatedCompletionSeconds !== undefined ? <span className="monitor-estimate">ETA {formatDuration(estimatedCompletionSeconds)}</span> : null}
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
                <div className="monitor-live-progress-track" aria-label={progress === null ? "Progress unavailable" : `${progressPercent}% complete`}>
                  <span style={{ width: progress === null ? "0%" : `${Math.max(progress * 100, 4)}%` }}><i aria-hidden="true" /></span>
                </div>
                <div className="monitor-live-progress-foot">
                  <span><Activity className="h-3.5 w-3.5" /> {isCompleted ? "Everything has been delivered" : `${formatNumber(membersRemaining)} remaining`}</span>
                  {isBoostOrder || currentDelay !== 0 ? (
                    <span><Timer className="h-3.5 w-3.5" /> {isBoostOrder ? boostDuration : speedPattern ? `${getCommunitySpeedLabel(speedProfile)} · ${balancedActiveDelay}s` : typeof currentDelay === "number" ? `${currentDelay}s delay` : "Live updates"}</span>
                  ) : null}
                </div>
              </section>

              {isInvitesPaused && !isCommunityOrder ? (
                <div className="monitor-restart-warning" role="alert">
                  <span className="monitor-warning-icon" aria-hidden="true"><TriangleAlert className="h-5 w-5" /></span>
                  <div>
                    <p className="app-kicker">Invites paused</p>
                    <h2>Check your Discord server restriction</h2>
                    <p>Confirm that your invite works before continuing the order.</p>
                  </div>
                  <Button type="button" variant="destructive" onClick={() => void handleRestartOrder()} disabled={restartingOrder || restartCooldown > 0}>
                    <RotateCcw className={`h-4 w-4 ${restartingOrder ? "animate-spin" : ""}`} aria-hidden="true" />
                    {restartingOrder ? "Continuing..." : restartCooldown > 0 ? `Wait ${restartCooldown}s` : "Continue"}
                  </Button>
                </div>
              ) : null}

              <div className={`monitor-workspace ${isBoostOrder ? "is-boost" : isCommunityOrder ? "is-community" : ""}`.trim()}>
                {boostDeliveryControl}
                {delayUpdatePanel || transferPanel || (isCommunityOrder && status?.customerReactions?.enabled) ? <div className={`monitor-order-controls ${delayUpdatePanel ? (transferPanel || (isCommunityOrder && status?.customerReactions?.enabled) ? "is-paired" : "is-delay-only") : ""}`.trim()}>
                  {delayUpdatePanel}
                  {transferPanel}
                  {isCommunityOrder && status?.customerReactions?.enabled ? <div className={transferPanel ? "monitor-transfer-reactions" : ""}><CustomerOrderReactionPanel key={uniqid} uniqid={uniqid} summary={status.customerReactions} onUpdate={(order) => setStatus((current) => mergeOrderStatus(current, order))} /></div> : null}
                </div> : null}

                {isCommunityOrder ? (
                  <MemberDeliveryPanel key={uniqid} audience="public"
                completed={communityCompletedCount} total={communityMemberResults.length || totalMembers || 0} status={normalizedStatus}
                checkingProgress={communityMemberCheckProgress}
                leavingProgress={leaveProgress}
                operation={checkingCommunityMembers ? "checking" : leavingAllMembers || leaveRunning ? "leaving" : communityReplacementRunning || replacingAllCommunityMembers ? "replacing" : undefined}
                attention={communityMemberResults.some(item => ["failed", "blocked", "already_member"].includes(item.state.toLowerCase()))}
                actions={<>
                        {isCompleted || normalizedStatus === "PARTIAL" ? (
                          <span className="member-check-control">
                            <Button className="member-log-action-button" type="button" variant="accentGhost" size="sm" onClick={() => void handleCheckCommunityMembers()} disabled={checkingCommunityMembers || leavingAllMembers || leaveRunning || !canManageCommunityMembers} aria-describedby={supportExpired ? "public-member-support-expired" : undefined} title={!canManageCommunityMembers ? "This order's period has expired." : undefined}>
                              <ShieldCheck className={`h-3.5 w-3.5 ${checkingCommunityMembers ? "animate-pulse" : ""}`} aria-hidden="true" />
                              {checkingCommunityMembers
                                ? `Checking ${communityMemberCheckProgress?.checked ?? 0}/${communityMemberCheckProgress?.total || communityMemberResults.length || "..."}`
                                : supportExpired ? "Check members · Expired" : "Check members"}
                            </Button>
                            <button type="button" className="member-check-help" aria-label="What does Check members do?" aria-describedby="public-member-check-description">
                              <CircleHelp className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            <span id="public-member-check-description" className="member-check-tooltip" role="tooltip">
                              {supportExpired
                                ? "Your order has expired, so member checks are no longer available."
                                : "Checks whether members are still in your server and online."}
                            </span>
                          </span>
                        ) : null}
                        {replaceableCommunityMemberIndices.length ? (
                          <Button className="member-log-action-button" type="button" variant="accentGhost" size="sm" onClick={() => void handleReplaceAllCommunityMembers()} disabled={!canManageCommunityMembers || !communityReplacementStatusAllowed || communityReplacementRunning || replacingAllCommunityMembers} title={!canManageCommunityMembers ? "This order's period has expired." : !communityReplacementStatusAllowed ? "Wait for the current delivery to finish." : undefined}>
                            <RefreshCw className={`h-3.5 w-3.5 ${replacingAllCommunityMembers || communityReplacementRunning ? "animate-spin" : ""}`} aria-hidden="true" />
                            {replacingAllCommunityMembers || communityReplacementRunning ? "Replacing all..." : `Replace all (${replaceableCommunityMemberIndices.length})`}
                          </Button>
                        ) : null}
                        {status?.publicLeaveAllEnabled === true ? <Button className="member-log-action-button" type="button" variant="dangerGhost" size="sm" onClick={() => { if (canLeaveAllMembers) setShowLeaveAllModal(true); }} disabled={!canLeaveAllMembers} title={status?.publicLeaveAllUsed ? "All delivered members have left." : eligibleLeaveMembers === 0 && communityLeaveFailed ? "Failed members will not be retried." : "Remove remaining members. Failed members are skipped."}>
                          <LogOut className={`h-3.5 w-3.5 ${leavingAllMembers ? "animate-pulse" : ""}`} aria-hidden="true" />
                          {leavingAllMembers || leaveRunning ? "Leaving..." : eligibleLeaveMembers === 0 && communityLeaveFailed ? "Leave all failed" : status?.publicLeaveAllUsed ? "Leave all used" : `Leave all (${eligibleLeaveMembers})`}
                        </Button> : null}

                       </>}
              >
                    {supportExpired ? (
                      <div className="monitor-expired-support-note" id="public-member-support-expired" role="note">
                        <Timer className="h-4 w-4" aria-hidden="true" />
                        <strong>Support period expired</strong>
                        <p>Support ended. Member checks and replacements are disabled.</p>
                      </div>
                    ) : null}
                    {communityCheckNeedsBot && botInvite ? (
                      <div className="monitor-member-check-bot-alert" role="alert">
                        <span><Bot className="h-4 w-4" aria-hidden="true" /><strong>Bot access is required to check or replace members.</strong></span>
                        <div className="monitor-member-check-bot-actions">
                          <Button type="button" size="xs" variant="secondary" onClick={() => void copyBotInviteLink()}>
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
                        {pageItems.map((item) => <MemberDeliveryRow key={item.index} item={item} audience="public" formatTime={(value) => formatDateTime(parseTimestamp(value))} />)}
                        </>)}</PaginatedList>
                        </MemberDeliveryAccordion>
                      </div>
                    ) : <p className="public-token-results-empty">Waiting for member results.</p>}
                    {inactiveCommunityMemberCount > 0 ? <p className="public-token-results-empty">{inactiveCommunityMemberCount} members have inactive access. Members still in the server are not replaceable.</p> : null}
                  </MemberDeliveryPanel>
                ) : null}

                {isBoostOrder && canManageDcordTokens ? (
                  <div className="monitor-token-panel">
                    <div className="monitor-token-heading">
                      <div><p className="app-kicker">Token results</p><h2>Per-token boost log</h2></div>
                      <span>{dcordCompletedTokenCount}/{dcordTokenCount} completed</span>
                    </div>

                  {dcordTokenResults.length ? (
                    <div className="public-token-results-list">
                      <div className="public-token-results-head" aria-hidden="true">
                        <span />
                        <span>Token</span>
                        <span className="public-token-result-flow boost-status-flow">
                          <span />
                          <span>Join</span>
                          <span>Boost</span>
                          <span>Slots</span>
                        </span>
                      </div>
                      <PaginatedList key={uniqid} items={dcordTokenResults} label="Token result pages">{(pageItems, pageStart) => (<>
                      {pageItems.map((item, pageIndex) => {
                        const index = pageStart + pageIndex;
                        return (
                          <BoostTokenResultRow key={item.index} replacementKey={item.replacementKey} state={item.state}>
                            <span className="public-token-result-index">{String(index + 1).padStart(2, "0")}</span>
                            <span className="public-token-result-main">
                              <strong>{item.token}</strong>
                              <small>{item.boostMessage || item.status}{item.proxy ? ` · Proxy: ${item.proxy}` : ""}</small>
                              {item.timing ? <small className="public-token-result-timing">{item.timing}</small> : null}
                            </span>
                            <span className="public-token-result-flow boost-status-flow">
                              <span className="public-token-result-action">
                                {item.state === "error" && item.replaceable ? (
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="xs"
                                    className="public-token-replace-button"
                                    onClick={() => void handleReplaceDcordToken(item.index)}
                                    disabled={replacingTokenIndex !== null || normalizedStatus === "PROCESS"}
                                  >
                                    {replacingTokenIndex === item.index ? "Replacing..." : normalizedStatus === "PROCESS" ? "Wait" : "Replace"}
                                  </Button>
                                ) : null}
                              </span>
                              <StatusField label="Join" state={item.joinStatus} value={item.joinStatus} icon={<LogIn aria-hidden="true" />} />
                              <StatusField label="Boost" state={item.replacing ? "replacing" : item.boostStatus} value={item.replacing ? "Replacing" : item.boostStatus} icon={item.replacing ? <RefreshCw className="animate-spin" aria-hidden="true" /> : <Rocket aria-hidden="true" />} />
                              <span className="public-token-result-slots">{item.slots}</span>
                            </span>
                          </BoostTokenResultRow>
                        );
                      })}
                      </>)}</PaginatedList>
                    </div>
                  ) : (
                    <p className="public-token-results-empty">Waiting for the first token result.</p>
                  )}
                  </div>
                ) : null}
              </div>
            </div>
          )}
        </article>

        <footer className="monitor-footer" aria-label="Pulcip Members">
          <span><ShieldCheck className="h-3.5 w-3.5" /> Secure public link</span>
          <span>Order #{uniqid ? uniqid.slice(-8).toUpperCase() : "-"}</span>
        </footer>
      </main>
      {showLeaveAllModal ? createPortal(
        <dialog ref={leaveAllDialogRef} className="confirm-modal fixed inset-0 m-auto max-w-[calc(100vw-32px)] max-h-[calc(100dvh-32px)] overflow-y-auto text-[var(--app-text)] backdrop:bg-[var(--app-overlay-bg)] backdrop:backdrop-blur-md"
          role="alertdialog" aria-modal="true" aria-labelledby="public-leave-all-title" aria-describedby="public-leave-all-description"
          onCancel={(event) => { event.preventDefault(); setShowLeaveAllModal(false); }}
          onClick={(event) => {
            if (event.target !== event.currentTarget) return;
            const bounds = event.currentTarget.getBoundingClientRect();
            if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) setShowLeaveAllModal(false);
          }}>
          <span className="confirm-modal-icon" aria-hidden="true"><LogOut className="h-5 w-5" /></span>
          <p className="app-kicker text-[var(--app-danger)]">Leave server</p>
          <h2 id="public-leave-all-title">Make all members leave?</h2>
          <p id="public-leave-all-description">{eligibleLeaveMembers} remaining members will leave the server. Failed members are skipped.</p>
          <div className="confirm-modal-actions flex-wrap">
            <Button autoFocus type="button" variant="secondary" onClick={() => setShowLeaveAllModal(false)}>Cancel</Button>
            <Button type="button" variant="destructive" disabled={!canLeaveAllMembers} onClick={() => void handleLeaveAllMembers()}><LogOut className="h-4 w-4" aria-hidden="true" />Yes, leave all</Button>
          </div>
        </dialog>, document.body
      ) : null}
      {showExtensionModal && !supportExpired ? createPortal(
        <div className="confirm-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowExtensionModal(false); }}>
          <div className="confirm-modal public-extension-modal" role="dialog" aria-modal="true" aria-labelledby="public-extension-title">
            <span className="confirm-modal-icon is-success" aria-hidden="true"><Timer className="h-5 w-5" /></span>
            <p className="app-kicker text-[var(--app-accent)]">Order extension</p>
            <h2 id="public-extension-title">Extend your order period</h2>
            <p>Support extensions are handled through Eldorado.</p>
            <div className="public-extension-order-id">
              <span><small>Order ID</small><code>{uniqid}</code></span>
              <Button type="button" variant="secondary" size="sm" onClick={() => void copyOrderIdForExtension()}>
                <Copy className="h-4 w-4" aria-hidden="true" /> Copy ID
              </Button>
            </div>
            <div className="confirm-modal-actions">
              <Button type="button" variant="secondary" onClick={() => setShowExtensionModal(false)}>Close</Button>
              <Button asChild>
                <a href={ELDORADO_STORE_URL} target="_blank" rel="noreferrer">
                  Buy on Eldorado <ExternalLink className="h-4 w-4" aria-hidden="true" />
                </a>
              </Button>
            </div>
          </div>
        </div>,
        document.body
      ) : null}
    </section>
  );
}
