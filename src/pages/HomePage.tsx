import { CommunitySpeedProfileOptions } from "../components/CommunitySpeedProfileOptions";
import { OrderAgeRestrictionWarning } from "../components/OrderAgeRestrictionWarning";
import { DiscordGuildChecks } from "../components/DiscordGuildChecks";
import { DISCORD_AGE_RESTRICTION_MESSAGE, DISCORD_AGE_RESTRICTION_UNKNOWN_MESSAGE } from "../../shared/discord-age-restriction.mjs";
import { isCommunityServerQueued, COMMUNITY_SERVER_QUEUE_MESSAGE } from "../../shared/community-server-queue.mjs";
import { RotatingDurationField } from "../components/RotatingDurationField";
import { ROTATING_DEFAULT_DAYS, ROTATING_MIN_DAYS, ROTATING_MAX_DAYS, getRotatingDurationDays, isValidRotatingDurationDays, isRotatingAccountAvailable } from "../../shared/rotating-duration.mjs";
import { OAuthBotTargetField } from "../components/OAuthBotTargetField";
import { BotSettingsDialog } from "../components/BotSettingsDialog";
import { getCommunitySpeedRange, getCommunitySpeedLabel } from "../../shared/community-speed.mjs";
import { parseStockAccountPairs } from "../lib/stock-account-input";
import OrdersWorkspace, { OrdersWorkspaceLoading } from "../components/OrdersWorkspace";
import SettingsWorkspace, { SettingsWorkspaceSkeleton } from "../components/SettingsWorkspace";
import { StockWorkspace } from "../components/StockWorkspace";
import { BoostStockShuffleButton } from "../components/BoostStockShuffleButton";
import { MembersStockBadges, MembersStockBulkActions, MembersStockHeader, MembersStockMetadata, MembersStockCategory, MembersStockImportDialog, MembersStockRow, MembersStockSecret, MembersStockSkeleton, MembersStockListSkeleton, MembersStockSummary } from "../components/MembersStockWorkspace";
import OrderCategoryTransferDialog from "../components/OrderCategoryTransferDialog";
import { connectCommunityMembersToOnliner, type CommunityOnlinerConnectFailure } from "../lib/community-onliner-connect";
import { ListPagination, PaginatedList, paginate } from "../components/ListPagination";
import { normalizeOnlinerProxyImportDraft } from "../../shared/onliner-proxy-import.mjs";
import { getOnlinerProxyStatus } from "../lib/onliner";
import { bulkDiscordOnlinerAccounts } from "../lib/onliner";
import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type CSSProperties, type FormEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FilterDropdown } from "@/components/ui/filter-dropdown";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import toast from "react-hot-toast";
import {
  ArrowRightLeft,
  Bot,
  Check,
  Copy,
  Crown,
  ExternalLink,
  FileJson,
  Gamepad2,
  Gem,
  Globe2,
  ChevronDown,
  ChevronUp,
  ChevronsDown,
  ChevronsUp,
  Download,
  Eye,
  EyeOff,
  History,
  Headphones,
  Heart,
  KeyRound,
  ListChecks,
  LoaderCircle,
  LogOut,
  Minus,
  Pencil,
  Pause,
  Play,
  Plus,
  Power,
  RadioTower,
  RefreshCw,
  Rocket,
  RotateCcw,
  Search,
  Settings2,
  SlidersHorizontal,
  Shield,
  ShieldCheck,
  Sparkles,
  Square,
  Star,
  Terminal,
  Timer,
  TriangleAlert,
  Trash2,
  UploadCloud,
  UserPlus,
  Users,
  X,
  Zap,
} from "lucide-react";
import { deleteTrackedOrder, loadTrackedOrders, saveTrackedOrders } from "../data/orders";
import { extractDiscordInviteCode, isGuildId, resolveDiscordGuildInfo, type DiscordGuildResolution } from "../lib/discord";
import { buildGuestOrderLink } from "../lib/order-links";
import {
  addCommunityAccount,
  clearCommunityConfig,
  connectCommunityMemberToOnliner,
  createCommunityStockCategory,
  deleteCommunityStockCategory,
  disconnectCommunityMemberFromOnliner,
  disconnectCommunityMembersFromOnliner,
  downloadCommunityMemberTokens,
  exportCommunityOAuthStock,
  getCommunityAdminStatus,
  getCommunityStockOnlinerStates,
  getCommunityCreateStatus,
  getCommunityMemberAccountToken,
  getCommunityMemberAccessToken,
  getCommunityBotGuilds,
  getCommunityConfig,
  getCommunityGuildLeaveProgress,
  importCommunityOAuthStock,
  leaveCommunityBotGuilds,
  removeCommunityAuthorization,
  removeCommunityAuthorizations,
  reorderCommunityAuthorizations,
  saveCommunityConfig,
  syncCommunityAuthorizations,
  transferCommunityAuthorizations,
  updateCommunityMemberRichPresence,
  updateCommunityStockCategory,
  type CommunityAdminStatus,
  type CommunityBotGuild,
  type CommunityCategoryColorKey,
  type CommunityConfig,
  type CommunityGuildLeaveProgress,
  type CommunityStockCategory,
  type CommunityStockType
} from "../lib/community";
import { normalizeAdminTab, type AdminTab } from "../lib/navigation";
import {
  addDiscordOnlinerAccount,
  addDiscordOnlinerAccountsBulk,
  addDiscordOnlinerProxies,
  clearDiscordOnliner,
  clearDiscordOnlinerLogs,
  connectAllDiscordOnlinerAccountsNow,
  continueDiscordOnlinerConnections,
  getDiscordOnliner,
  getDiscordOnlinerProxies,
  getDiscordOnlinerAccountCredentials,
  getDiscordOnlinerIssueLogs,
  getDiscordOnlinerLogs,
  pauseDiscordOnlinerConnections,
  reconnectDiscordOnliner,
  reconnectDiscordOnlinerAccount,
  removeDiscordOnlinerProxy,
  rotateDiscordOnlinerAccountProxy,
  removeDiscordOnlinerAccount,
  saveDiscordOnliner,
  saveDiscordOnlinerProxies,
  stopDiscordOnlinerConnections,
  updateDiscordOnlinerAccount,
  type DiscordOnlinerLogEntry,
  type DiscordOnlinerProxyDetail,
  type DiscordOnlinerSnapshot
} from "../lib/onliner";
import { isBoostService, isCommunityService, SERVICE_OPTIONS } from "../lib/services";
import {
  checkAvailableAmount,
  checkBoostStockTokens,
  clearDcordApiKey,
  createOrder,
  deleteBoostStockTokens,
  deleteUsedBoostTokens,
  clearDcordProxies,
  getBoostStockTokens,
  getBoostStockTokenChecks,
  getDcordProxies,
  getOrderStatus,
  getAdminConfig,
  leaveAllCommunityOrderMembers,
  markBoostStockTokensUsed,
  shuffleBoostStockTokens,
  restartCommunityOrder,
  returnUsedBoostToken,
  saveBoostStock,
  saveDcordApiKey,
  saveDcordProxies,
  getRotatingBoostStock,
} from "../lib/integration";
import type { BoostStock, BoostTokenCheck, BoostTokenStockInput, BoostTokenStockSnapshot, BoostUsedToken, CommunityDirectProvider, CommunityJoinMethod, CreateOrderPayload, OrderStatusResponse, ServiceType, TrackedOrder, RotatingBoostAccount } from "../types";
import { BoostTokenCheckBadge, BoostTokenCheckSelectedButton, isBoostTokenCheckPending } from "../components/BoostTokenCheckControls";
import { RotatingBoostStockPanel } from "../components/RotatingBoostStockPanel";
import { ProxyRoutingEditor } from "../components/ProxyRoutingEditor";
import { OrderReactionOption } from "../components/OrderReactionOption";
import { BoostServiceField, type BoostServiceChoice } from "../components/BoostServiceField";
import { useSolarix } from "../components/SolarixWorkspace";
import { MacBoostsStockField } from "../components/MacBoostsStockField";
import { MacBoostsDeliveryDialog } from "../components/MacBoostsDeliveryDialog";
import { useMacBoosts } from "../lib/use-macboosts";
import type { MacBoostsProduct } from "../lib/macboosts";
import { MACBOOSTS_MAX_AMOUNT, isMacBoostsInviteCode, macBoostsCapacity, type MacBoostsType } from "../../shared/macboosts.mjs";
import { getBoostProviderName, MACBOOSTS_SERVICE } from "../../shared/boost-providers.mjs";
import { BoostStockCounts } from "../components/BoostStockCounts";
import { OrderConfirmationDialog } from "../components/OrderConfirmationDialog";
import { copyBoostBypassInviteMessage } from "../lib/boost-invite-message";
import { saveSalta7ApiKey, clearSalta7ApiKey, checkSalta7Connection } from "../lib/integration";
import { BoostStockStatus, boostStockOrderLink } from "../components/BoostStockStatus";

const ORDER_INVITE_CONVERSION_KEY = "plcp-dc-order-invite-conversion";
const ORDER_INVITE_CONVERSION_END = Date.parse("2026-12-14T00:00:00+03:00");

type OrderDraft = Omit<CreateOrderPayload, "boostProvider"> & { boostProvider?: BoostServiceChoice; macBoostsProduct?: MacBoostsProduct };

const EMPTY_FORM = {
  service: "COMMUNITY-OFFLINE" as ServiceType,
  serverId: "",
  amount: 100,
  delay: 1,
  duration: 1 as 1 | 3,
  boostStockPool: "regular" as "regular" | "rotating",
  rotatingDurationDays: String(ROTATING_DEFAULT_DAYS),
  boostProvider: "salta7" as BoostServiceChoice,
  useProxy: true,
  communityCategoryId: "offline",
  communityMultiCategory: false,
  communityCategoryAmounts: { offline: 100 } as Record<string, number>,
  communityDurationMonths: 1,
  communityReactions: false,
  communityReactionLimit: 50,
  communityCustomDelay: 1,
  communitySpeedProfile: "custom" as "safe" | "balanced" | "balanced2" | "fast" | "custom",
  communityJoinMethod: "create_invite" as CommunityJoinMethod,
  directJoinProvider: "salta7" as CommunityDirectProvider,
  isEldoradoSale: true
};

const DEFAULT_ONLINER_TWITCH_USERS = ["tarik", "shroud", "xqc", "pokimane", "summit1g", "sodapoppin", "hasanabi", "kaicenat", "ibai", "rubius", "auronplay", "gaules", "fps_shaka", "loltyler1", "ninja", "timthetatman", "zackrawrr", "caseoh_", "jynxzi", "moistcr1tikal"];
const DEFAULT_ONLINER_STREAMING_CATEGORIES = ["Just Chatting", "VALORANT", "Minecraft", "Grand Theft Auto V", "Counter-Strike 2", "League of Legends", "Fortnite", "Call of Duty: Warzone", "Apex Legends", "EA Sports FC 26", "Tom Clancy's Rainbow Six Siege", "Dota 2", "World of Warcraft", "Escape from Tarkov", "Rust", "Dead by Daylight", "IRL", "Music", "Software and Game Development", "Sports"];
const DEFAULT_ONLINER_STREAMING_TITLES = ["Chill vibes only", "Late night stream", "Ranked grind starts now", "Road to the next rank", "Community games tonight", "Trying something new today", "Come hang out with us", "Climbing the leaderboard", "Casual games and good vibes", "Live with the community", "No sleep, just wins", "Learning the game together", "Chatting before the grind", "Weekend stream is live", "Can we win this one?", "Playing with viewers", "New update, first reactions", "Warm-up then ranked", "One more game", "Highlights incoming"];
const DISCORD_ONLINER_ACCOUNT_LIMIT = 3000;
const ONLINER_ACCOUNT_PAGE_SIZE = 50;
const STOCK_LIST_PAGE_SIZE = 50;

function isVisibleGatewayConsoleLog(message: string) {
  return !/^DISPATCH\s+/i.test(message.trim());
}

const EMPTY_ONLINER_DRAFT = {
  enabled: true,
  statuses: ["online", "idle", "dnd"] as Array<"online" | "idle" | "dnd">,
  activityChances: { playing: 75, streaming: 50, listening: 50, watching: 50 },
  randomizeEnabled: false,
  spotifyPlaylistId: "37i9dQZF1DX0XUsuxWHRQd",
  youtubePlaylistId: "",
  games: ["Minecraft", "VALORANT", "Counter-Strike 2", "League of Legends", "Grand Theft Auto V", "Elden Ring", "Apex Legends", "Fortnite", "World of Warcraft", "Euro Truck Simulator 2"].join("\n"),
  music: "Spotify",
  streamingUsers: DEFAULT_ONLINER_TWITCH_USERS.join("\n"),
  streamingCategories: DEFAULT_ONLINER_STREAMING_CATEGORIES.join("\n"),
  streamingTitles: DEFAULT_ONLINER_STREAMING_TITLES.join("\n"),
  watch: "",
  rotationMinMinutes: 30,
  rotationMaxMinutes: 60,
  connectionDelaySeconds: 3
};

const EMPTY_ONLINER_ACCOUNT_DRAFT = { botToken: "", richPresenceEnabled: true };
const EMPTY_ONLINER_ACCOUNT_EDIT_DRAFT = { ...EMPTY_ONLINER_ACCOUNT_DRAFT, proxyUrl: "" };

function parseOnlinerBulkLines(value: string) {
  return value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}

function parseOnlinerBulkTokenLines(value: string) {
  return parseOnlinerBulkLines(value).map((line) => {
    const parts = line.split(":");
    return parts.length >= 3 ? parts.slice(2).join(":").trim() : line;
  }).filter(Boolean);
}

function describeCommunityAccountError(message: string) {
  const normalized = message.toLowerCase();
  const detail = message.trim() || "Discord could not authorize this account.";
  if (normalized.includes("verify your account")) {
    return { title: "Account verification required", detail };
  }
  if (normalized.includes("rate limit")) {
    return { title: "Discord rate limit", detail };
  }
  if (normalized.includes("rejected this account token") || normalized.includes("token was rejected") || normalized.includes("token is invalid") || normalized.includes("token is expired")) {
    return { title: "Token was rejected", detail };
  }
  if (normalized.includes("proxy pool")) {
    return { title: "No proxy available", detail };
  }
  if (normalized.includes("up to") && normalized.includes("account profile")) {
    return { title: "Onliner capacity reached", detail };
  }
  if (normalized.includes("additional verification") || normalized.includes("consent")) {
    return { title: "Additional confirmation required", detail };
  }
  return { title: "Authorization failed", detail };
}


const COMMUNITY_CATEGORY_ICONS: Record<string, typeof Users> = {
  Users,
  Timer,
  Crown,
  Gem,
  Gamepad2,
  Globe2,
  Heart,
  Rocket,
  Shield,
  Star,
  Zap
};

const COMMUNITY_CATEGORY_COLORS: Array<{ key: CommunityCategoryColorKey; label: string; tone: string }> = [
  { key: "violet", label: "Violet", tone: "#9b8cff" },
  { key: "cyan", label: "Cyan", tone: "#67c7ff" },
  { key: "emerald", label: "Emerald", tone: "#69ddb2" },
  { key: "amber", label: "Amber", tone: "#f5c76b" },
  { key: "rose", label: "Rose", tone: "#ff8297" },
  { key: "black", label: "Black", tone: "#e6e8ef" }
];

function getCommunityCategoryIcon(iconName: string) {
  return COMMUNITY_CATEGORY_ICONS[iconName] ?? Users;
}

function getCommunityCategoryAppearance(colorKey: CommunityCategoryColorKey): CSSProperties {
  const tone = COMMUNITY_CATEGORY_COLORS.find((color) => color.key === colorKey)?.tone ?? COMMUNITY_CATEGORY_COLORS[0].tone;
  return {
    "--category-tone": tone,
    "--service-tone": tone,
    "--service-tone-soft": `color-mix(in srgb, ${tone} 12%, transparent)`,
    "--service-tone-border": `color-mix(in srgb, ${tone} 34%, transparent)`,
    "--service-tone-glow": `color-mix(in srgb, ${tone} 18%, transparent)`,
    "--service-tone-ink": `color-mix(in srgb, ${tone} 62%, white)`
  } as CSSProperties;
}

function isBoostUsedTokenIssue(item: BoostUsedToken) {
  const status = String(item.status ?? "").trim().toLowerCase();
  return !item.boosted && !["pending", "used"].includes(status);
}

const EMPTY_BOOST_STOCK: BoostStock = {
  oneMonth: 0,
  threeMonth: 0
};

const EMPTY_BOOST_TOKEN_DRAFTS: BoostTokenStockInput = {
  oneMonthTokens: "",
  threeMonthTokens: ""
};

function parseProxyDraft(value: string) {
  const seen = new Set<string>();
  return value
    .split(/[\r\n,]+/)
    .map((item) => item.trim())
    .filter((item) => {
      if (!item || seen.has(item)) return false;
      seen.add(item);
      return true;
    });
}

function normalizeProxyDraft(value: string) {
  return value
    .split(/(\r\n|\n|\r|,)/)
    .map((part) => {
      if (/^(\r\n|\n|\r|,)$/.test(part)) return part;
      const entry = part.trim();
      if (!entry || entry.includes("@") || /^https?:\/\//i.test(entry)) return part;
      const [host, port, username, password, ...extra] = entry.split(":");
      return host && port && username && password && !extra.length
        ? `${username}:${password}@${host}:${port}`
        : part;
    })
    .join("");
}

const EMPTY_COMMUNITY_CONFIG_DRAFT = {
  clientId: "",
  clientSecret: "",
  botToken: "",
  guildId: ""
};

const BOOST_MEMBERSHIP_SCREENING_MESSAGE = "Membership screening is enabled on this server. Disable the join form before boosting.";

const labelClass = "app-kicker";
const fieldLabelClass = "field-label";
const shell = "app-panel";
const PAGE_SKELETON_DELAY = 300;
const ONLINER_SKELETON_MAX_DELAY = 5_000;
const ACTIVE_SYNC_BATCH_SIZE = 3;
const ACTIVE_SYNC_PAUSE_MS = 1000;

function formatTrackedDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";

  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit"
  }).format(date);
}

function formatOnlinerProxyLabel(proxy: string) {
  try {
    const parsed = new URL(proxy);
    const username = parsed.username ? `${decodeURIComponent(parsed.username)}:••••@` : "";
    return `${parsed.protocol}//${username}${parsed.hostname}${parsed.port ? `:${parsed.port}` : ""}`;
  } catch {
    return proxy.replace(/\/\/([^:@/]+):([^@/]+)@/, "//$1:••••@");
  }
}

function formatCountryFlag(countryCode: string | null) {
  const code = String(countryCode ?? "").trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) return "🌐";
  return String.fromCodePoint(...[...code].map((character) => 127397 + character.charCodeAt(0)));
}

function formatOnlinerProxyEvent(value: string | null) {
  if (!value) return "Not tested yet";
  const timestamp = new Date(value).getTime();
  if (!Number.isFinite(timestamp)) return "Unknown";
  const elapsedSeconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (elapsedSeconds < 60) return `${elapsedSeconds}s ago`;
  if (elapsedSeconds < 3600) return `${Math.floor(elapsedSeconds / 60)}m ago`;
  if (elapsedSeconds < 86_400) return `${Math.floor(elapsedSeconds / 3600)}h ago`;
  return `${Math.floor(elapsedSeconds / 86_400)}d ago`;
}

function formatOnlinerProxyCooldown(value: string | null, now: number) {
  if (!value) return "Available";
  const remainingSeconds = Math.max(0, Math.ceil((new Date(value).getTime() - now) / 1000));
  if (remainingSeconds < 60) return `Retry in ${remainingSeconds}s`;
  return `Retry in ${Math.ceil(remainingSeconds / 60)}m`;
}

function getTrackedTimestamp(value?: string) {
  if (!value) return Number.NEGATIVE_INFINITY;
  const timestamp = new Date(value).getTime();
  return Number.isNaN(timestamp) ? Number.NEGATIVE_INFINITY : timestamp;
}

function notifySuccess(message: string) {
  toast.success(message);
}

function notifyError(message: string) {
  toast.error(message);
}

function parseDelay(value?: string | number) {
  if (typeof value === "number" && !Number.isNaN(value)) {
    return value;
  }

  if (typeof value === "string") {
    const parsed = Number.parseFloat(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }

  return undefined;
}

function isTerminalOrder(status?: string) {
  const normalized = String(status ?? "").toLowerCase();
  return ["completed", "partial", "canceled", "cancelled", "terminated", "invalid", "error"].some((value) => normalized.includes(value));
}

function sleep(ms: number) {
  return new Promise<void>((resolve) => window.setTimeout(resolve, ms));
}

function TimedReveal({ children, fallback, delay = PAGE_SKELETON_DELAY, hold = false, maxDelay }: { children: ReactNode; fallback: ReactNode; delay?: number; hold?: boolean; maxDelay?: number }) {
  const [delayElapsed, setDelayElapsed] = useState(delay <= 0);
  const [maxDelayElapsed, setMaxDelayElapsed] = useState(false);

  useEffect(() => {
    if (delay <= 0) {
      setDelayElapsed(true);
      return;
    }
    const timer = window.setTimeout(() => setDelayElapsed(true), delay);
    return () => window.clearTimeout(timer);
  }, [delay]);

  useEffect(() => {
    if (maxDelay === undefined) return;
    const timer = window.setTimeout(() => setMaxDelayElapsed(true), maxDelay);
    return () => window.clearTimeout(timer);
  }, [maxDelay]);

  return delayElapsed && (!hold || maxDelayElapsed) ? children : fallback;
}

function SkeletonHeading({ withMeta = true }: { withMeta?: boolean }) {
  return (
    <header className="page-heading" aria-hidden="true">
      <div className="w-full max-w-2xl">
        <Skeleton className="h-3 w-16" />
        <Skeleton className="mt-3 h-9 w-52 max-w-[70%]" />
        <Skeleton className="mt-3 h-4 w-96 max-w-full" />
      </div>
      {withMeta ? <Skeleton className="h-6 w-28 shrink-0" /> : null}
    </header>
  );
}

function SkeletonField({ className = "" }: { className?: string }) {
  return (
    <div className={className} aria-hidden="true">
      <Skeleton className="h-3 w-20" />
      <Skeleton className="mt-2 h-11 w-full" />
    </div>
  );
}

function HomePageSkeleton({ tab }: { tab: AdminTab }) {
  const loadingLabel = tab === "create" ? "create order" : tab === "manage" ? "order management" : tab === "stock" ? "boost stock" : tab === "onliner" ? "bot onliner" : "settings";

  if (tab === "manage") return <OrdersWorkspaceLoading />;
  if (tab === "settings") return <SettingsWorkspaceSkeleton />;

  return (
    <section className="space-y-5 tab-slide-in" role="status" aria-live="polite" aria-busy="true" aria-label={`Loading ${loadingLabel}`}>
      <span className="sr-only">Loading {loadingLabel}</span>
      <SkeletonHeading />

      {tab === "create" ? (
        <div className={`${shell} p-5 sm:p-6`} aria-hidden="true">
          <div className="flex items-center gap-3">
            <Skeleton className="h-8 w-8 shrink-0" />
            <div className="w-full max-w-52">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="mt-2 h-5 w-36" />
            </div>
          </div>
          <div className="mt-6 grid gap-6">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {Array.from({ length: 4 }).map((_, index) => (
                <div key={index} className="app-panel-soft p-4">
                  <Skeleton className="h-8 w-8" />
                  <Skeleton className="mt-3 h-4 w-24 max-w-full" />
                  <Skeleton className="mt-2 h-3 w-32 max-w-full" />
                </div>
              ))}
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <SkeletonField className="md:col-span-2" />
              <Skeleton className="h-11 w-full" />
              <Skeleton className="h-11 w-full" />
              <SkeletonField className="md:col-span-2" />
            </div>
            <Skeleton className="h-10 w-40" />
          </div>
        </div>
      ) : null}

      {tab === "stock" || tab === "onliner" ? (
        <div className="grid gap-5 lg:grid-cols-[1.08fr_0.92fr] lg:items-start" aria-hidden="true">
          <div className={`${shell} p-5 sm:p-6`}>
            <Skeleton className="h-3 w-24" />
            <Skeleton className="mt-3 h-6 w-40" />
            <Skeleton className="mt-4 h-4 w-full max-w-lg" />
            <SkeletonField className="mt-6" />
            <div className="mt-5 flex gap-3">
              <Skeleton className="h-10 w-32" />
              <Skeleton className="h-10 w-32" />
            </div>
          </div>
          <div className={`${shell} p-5 sm:p-6`}>
            <Skeleton className="h-3 w-24" />
            <Skeleton className="mt-3 h-6 w-28" />
            <div className="mt-5 space-y-3">
              {Array.from({ length: 3 }).map((_, index) => (
                <div key={index} className="app-panel-soft flex items-center gap-3 p-3">
                  <Skeleton className="h-8 w-8 shrink-0" />
                  <div className="w-full">
                    <Skeleton className="h-3 w-20" />
                    <Skeleton className="mt-2 h-4 w-28" />
                  </div>
                </div>
              ))}
            </div>
            <Skeleton className="mt-5 h-10 w-full" />
          </div>
        </div>
      ) : null}
    </section>
  );
}

export default function HomePage() {
  const solarix = useSolarix();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const activeTab = normalizeAdminTab(searchParams.get("tab"));

  const [dcordApiKey, setDcordApiKey] = useState("");
  const [dcordConfigured, setDcordConfigured] = useState(false);
  const [salta7Configured, setSalta7Configured] = useState(false);
  const [salta7ApiKey, setSalta7ApiKey] = useState("");
  const [savingSalta7ApiKey, setSavingSalta7ApiKey] = useState(false);
  const [checkingSalta7, setCheckingSalta7] = useState(false);
  const [boostStock, setBoostStock] = useState<BoostStock>(EMPTY_BOOST_STOCK);
  const [rotatingAccounts, setRotatingAccounts] = useState<RotatingBoostAccount[]>([]);
  const [rotatingLoading, setRotatingLoading] = useState(false);
  const [rotatingError, setRotatingError] = useState("");
  const [boostTokenDrafts, setBoostTokenDrafts] = useState<BoostTokenStockInput>(EMPTY_BOOST_TOKEN_DRAFTS);
  const [removeBoostTokenTwoFactor, setRemoveBoostTokenTwoFactor] = useState(false);
  const [boostTokenLists, setBoostTokenLists] = useState<{ oneMonthTokens: string[]; threeMonthTokens: string[] }>({
    oneMonthTokens: [],
    threeMonthTokens: []
  });
  const [dcordProxyDraft, setDcordProxyDraft] = useState("");
  const [dcordProxyCount, setDcordProxyCount] = useState(0);
  const [usedBoostTokens, setUsedBoostTokens] = useState<BoostUsedToken[]>([]);
  const [selectedBoostTokens, setSelectedBoostTokens] = useState<Record<string, boolean>>({});
  const [selectedUsedBoostTokens, setSelectedUsedBoostTokens] = useState<Record<string, boolean>>({});
  const [stockCategory, setStockCategory] = useState<"boosts" | "offline">("boosts");
  const [stockView, setStockView] = useState<"active" | "used" | "rotating" | "rotating_used">("active");
  const [boostPool, setBoostPool] = useState<1 | 3>(1);
  const [boostSearch, setBoostSearch] = useState("");
  const [boostTokenChecks, setBoostTokenChecks] = useState<Map<string, BoostTokenCheck>>(() => new Map());
  const [boostCheckAction, setBoostCheckAction] = useState<{ duration: 1 | 3; token?: string } | null>(null);
  const [boostCheckRevision, setBoostCheckRevision] = useState(0);
  const [loadingBoostChecks, setLoadingBoostChecks] = useState(false);
  const [usedTokenDurationFilter, setUsedTokenDurationFilter] = useState<"all" | 1 | 3>("all");
  const [usedTokenStatusFilter, setUsedTokenStatusFilter] = useState<"all" | "boosted" | "issues">("all");
  const [usedBoostTokenPage, setUsedBoostTokenPage] = useState(1);
  const [usedBoostTokenPageSize, setUsedBoostTokenPageSize] = useState(STOCK_LIST_PAGE_SIZE);
  const [communityMemberPage, setCommunityMemberPage] = useState(1);
  const [communityMemberPageSize, setCommunityMemberPageSize] = useState(STOCK_LIST_PAGE_SIZE);
  const [communityMemberFilter, setCommunityMemberFilter] = useState<"all" | "active" | "inactive" | "onliner" | "onliner_failed" | "not_onliner">("all");
  const [communityMemberSearch, setCommunityMemberSearch] = useState("");
  const [communityServerFilter, setCommunityServerFilter] = useState<"all" | "zero" | "one" | "two" | "three" | "joined">("all");
  const [communityMemberSort, setCommunityMemberSort] = useState<"name" | "servers_asc" | "servers_desc">("name");
  const [communityStatus, setCommunityStatus] = useState<CommunityAdminStatus | null>(null);
  const [communityStatusError, setCommunityStatusError] = useState("");
  const [communityMembersCategory, setCommunityMembersCategory] = useState<string | null>(null);
  const [communityConfig, setCommunityConfig] = useState<CommunityConfig | null>(null);
  const [settingsLoading, setSettingsLoading] = useState(false);
  const [settingsError, setSettingsError] = useState("");
  const [communityConfigDraft, setCommunityConfigDraft] = useState(EMPTY_COMMUNITY_CONFIG_DRAFT);
  const [onlinerSnapshot, setOnlinerSnapshot] = useState<DiscordOnlinerSnapshot | null>(null);
  const [onlinerAccountPage, setOnlinerAccountPage] = useState(1);
  const [onlinerAccountPageSize, setOnlinerAccountPageSize] = useState(ONLINER_ACCOUNT_PAGE_SIZE);
  const [onlinerAccountSearch, setOnlinerAccountSearch] = useState("");
  const [onlinerAccountFilter, setOnlinerAccountFilter] = useState("all");
  const [onlinerPresenceFilter, setOnlinerPresenceFilter] = useState("all");
  const [selectedOnlinerAccountIds, setSelectedOnlinerAccountIds] = useState<string[]>([]);
  const [onlinerBulkAction, setOnlinerBulkAction] = useState<"reconnect" | "rotate-proxy" | "remove" | null>(null);
  const [onlinerAccountsPendingRemoval, setOnlinerAccountsPendingRemoval] = useState<string[]>([]);
  const onlinerBulkInFlightRef = useRef(false);
  const [onlinerDraft, setOnlinerDraft] = useState(EMPTY_ONLINER_DRAFT);
  const [onlinerAccountDraft, setOnlinerAccountDraft] = useState(EMPTY_ONLINER_ACCOUNT_DRAFT);
  const [loadingOnliner, setLoadingOnliner] = useState(false);
  const [savingOnliner, setSavingOnliner] = useState(false);
  const [onlinerCountdownNow, setOnlinerCountdownNow] = useState(() => Date.now());
  const [onlinerLogTransport, setOnlinerLogTransport] = useState<"connecting" | "live" | "polling">("connecting");
  const [onlinerConsoleView, setOnlinerConsoleView] = useState<"all" | "issues">("all");
  const [onlinerIssueLogs, setOnlinerIssueLogs] = useState<DiscordOnlinerLogEntry[]>([]);
  const onlinerLogCursorRef = useRef(0);
  const [addingOnlinerAccount, setAddingOnlinerAccount] = useState(false);
  const [showOnlinerBulkModal, setShowOnlinerBulkModal] = useState(false);
  const [onlinerBulkTokenDraft, setOnlinerBulkTokenDraft] = useState("");
  const [onlinerBulkRichPresenceEnabled, setOnlinerBulkRichPresenceEnabled] = useState(true);
  const [onlinerProxyDraft, setOnlinerProxyDraft] = useState("");
  const [onlinerProxyCount, setOnlinerProxyCount] = useState(0);
  const [onlinerAvailableProxyCount, setOnlinerAvailableProxyCount] = useState(0);
  const [onlinerCoolingProxyCount, setOnlinerCoolingProxyCount] = useState(0);
  const [onlinerProxyDetails, setOnlinerProxyDetails] = useState<DiscordOnlinerProxyDetail[]>([]);
  const [onlinerProxyFilter, setOnlinerProxyFilter] = useState("all");
  const [onlinerProxySearch, setOnlinerProxySearch] = useState("");
  const [savingOnlinerProxies, setSavingOnlinerProxies] = useState(false);
  const [showAddOnlinerProxiesModal, setShowAddOnlinerProxiesModal] = useState(false);
  const [onlinerProxyAddDraft, setOnlinerProxyAddDraft] = useState("");
  const [addingOnlinerProxies, setAddingOnlinerProxies] = useState(false);
  const [removingOnlinerProxy, setRemovingOnlinerProxy] = useState<string | null>(null);
  const [addingOnlinerBulk, setAddingOnlinerBulk] = useState(false);
  const [removingOnlinerAccountId, setRemovingOnlinerAccountId] = useState<string | null>(null);
  const [reconnectingOnlinerAccountId, setReconnectingOnlinerAccountId] = useState<string | null>(null);
  const [changingOnlinerProxyId, setChangingOnlinerProxyId] = useState<string | null>(null);
  const [editingOnlinerAccountId, setEditingOnlinerAccountId] = useState<string | null>(null);
  const [onlinerEditDraft, setOnlinerEditDraft] = useState(EMPTY_ONLINER_ACCOUNT_EDIT_DRAFT);
  const [loadingOnlinerCredentials, setLoadingOnlinerCredentials] = useState(false);
  const [savingOnlinerAccount, setSavingOnlinerAccount] = useState(false);
  const [showOnlinerEditToken, setShowOnlinerEditToken] = useState(false);
  const onlinerCredentialRequestRef = useRef(0);
  const [onlinerControlAction, setOnlinerControlAction] = useState<"start" | "reconnect" | "connect_all" | "continue" | "pause" | "stop" | null>(null);
  const [savingDcordApiKey, setSavingDcordApiKey] = useState(false);
  const [savingBoostStock, setSavingBoostStock] = useState(false);
  const [loadingBoostStock, setLoadingBoostStock] = useState(false);
  const [savingDcordProxies, setSavingDcordProxies] = useState(false);
  const [loadingDcordProxies, setLoadingDcordProxies] = useState(false);
  const [deletingBoostTokens, setDeletingBoostTokens] = useState(false);
  const [markingBoostTokensUsed, setMarkingBoostTokensUsed] = useState(false);
  const [shufflingBoostTokens, setShufflingBoostTokens] = useState(false);
  const boostStockMutationInFlight = useRef(false);
  const [deletingUsedTokens, setDeletingUsedTokens] = useState(false);
  const [returningUsedTokenId, setReturningUsedTokenId] = useState<string | null>(null);
  const [showAddTokensModal, setShowAddTokensModal] = useState(false);
  const [creating, setCreating] = useState(false);
  const [loadingCommunityStatus, setLoadingCommunityStatus] = useState(false);
  const [removingCommunityUserId, setRemovingCommunityUserId] = useState<string | null>(null);
  const [loadingCommunityAccessTokenId, setLoadingCommunityAccessTokenId] = useState<string | null>(null);
  const [communityAccessTokens, setCommunityAccessTokens] = useState<Record<string, { accessToken: string; expiresAt: string | null }>>({});
  const [loadingCommunityAccountTokenId, setLoadingCommunityAccountTokenId] = useState<string | null>(null);
  const [communityAccountTokens, setCommunityAccountTokens] = useState<Record<string, string>>({});
  const [savingCommunityConfig, setSavingCommunityConfig] = useState(false);
  const [leavingCommunityGuilds, setLeavingCommunityGuilds] = useState(false);
  const [showCommunityGuildManager, setShowCommunityGuildManager] = useState(false);
  const [loadingCommunityGuilds, setLoadingCommunityGuilds] = useState(false);
  const [communityGuildsError, setCommunityGuildsError] = useState("");
  const [communityGuilds, setCommunityGuilds] = useState<CommunityBotGuild[]>([]);
  const [selectedCommunityGuildIds, setSelectedCommunityGuildIds] = useState<Record<string, boolean>>({});
  const [communityGuildLeaveProgress, setCommunityGuildLeaveProgress] = useState<CommunityGuildLeaveProgress | null>(null);
  const [communityGuildsPendingLeave, setCommunityGuildsPendingLeave] = useState<CommunityBotGuild[]>([]);
  const [communityImportFile, setCommunityImportFile] = useState<File | null>(null);
  const [communityStockType, setCommunityStockType] = useState<CommunityStockType>("offline");
  const [communityCategoryDraft, setCommunityCategoryDraft] = useState<{ name: string; joinMethods: CommunityJoinMethod[]; isPeriodic: boolean; checkReplacementEnabled: boolean; reactionUseEnabled: boolean; publicLeaveAllEnabled: boolean; iconName: string; colorKey: CommunityCategoryColorKey }>({
    name: "",
    joinMethods: ["create_invite", "experimental_join", "directly"],
    isPeriodic: false,
    checkReplacementEnabled: true,
    reactionUseEnabled: false,
    publicLeaveAllEnabled: false,
    iconName: "Users",
    colorKey: "violet"
  });
  const [editingCommunityCategoryId, setEditingCommunityCategoryId] = useState<string | null>(null);
  const [communityCategoryModalOpen, setCommunityCategoryModalOpen] = useState(false);
  const [communityCategoryPendingDeletion, setCommunityCategoryPendingDeletion] = useState<CommunityStockCategory | null>(null);
  const [communityOrderTransferSource, setCommunityOrderTransferSource] = useState<CommunityStockCategory | null>(null);
  const [savingCommunityCategory, setSavingCommunityCategory] = useState(false);
  const [communityAccountCategory, setCommunityAccountCategory] = useState<CommunityStockCategory | null>(null);
  const [communityAccountMode, setCommunityAccountMode] = useState<"single" | "bulk">("single");
  const [communityAccountToken, setCommunityAccountToken] = useState("");
  const [communityUseAuthProxies, setCommunityUseAuthProxies] = useState(false);
  const [communityAccountProxies, setCommunityAccountProxies] = useState("");
  const [showCommunityAccountToken, setShowCommunityAccountToken] = useState(false);
  const [communityConnectToOnliner, setCommunityConnectToOnliner] = useState(false);
  const [communityGatewayBeforeAuth, setCommunityGatewayBeforeAuth] = useState(false);
  const [communityAccountRichPresence, setCommunityAccountRichPresence] = useState(true);
  const [addingCommunityAccount, setAddingCommunityAccount] = useState(false);
  const [communityAccountProgress, setCommunityAccountProgress] = useState({ completed: 0, total: 0 });
  const [communityAccountBulkErrors, setCommunityAccountBulkErrors] = useState<Array<{ lineNumber: number; message: string }>>([]);
  const [communityOnlinerMember, setCommunityOnlinerMember] = useState<CommunityAdminStatus["recent"][number] | null>(null);
  const [communityOnlinerBulkMembers, setCommunityOnlinerBulkMembers] = useState<CommunityAdminStatus["recent"] | null>(null);
  const [communityOnlinerBulkProgress, setCommunityOnlinerBulkProgress] = useState({ completed: 0, total: 0 });
  const [communityOnlinerBulkErrors, setCommunityOnlinerBulkErrors] = useState<CommunityOnlinerConnectFailure[]>([]);
  const communityOnlinerBulkInFlightRef = useRef(false);
  const [communityOnlinerRichPresence, setCommunityOnlinerRichPresence] = useState(true);
  const [communityOnlinerActionId, setCommunityOnlinerActionId] = useState<string | null>(null);
  const [communityRichPresenceActionId, setCommunityRichPresenceActionId] = useState<string | null>(null);
  const [importingCommunityStock, setImportingCommunityStock] = useState(false);
  const [communityImportProgress, setCommunityImportProgress] = useState<{ processed: number; total: number } | null>(null);
  const [exportingCommunityStock, setExportingCommunityStock] = useState(false);
  const communityImportInputRef = useRef<HTMLInputElement>(null);
  const [checkingAvailability, setCheckingAvailability] = useState(false);
  const [refreshingManage, setRefreshingManage] = useState(false);
  const [restartingOrderId, setRestartingOrderId] = useState<string | null>(null);
  const [orderPendingDeletion, setOrderPendingDeletion] = useState<TrackedOrder | null>(null);
  const [orderPendingAutoLeave, setOrderPendingAutoLeave] = useState<TrackedOrder | null>(null);
  const [autoLeavingOrderId, setAutoLeavingOrderId] = useState<string | null>(null);
  const [communityMemberPendingDeletion, setCommunityMemberPendingDeletion] = useState<CommunityAdminStatus["recent"][number] | null>(null);
  const [selectedCommunityMemberIds, setSelectedCommunityMemberIds] = useState<string[]>([]);
  const [stockAuthorizationBotId, setStockAuthorizationBotId] = useState("");
  const [stockTargetReady, setStockTargetReady] = useState(false);
  const [communityExportOpen, setCommunityExportOpen] = useState(false);
  const [expandedCommunityMemberId, setExpandedCommunityMemberId] = useState<string | null>(null);
  const [communityImportOpen, setCommunityImportOpen] = useState(false);
  const [communityBulkDeleteOpen, setCommunityBulkDeleteOpen] = useState(false);
  const [communityBulkAction, setCommunityBulkAction] = useState<"top" | "up" | "down" | "bottom" | "delete" | "transfer" | "onliner_connect" | "onliner_reconnect" | "onliner_disconnect" | null>(null);
  const [exportingCommunityTokens, setExportingCommunityTokens] = useState<"access" | "account" | null>(null);
  const [communityTransferCategoryId, setCommunityTransferCategoryId] = useState("");
  const [orderConfirmationPayload, setOrderConfirmationPayload] = useState<OrderDraft | null>(null);
  const [macBoostType, setMacBoostType] = useState<MacBoostsType | null>(null);
  const [boostScreeningPendingPayload, setBoostScreeningPendingPayload] = useState<OrderDraft | null>(null);
  const [ageRestrictionPending, setAgeRestrictionPending] = useState<{ payload: OrderDraft; unknown: boolean } | null>(null);
  const [deletingTrackedOrder, setDeletingTrackedOrder] = useState(false);
  const [availability, setAvailability] = useState("");
  const [availabilityMaximum, setAvailabilityMaximum] = useState<number | null>(null);
  const [communityAvailability, setCommunityAvailability] = useState<Record<string, number>>({});
  const [inviteConversionAvailable, setInviteConversionAvailable] = useState(() => Date.now() < ORDER_INVITE_CONVERSION_END);
  const [autoConvertInvites, setAutoConvertInvites] = useState(() => {
    try {
      return localStorage.getItem(ORDER_INVITE_CONVERSION_KEY) === String(ORDER_INVITE_CONVERSION_END);
    } catch {
      return false;
    }
  });
  const [committedOrderTarget, setCommittedOrderTarget] = useState<string | null>(null);
  const [resolvedOrderInvite, setResolvedOrderInvite] = useState<{ invite: string; resolution: DiscordGuildResolution } | null>(null);
  const [boostInviteConversionError, setBoostInviteConversionError] = useState<{ invite: string; message: string } | null>(null);
  const availabilityRequestRef = useRef(0);
  const communityStatusRequestRef = useRef(0);
  const communityStatusAbortRef = useRef<AbortController | null>(null);
  const [orders, setOrders] = useState<TrackedOrder[]>([]);
  const [form, setForm] = useState(EMPTY_FORM);
  const activeOrders = useMemo(
    () => orders.filter((order) => !isTerminalOrder(order.status) || order.autoLeaveJob?.status === "running"),
    [orders]
  );
  const runningAutoLeaveOrderIds = useMemo(
    () => orders.filter((order) => order.provider === "community" && order.autoLeaveJob?.status === "running").map((order) => order.uniqid),
    [orders]
  );
  const runningAutoLeaveOrderKey = runningAutoLeaveOrderIds.join("|");

  const selectedIsBoost = isBoostService(form.service);
  const selectedIsCommunity = isCommunityService(form.service);
  const communityCategories = communityStatus?.stockCategories ?? [];
  const selectedCommunityAllocations = form.communityMultiCategory
    ? communityCategories.flatMap((category) => {
        const amount = Number(form.communityCategoryAmounts[category.id] ?? 0);
        return amount > 0 ? [{ category, amount }] : [];
      })
    : communityCategories.flatMap((category) => category.id === form.communityCategoryId ? [{ category, amount: form.amount }] : []);
  const selectedCommunityCategory = selectedCommunityAllocations[0]?.category ?? communityCategories.find((category) => category.id === form.communityCategoryId) ?? communityCategories[0];
  const selectedCommunityHasPeriodic = selectedCommunityAllocations.some(({ category }) => category.isPeriodic);
  const selectedCommunityHasReactions = selectedCommunityAllocations.some(({ category }) => category.isPeriodic && category.reactionUseEnabled);
  useEffect(() => {
    if (!selectedIsCommunity) return;
    setForm((current) => {
      const speed = current.communitySpeedProfile === "balanced2" ? null : current.amount >= 500
        ? { delay: 700, communitySpeedProfile: "safe" as const }
        : current.amount > 250 ? { delay: 60, communitySpeedProfile: "fast" as const } : null;
      const reactionLimit = current.communityReactions && current.amount >= 500 ? 100 : current.communityReactionLimit;
      if ((!speed || current.delay === speed.delay && current.communitySpeedProfile === speed.communitySpeedProfile)
        && reactionLimit === current.communityReactionLimit) return current;
      return { ...current, ...speed, communityReactionLimit: reactionLimit };
    });
  }, [selectedIsCommunity, form.amount]);
  const defaultCommunitySupportMonths = form.amount >= 500 ? 2 : 1;
  useEffect(() => {
    if (!selectedIsCommunity || !selectedCommunityHasPeriodic) return;
    setForm((current) => current.communityDurationMonths === defaultCommunitySupportMonths
      ? current
      : { ...current, communityDurationMonths: defaultCommunitySupportMonths });
  }, [selectedIsCommunity, selectedCommunityHasPeriodic, defaultCommunitySupportMonths]);
  const selectedCommunityJoinMethods = (["create_invite", "experimental_join", "directly"] as CommunityJoinMethod[]).filter((method) =>
    selectedCommunityAllocations.length > 0 && selectedCommunityAllocations.every(({ category }) => (category.joinMethods?.length ? category.joinMethods : ["create_invite", "experimental_join", "directly"]).includes(method))
  );
  const effectiveCommunityJoinMethod = selectedCommunityJoinMethods.includes(form.communityJoinMethod)
    ? form.communityJoinMethod
    : selectedCommunityJoinMethods[0] ?? form.communityJoinMethod;
  const inviteConversionEnabled = inviteConversionAvailable && autoConvertInvites;
  const canConvertOrderInvite = inviteConversionEnabled && selectedIsCommunity
    && effectiveCommunityJoinMethod === "create_invite";
  const canConvertBoostInvite = inviteConversionEnabled && selectedIsBoost;
  const orderInvite = form.serverId.trim();
  const isOrderTargetCommitted = orderInvite !== "" && (orderInvite === committedOrderTarget || isGuildId(orderInvite));
  const selectedIsSolarix = selectedIsBoost && form.boostProvider === "solarix";
  const selectedIsMacBoosts = selectedIsBoost && form.boostProvider === "macboosts";
  const usesProviderStock = selectedIsSolarix || selectedIsMacBoosts;
  const macBoosts = useMacBoosts(activeTab === "create" && selectedIsMacBoosts);
  const macBoostsAccount = macBoosts.stock?.configured ? macBoosts.stock : null;
  const macBoostsProducts = macBoostsAccount?.products;
  const macBoostsProduct = macBoostsProducts?.find(product => product.id === macBoostType && product.stockBoosts > 0)
    ?? macBoostsProducts?.find(product => product.stockBoosts > 0);
  const macBoostsLoading = selectedIsMacBoosts && (macBoosts.loading || (!macBoosts.stock && !macBoosts.stockError));
  const boostAmountStep = selectedIsMacBoosts && macBoostsAccount?.allowOddQuantity ? 1 : 2;
  const macBoostsLimit = macBoostsAccount && macBoostsProduct && !macBoostsAccount.blocked
    ? macBoostsCapacity(Math.min(macBoostsProduct.stockBoosts, macBoostsProduct.pricePerBoost > 0
      ? Math.floor((macBoostsAccount.balanceUsd + 1e-8) / macBoostsProduct.pricePerBoost) : MACBOOSTS_MAX_AMOUNT), macBoostsAccount.allowOddQuantity)
    : 0;
  useEffect(() => {
    if (!selectedIsMacBoosts) return;
    const limit = macBoostsLimit || MACBOOSTS_MAX_AMOUNT;
    setForm(current => {
      const amount = Math.max(boostAmountStep, Math.min(limit, current.amount - current.amount % boostAmountStep));
      return amount === current.amount ? current : { ...current, amount };
    });
  }, [selectedIsMacBoosts, macBoostsLimit, boostAmountStep, form.amount]);
  const solarixLoading = selectedIsSolarix && Boolean(solarix?.loading || (!solarix?.config && !solarix?.error));
  const solarixCapacity = Math.min(1000, solarix?.stock?.tiers.find(tier => tier.duration === (form.duration === 3 ? "3m" : "1m"))?.boosts ?? 0);
  const refreshSolarixStock = solarix?.refreshStock;
  useEffect(() => { if (activeTab === "create" && selectedIsSolarix) refreshSolarixStock?.(); }, [activeTab, selectedIsSolarix, refreshSolarixStock]);
  useEffect(() => {
    if (activeTab !== "create" || searchParams.get("boostService") !== "solarix") return;
    setForm(current => ({ ...current, service: "DCORD-BOOSTS", boostProvider: "solarix", boostStockPool: "regular" }));
  }, [activeTab, searchParams]);
  const canCheckOrderAvailability = !usesProviderStock && (!selectedIsCommunity || isOrderTargetCommitted);
  const matchedInviteResolution = resolvedOrderInvite?.invite === orderInvite ? resolvedOrderInvite.resolution : undefined;
  const convertedMembersInvite = canConvertOrderInvite ? matchedInviteResolution : undefined;
  const convertedOrderServerId = convertedMembersInvite?.guildId;
  const convertedBoostServerId = canConvertBoostInvite ? matchedInviteResolution?.guildId : undefined;
  const convertedGuildChecks = matchedInviteResolution?.guildChecks;
  const orderTargetIsServerId = canConvertOrderInvite && isGuildId(convertedOrderServerId ?? orderInvite);
  const selectedCommunityAmount = selectedCommunityAllocations.reduce((total, allocation) => total + allocation.amount, 0);
  const selectedCommunityReady = selectedCommunityCategory?.summary.ready ?? 0;
  const selectedCommunityOrderLimit = availabilityMaximum ?? selectedCommunityReady;
  const selectedApiConfigured = selectedIsMacBoosts ? Boolean(macBoostsAccount) : selectedIsSolarix ? Boolean(solarix?.config?.configured)
    : selectedIsBoost ? (form.boostProvider === "boostspanel" || (form.boostProvider === "salta7" ? salta7Configured : dcordConfigured))
    : Boolean(communityStatus?.configured) && (effectiveCommunityJoinMethod !== "directly" || (form.directJoinProvider === "dcord" ? dcordConfigured : salta7Configured));
  const selectedCanCreate = selectedApiConfigured && (
    selectedIsMacBoosts ? !macBoostsLoading && !macBoosts.stockError && isMacBoostsInviteCode(extractDiscordInviteCode(orderInvite))
      && form.amount >= boostAmountStep && form.amount % boostAmountStep === 0 && form.amount <= macBoostsLimit
    : selectedIsSolarix ? !solarixLoading && !solarix?.error && Boolean(orderInvite) && form.amount >= 2 && form.amount % 2 === 0 && form.amount <= solarixCapacity
    : !selectedIsCommunity || (
      isOrderTargetCommitted &&
      !checkingAvailability &&
      availabilityMaximum !== null &&
      selectedCommunityAllocations.length > 0 &&
      selectedCommunityJoinMethods.length > 0 &&
      availabilityMaximum > 0 &&
      selectedCommunityAmount === form.amount &&
      selectedCommunityAllocations.every(({ category, amount }) => amount <= (communityAvailability[category.id] ?? 0))
    )
  );
  useEffect(() => {
    if (!selectedIsCommunity || !selectedCommunityJoinMethods.length || selectedCommunityJoinMethods.includes(form.communityJoinMethod)) return;
    setForm((current) => ({ ...current, communityJoinMethod: selectedCommunityJoinMethods[0] }));
  }, [form.communityJoinMethod, selectedCommunityJoinMethods.join("|"), selectedIsCommunity]);
  const rotatingCapacity = rotatingAccounts.filter((row) => row.status === "available").length * 2;
  const rotatingOrderCapacity = rotatingAccounts.filter(row => isRotatingAccountAvailable(row, Number(form.rotatingDurationDays))).length * 2;
  const selectedBoostCapacity = selectedIsMacBoosts ? macBoostsLimit : selectedIsSolarix ? solarixCapacity
    : form.boostStockPool === "rotating" ? rotatingOrderCapacity : form.duration === 3 ? boostStock.threeMonth * 2 : boostStock.oneMonth * 2;

  const regularUsedBoostTokens = useMemo(() => usedBoostTokens.filter((item) => item.boostStockPool !== "rotating"), [usedBoostTokens]);
  const rotatingUsedBoostTokens = useMemo(() => usedBoostTokens.filter((item) => item.boostStockPool === "rotating"), [usedBoostTokens]);
  const scopedUsedBoostTokens = stockView === "rotating_used" ? rotatingUsedBoostTokens : regularUsedBoostTokens;
  const filteredUsedBoostTokens = useMemo(
    () => {
      const durationFiltered = usedTokenDurationFilter === "all"
        ? scopedUsedBoostTokens
        : scopedUsedBoostTokens.filter((item) => item.duration === usedTokenDurationFilter);
      const filtered = usedTokenStatusFilter === "boosted"
        ? durationFiltered.filter((item) => item.boosted)
        : usedTokenStatusFilter === "issues"
          ? durationFiltered.filter(isBoostUsedTokenIssue)
          : durationFiltered;

      return filtered.filter((item) => [item.token, item.orderId, item.serverName, item.serverId].some((value) => value?.toLowerCase().includes(boostSearch.toLowerCase().trim()))).sort((left, right) => {
        const dateDifference = getTrackedTimestamp(right.resultAt ?? right.usedAt) - getTrackedTimestamp(left.resultAt ?? left.usedAt);
        return dateDifference || right.id.localeCompare(left.id);
      });
    },
    [scopedUsedBoostTokens, usedTokenDurationFilter, usedTokenStatusFilter, boostSearch]
  );
  const usedTokenPagination = paginate(filteredUsedBoostTokens, usedBoostTokenPage, usedBoostTokenPageSize);
  const visibleUsedBoostTokens = usedTokenPagination.items;
  const selectedUsedTokenIds = filteredUsedBoostTokens.filter((item) => selectedUsedBoostTokens[item.id]).map((item) => item.id);
  const dcordProxyDraftCount = useMemo(() => parseProxyDraft(dcordProxyDraft).length, [dcordProxyDraft]);
  const boostServiceOption = SERVICE_OPTIONS.find((option) => option.kind === "boosts");
  async function syncActiveOrders(sourceOrders: TrackedOrder[]) {
    const syncedOrders = [...sourceOrders];

    for (let start = 0; start < sourceOrders.length; start += ACTIVE_SYNC_BATCH_SIZE) {
      const batch = sourceOrders.slice(start, start + ACTIVE_SYNC_BATCH_SIZE);
      const results = await Promise.all(
        batch.map(async (order) => {
          if (!order.uniqid) return order;

          try {
            const status = await getOrderStatus(order.uniqid, order.provider);
            return mergeTrackedOrder(order, status);
          } catch {
            return order;
          }
        })
      );

      results.forEach((nextOrder, offset) => {
        syncedOrders[start + offset] = nextOrder;
      });

      if (start + ACTIVE_SYNC_BATCH_SIZE < sourceOrders.length) {
        await sleep(ACTIVE_SYNC_PAUSE_MS);
      }
    }

    return syncedOrders;
  }

  useEffect(() => {
    if (activeTab !== "manage") return;
    let active = true;
    void loadTrackedOrders()
      .then((savedOrders) => {
        if (active) setOrders(savedOrders);
      })
      .catch((error) => {
        if (active) notifyError(error instanceof Error ? error.message : "Saved orders could not be loaded.");
      });
    return () => {
      active = false;
    };
  }, [activeTab]);

  useEffect(() => {
    if (activeTab !== "stock" && activeTab !== "create") return;
    void refreshRotatingStock();
    const timer = window.setInterval(() => void refreshRotatingStock(), 30_000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);

  useEffect(() => {
    if (activeTab !== "manage" || !runningAutoLeaveOrderIds.length) return;
    let active = true;
    let requestRunning = false;
    const refreshAutoLeaveJobs = async () => {
      if (requestRunning) return;
      requestRunning = true;
      try {
        const updates = await Promise.all(runningAutoLeaveOrderIds.map(async (uniqid) => {
          try {
            return [uniqid, await getOrderStatus(uniqid, "community")] as const;
          } catch {
            return null;
          }
        }));
        if (!active) return;
        const updatesById = new Map(updates.filter((entry): entry is NonNullable<typeof entry> => entry !== null));
        setOrders((current) => current.map((order) => {
          const status = updatesById.get(order.uniqid);
          return status ? mergeTrackedOrder(order, status) : order;
        }));
      } finally {
        requestRunning = false;
      }
    };
    const timer = window.setInterval(() => void refreshAutoLeaveJobs(), 10_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [activeTab, runningAutoLeaveOrderKey]);

  useEffect(() => {
    if (!orderPendingDeletion && !orderPendingAutoLeave && !communityMemberPendingDeletion && !communityBulkDeleteOpen && !communityCategoryModalOpen && !communityCategoryPendingDeletion && !communityAccountCategory && !communityOnlinerMember && !communityOnlinerBulkMembers) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (orderPendingDeletion && !deletingTrackedOrder) setOrderPendingDeletion(null);
      if (orderPendingAutoLeave && autoLeavingOrderId === null) setOrderPendingAutoLeave(null);
      if (communityMemberPendingDeletion && removingCommunityUserId === null) setCommunityMemberPendingDeletion(null);
      if (communityBulkDeleteOpen && communityBulkAction === null) setCommunityBulkDeleteOpen(false);
      if (communityCategoryModalOpen && !savingCommunityCategory) resetCommunityCategoryDraft();
      if (communityCategoryPendingDeletion && !savingCommunityCategory) setCommunityCategoryPendingDeletion(null);
      if (communityAccountCategory && !addingCommunityAccount) closeCommunityAccountModal();
      if ((communityOnlinerMember || communityOnlinerBulkMembers) && communityOnlinerActionId === null && communityBulkAction !== "onliner_connect") closeCommunityOnlinerModal();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [orderPendingDeletion, orderPendingAutoLeave, communityMemberPendingDeletion, communityBulkDeleteOpen, communityCategoryModalOpen, communityCategoryPendingDeletion, communityAccountCategory, communityOnlinerMember, communityOnlinerBulkMembers, deletingTrackedOrder, autoLeavingOrderId, removingCommunityUserId, communityBulkAction, savingCommunityCategory, addingCommunityAccount, communityOnlinerActionId]);

  useEffect(() => {
    if (!showAddTokensModal) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !savingBoostStock) setShowAddTokensModal(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [showAddTokensModal, savingBoostStock]);

  useEffect(() => {
    if (!showOnlinerBulkModal) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !addingOnlinerBulk) setShowOnlinerBulkModal(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [showOnlinerBulkModal, addingOnlinerBulk]);

  useEffect(() => {
    if (!showAddOnlinerProxiesModal) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !addingOnlinerProxies) setShowAddOnlinerProxiesModal(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [showAddOnlinerProxiesModal, addingOnlinerProxies]);

  useEffect(() => {
    if (!editingOnlinerAccountId) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !savingOnlinerAccount) {
        onlinerCredentialRequestRef.current += 1;
        setEditingOnlinerAccountId(null);
        setOnlinerEditDraft(EMPTY_ONLINER_ACCOUNT_EDIT_DRAFT);
        setLoadingOnlinerCredentials(false);
        setShowOnlinerEditToken(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [editingOnlinerAccountId, savingOnlinerAccount]);

  useEffect(() => {
    void loadConnections();
    // The initial connection check runs once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function loadConnections() {
    try {
      const config = await getAdminConfig();
      setDcordConfigured(config.dcordConfigured);
      setSalta7Configured(config.salta7Configured === true);
      setBoostStock(config.boostStock);
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Connection could not be checked.");
    }
  }

  useEffect(() => {
    if (activeTab !== "settings") return;
    void loadCommunityConfiguration();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);

  useEffect(() => {
    if (activeTab !== "onliner") return;
    setOnlinerAccountPage(1);
    setOnlinerCountdownNow(Date.now());
    const countdownTimer = window.setInterval(() => setOnlinerCountdownNow(Date.now()), 1_000);
    return () => window.clearInterval(countdownTimer);
  }, [activeTab]);

  useEffect(() => {
    if (activeTab !== "onliner") return;
    let cancelled = false;
    setLoadingOnliner(true);
    setOnlinerConsoleView("all");
    void getDiscordOnlinerIssueLogs().then((entries) => {
      if (!cancelled) setOnlinerIssueLogs((current) => {
        const logsById = new Map([...entries, ...current].map((entry) => [entry.id, entry]));
        return [...logsById.values()].sort((left, right) => left.id - right.id).slice(-500);
      });
    }).catch(() => {});
    void getDiscordOnlinerProxies().then((result) => {
      if (cancelled) return;
      setOnlinerProxyDraft(result.proxies.join("\n"));
      setOnlinerProxyCount(result.count);
      setOnlinerAvailableProxyCount(result.availableCount);
      setOnlinerCoolingProxyCount(result.coolingDownCount);
      setOnlinerProxyDetails(result.details);
    }).catch((error) => {
      if (!cancelled) notifyError(error instanceof Error ? error.message : "Onliner proxies could not be loaded.");
    });
    void getDiscordOnliner().then((snapshot) => {
      if (cancelled) return;
      onlinerLogCursorRef.current = snapshot.logs.reduce((highest, entry) => Math.max(highest, entry.id), 0);
      setOnlinerSnapshot(snapshot);
      setOnlinerDraft({
        enabled: snapshot.enabled,
        statuses: snapshot.statuses,
        activityChances: snapshot.activityChances,
        randomizeEnabled: snapshot.randomizeEnabled,
        spotifyPlaylistId: snapshot.spotifyPlaylistId,
        youtubePlaylistId: snapshot.youtubePlaylistId,
        games: snapshot.games.join("\n"),
        music: snapshot.music.join("\n"),
        streamingUsers: snapshot.streamingUsers.join("\n"),
        streamingCategories: snapshot.streamingCategories.join("\n"),
        streamingTitles: snapshot.streamingTitles.join("\n"),
        watch: snapshot.watch.join("\n"),
        rotationMinMinutes: snapshot.rotationMinMinutes,
        rotationMaxMinutes: snapshot.rotationMaxMinutes,
        connectionDelaySeconds: snapshot.connectionDelaySeconds
      });
    }).catch((error) => {
      if (!cancelled) notifyError(error instanceof Error ? error.message : "Onliner status could not be loaded.");
    }).finally(() => {
      if (!cancelled) setLoadingOnliner(false);
    });
    const poll = window.setInterval(() => {
      void getDiscordOnliner().then((snapshot) => {
        if (!cancelled) setOnlinerSnapshot((current) => {
          if (!current?.logs?.length) return snapshot;
          const logsById = new Map([...snapshot.logs, ...current.logs].map((entry) => [entry.id, entry]));
          onlinerLogCursorRef.current = Math.max(onlinerLogCursorRef.current, ...logsById.keys());
          return { ...snapshot, logs: [...logsById.values()].sort((left, right) => left.id - right.id).slice(-100) };
        });
      }).catch(() => {});
      void getDiscordOnlinerProxies().then((result) => {
        if (!cancelled) {
          setOnlinerProxyCount(result.count);
          setOnlinerAvailableProxyCount(result.availableCount);
          setOnlinerCoolingProxyCount(result.coolingDownCount);
          setOnlinerProxyDetails(result.details);
        }
      }).catch(() => {});
    }, 3000);
    const mergeLiveLogs = (entries: DiscordOnlinerLogEntry[]) => {
      if (cancelled || !entries.length) return;
      const issueEntries = entries.filter((entry) => entry.level === "warn" || entry.level === "error");
      if (issueEntries.length) {
        setOnlinerIssueLogs((current) => {
          const logsById = new Map([...current, ...issueEntries].map((entry) => [entry.id, entry]));
          return [...logsById.values()].sort((left, right) => left.id - right.id).slice(-500);
        });
      }
      setOnlinerSnapshot((current) => {
        if (!current) return current;
        const logsById = new Map([...current.logs, ...entries].map((entry) => [entry.id, entry]));
        onlinerLogCursorRef.current = Math.max(onlinerLogCursorRef.current, ...entries.map((entry) => entry.id));
        return { ...current, logs: [...logsById.values()].sort((left, right) => left.id - right.id).slice(-100) };
      });
    };
    const logStream = new EventSource("/api/onliner/logs/stream", { withCredentials: true });
    logStream.onopen = () => setOnlinerLogTransport("live");
    logStream.onerror = () => setOnlinerLogTransport("polling");
    logStream.onmessage = (event) => {
      try {
        const entry = JSON.parse(event.data) as DiscordOnlinerLogEntry;
        if (!entry || typeof entry.id !== "number" || typeof entry.message !== "string") return;
        mergeLiveLogs([entry]);
      } catch {
        // Ignore malformed stream events and keep the status poll running.
      }
    };
    const logFallbackPoll = window.setInterval(() => {
      void getDiscordOnlinerLogs(onlinerLogCursorRef.current).then(mergeLiveLogs).catch(() => setOnlinerLogTransport("polling"));
    }, 1000);
    return () => {
      cancelled = true;
      window.clearInterval(poll);
      window.clearInterval(logFallbackPoll);
      logStream.close();
      setOnlinerLogTransport("connecting");
    };
  }, [activeTab]);

  useEffect(() => {
    if (activeTab !== "stock") return;
    setUsedBoostTokenPage(1);
    setCommunityMemberPage(1);
    void refreshBoostStockTokens();
    if (stockCategory === "boosts") void refreshDcordProxies();
    // Stock data is preloaded so switching tabs does not flash empty values.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);

  useEffect(() => {
    if (activeTab !== "stock" || stockCategory !== "offline") return;
    void refreshCommunityStatus(communityStockType);
    return () => {
      communityStatusAbortRef.current?.abort();
      communityStatusAbortRef.current = null;
      communityStatusRequestRef.current += 1;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, stockCategory, communityStockType]);

  useEffect(() => {
    setUsedBoostTokenPage(1);
    setSelectedUsedBoostTokens({});
  }, [stockView, usedTokenDurationFilter, usedTokenStatusFilter, boostSearch]);

  useEffect(() => {
    setCommunityMemberPage(1);
  }, [communityStockType]);

  useEffect(() => {
    if (activeTab === "stock" && stockCategory === "boosts") void refreshDcordProxies();
    // Dcord proxy list is only needed by the Boost Stock panel.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, stockCategory]);

  useEffect(() => {
    if (activeTab !== "stock" || stockCategory !== "offline") return;
    let cancelled = false;
    let polling = false;
    const controller = new AbortController();
    const refreshOnlinerStates = () => {
      if (polling) return;
      polling = true;
      void getCommunityStockOnlinerStates(controller.signal).then((snapshot) => {
        if (cancelled) return;
        const accountById = new Map(snapshot.accounts.map((account) => [account.id, account]));
        setCommunityStatus((current) => current ? {
          ...current,
          recent: current.recent.map((record) => {
            if (!record.onlinerAccountId) return record;
            const account = accountById.get(record.onlinerAccountId);
            return account ? {
              ...record,
              onlinerConnectionState: account.connectionState,
              onlinerLastError: account.lastError,
              onlinerRichPresenceEnabled: account.richPresenceEnabled
            } : record;
          })
        } : current);
      }).catch(() => {}).finally(() => { polling = false; });
    };
    refreshOnlinerStates();
    const timer = window.setInterval(refreshOnlinerStates, 3_000);
    return () => {
      cancelled = true;
      controller.abort();
      window.clearInterval(timer);
    };
  }, [activeTab, stockCategory]);

  function applyBoostStockSnapshot(snapshot: BoostTokenStockSnapshot, preserveSelection = false) {
    setBoostStock(snapshot.stock);
    setBoostTokenLists({
      oneMonthTokens: snapshot.oneMonthTokens,
      threeMonthTokens: snapshot.threeMonthTokens
    });
    setUsedBoostTokens(snapshot.usedTokens ?? []);
    if (!preserveSelection) {
      setSelectedBoostTokens({});
      setSelectedUsedBoostTokens({});
    }
  }

  async function refreshBoostStockTokens() {
    if (boostStockMutationInFlight.current) return;
    try {
      setLoadingBoostStock(true);
      applyBoostStockSnapshot(await getBoostStockTokens());
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Boost stock could not be loaded.");
    } finally {
      setLoadingBoostStock(false);
    }
  }

  async function refreshRotatingStock() {
    setRotatingLoading(true);
    try {
      setRotatingAccounts((await getRotatingBoostStock()).accounts);
      setRotatingError("");
    } catch (error) {
      setRotatingError(error instanceof Error ? error.message : "Rotating stock could not be loaded.");
    } finally { setRotatingLoading(false); }
  }

  useEffect(() => {
    if (activeTab !== "stock" || stockCategory !== "boosts" || stockView !== "active") return;
    const controller = new AbortController();
    let timer: number | undefined;
    async function poll() {
      let keepPolling = true;
      try {
        const { checks } = await getBoostStockTokenChecks(controller.signal);
        if (controller.signal.aborted) return;
        setBoostTokenChecks(new Map(checks.map(({ duration, token, check }) => [`${duration}:${token}`, check])));
        keepPolling = checks.some(({ check }) => isBoostTokenCheckPending(check));
      } catch {
        // Retry a failed status read without resubmitting the checks.
      } finally {
        if (!controller.signal.aborted) {
          setLoadingBoostChecks(false);
          if (keepPolling) timer = window.setTimeout(poll, 5000);
        }
      }
    }
    setLoadingBoostChecks(true);
    void poll();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [activeTab, stockCategory, stockView, boostTokenLists, boostCheckRevision]);

  async function refreshDcordProxies() {
    try {
      setLoadingDcordProxies(true);
      const result = await getDcordProxies();
      setDcordProxyDraft(result.proxies.join("\n"));
      setDcordProxyCount(result.count);
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Dcord proxy list could not be loaded.");
    } finally {
      setLoadingDcordProxies(false);
    }
  }

  useEffect(() => {
    if (!inviteConversionAvailable) return;
    const timeout = window.setTimeout(() => setInviteConversionAvailable(false), ORDER_INVITE_CONVERSION_END - Date.now());
    return () => window.clearTimeout(timeout);
  }, [inviteConversionAvailable]);

  useEffect(() => {
    if (activeTab !== "create" || !canConvertBoostInvite || !isOrderTargetCommitted || convertedBoostServerId
      || isGuildId(orderInvite) || !extractDiscordInviteCode(orderInvite)) return;

    let active = true;
    setBoostInviteConversionError(null);
    const timeout = window.setTimeout(async () => {
      try {
        const resolution = await resolveDiscordGuildInfo(orderInvite, { fresh: true, joinMethod: "create_invite", includeGuildChecks: true });
        if (active && isGuildId(resolution.guildId)) setResolvedOrderInvite({ invite: orderInvite, resolution });
      } catch (error) {
        if (active) setBoostInviteConversionError({
          invite: orderInvite,
          message: error instanceof Error ? error.message : "Could not convert the Discord invite."
        });
      }
    }, 350);
    return () => {
      active = false;
      window.clearTimeout(timeout);
    };
  }, [activeTab, canConvertBoostInvite, convertedBoostServerId, isOrderTargetCommitted, orderInvite]);

  useEffect(() => {
    if (activeTab !== "create") return;

    const requestId = ++availabilityRequestRef.current;

    if (!orderInvite || !canCheckOrderAvailability
      || (selectedIsBoost && form.boostStockPool === "rotating" && !isValidRotatingDurationDays(Number(form.rotatingDurationDays)))) {
      setAvailability("");
      setAvailabilityMaximum(null);
      setCommunityAvailability({});
      setCheckingAvailability(false);
      return;
    }

    setCheckingAvailability(true);
    setAvailability("");
    setAvailabilityMaximum(null);
    const handle = window.setTimeout(() => {
      void refreshAvailability(requestId);
    }, 350);

    return () => {
      window.clearTimeout(handle);
      if (availabilityRequestRef.current === requestId) availabilityRequestRef.current += 1;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, form.service, form.serverId, form.duration, form.boostStockPool, form.rotatingDurationDays, form.boostProvider, form.communityCategoryId, form.communityMultiCategory, form.communityCategoryAmounts, effectiveCommunityJoinMethod, form.directJoinProvider, canConvertOrderInvite, canCheckOrderAvailability]);

  useEffect(() => {
    if (activeTab === "create" && selectedIsBoost) void refreshDcordProxies();
    // Proxy stock count is loaded when Boosts is selected.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, selectedIsBoost]);

  useEffect(() => {
    if (activeTab !== "create") return;
    const requestId = ++communityStatusRequestRef.current;
    setLoadingCommunityStatus(true);
    const controller = new AbortController();
    void getCommunityCreateStatus(controller.signal)
      .then((nextStatus) => {
        if (requestId !== communityStatusRequestRef.current) return;
        setCommunityStatus((current) => ({ ...nextStatus, bot: current?.bot, guild: current?.guild, activeCategoryId: current?.activeCategoryId ?? null, recent: current?.recent ?? [] }));
      })
      .catch((error) => {
        if (requestId === communityStatusRequestRef.current) notifyError(error instanceof Error ? error.message : "Members categories could not be loaded.");
      })
      .finally(() => {
        if (requestId === communityStatusRequestRef.current) setLoadingCommunityStatus(false);
      });
    return () => { controller.abort(); if (requestId === communityStatusRequestRef.current) communityStatusRequestRef.current += 1; };
  }, [activeTab]);

  useEffect(() => {
    const categories = communityStatus?.stockCategories ?? [];
    if (!categories.length) return;
    if (!categories.some((category) => category.id === communityStockType)) setCommunityStockType(categories[0].id);
    if (!form.communityMultiCategory) {
      if (!categories.some((category) => category.id === form.communityCategoryId)) {
        setForm((current) => ({ ...current, communityCategoryId: categories[0].id }));
      }
      return;
    }
    const validAllocations = Object.entries(form.communityCategoryAmounts).filter(([categoryId, amount]) =>
      Number(amount) > 0 && categories.some((category) => category.id === categoryId)
    );
    if (!validAllocations.length) {
      setForm((current) => ({
        ...current,
        communityCategoryId: categories[0].id,
        communityCategoryAmounts: { [categories[0].id]: Math.max(1, Math.min(current.amount, categories[0].summary.ready || 1)) }
      }));
    } else if (validAllocations.length !== Object.keys(form.communityCategoryAmounts).length) {
      const nextAmounts = Object.fromEntries(validAllocations);
      setForm((current) => ({
        ...current,
        communityCategoryId: validAllocations[0][0],
        communityCategoryAmounts: nextAmounts,
        amount: validAllocations.reduce((total, [, amount]) => total + Number(amount), 0)
      }));
    }
  }, [communityStatus?.stockCategories, communityStockType, form.communityCategoryId, form.communityMultiCategory, form.communityCategoryAmounts]);

  useEffect(() => {
    setSelectedCommunityMemberIds([]);
  }, [communityStockType]);

  useEffect(() => {
    const targets = (communityStatus?.stockCategories ?? []).filter((category) => category.id !== communityStockType);
    if (!targets.some((category) => category.id === communityTransferCategoryId)) {
      setCommunityTransferCategoryId(targets[0]?.id ?? "");
    }
  }, [communityStatus?.stockCategories, communityStockType, communityTransferCategoryId]);

  useEffect(() => {
    if (!communityStatus?.syncing) return;
    let cancelled = false;
    let pollHandle: number | null = null;

    const pollCommunitySync = async () => {
      // A category save/delete invalidates every in-flight status response.
      // Without this token, an older poll could redraw the previous name,
      // colour, or period setting after the save has completed.
      const requestId = ++communityStatusRequestRef.current;
      try {
        const nextStatus = await getCommunityAdminStatus(communityStockType);
        if (cancelled || requestId !== communityStatusRequestRef.current) return;
        setCommunityStatus(nextStatus);
        setCommunityMembersCategory(nextStatus.activeCategoryId ?? null);
        if (nextStatus.activeCategoryId) setCommunityStockType(nextStatus.activeCategoryId);
        if (nextStatus.syncing) {
          pollHandle = window.setTimeout(() => void pollCommunitySync(), 1500);
          return;
        }
        const summary = nextStatus.syncProgress;
        if (summary?.error) notifyError(summary.error);
        else if (summary) notifySuccess(`${summary.checked} members checked${summary.reactivated ? `, ${summary.reactivated} reactivated` : ""}${summary.inactive ? `, ${summary.inactive} marked inactive` : ""}${summary.errors ? `, ${summary.errors} temporarily skipped` : ""}.`);
      } catch {
        if (!cancelled) pollHandle = window.setTimeout(() => void pollCommunitySync(), 3000);
      }
    };

    pollHandle = window.setTimeout(() => void pollCommunitySync(), 1500);
    return () => {
      cancelled = true;
      if (pollHandle !== null) window.clearTimeout(pollHandle);
    };
  }, [communityStatus?.syncing, communityStockType]);

  async function refreshCommunityStatus(categoryId = communityStockType) {
    communityStatusAbortRef.current?.abort();
    const controller = new AbortController();
    communityStatusAbortRef.current = controller;
    let timedOut = false;
    const timeout = window.setTimeout(() => {
      timedOut = true;
      controller.abort(new Error("Members Stock request timed out. Please retry."));
    }, 20_000);
    const requestId = ++communityStatusRequestRef.current;
    try {
      setCommunityStatusError("");
      setLoadingCommunityStatus(true);
      const nextStatus = await getCommunityAdminStatus(categoryId, controller.signal);
      if (requestId === communityStatusRequestRef.current) {
        setCommunityStatus(nextStatus);
        setCommunityMembersCategory(nextStatus.activeCategoryId ?? null);
        if (nextStatus.activeCategoryId) setCommunityStockType(nextStatus.activeCategoryId);
        setCommunityAccessTokens({});
      }
    } catch (error) {
      if (requestId === communityStatusRequestRef.current && (!controller.signal.aborted || timedOut)) {
        const message = error instanceof Error ? error.message : "Members Stock could not be loaded.";
        setCommunityStatusError(message);
        notifyError(message);
      }
    } finally {
      window.clearTimeout(timeout);
      if (communityStatusAbortRef.current === controller) {
        communityStatusAbortRef.current = null;
        setLoadingCommunityStatus(false);
      }
    }
  }

  async function refreshCommunityStock() {
    const requestId = ++communityStatusRequestRef.current;
    try {
      setLoadingCommunityStatus(true);
      const started = await syncCommunityAuthorizations(communityStockType);
      if (requestId !== communityStatusRequestRef.current) return;
      if (started.started) notifySuccess(`${communityVisibleCategory?.name ?? "Selected category"} refresh started.`);
      const nextStatus = await getCommunityAdminStatus(communityStockType);
      if (requestId !== communityStatusRequestRef.current) return;
      setCommunityStatus(nextStatus);
      setCommunityMembersCategory(nextStatus.activeCategoryId ?? null);
      if (nextStatus.activeCategoryId) setCommunityStockType(nextStatus.activeCategoryId);
      setCommunityAccessTokens({});
    } catch (error) {
      if (requestId === communityStatusRequestRef.current) notifyError(error instanceof Error ? error.message : "Members Stock could not be refreshed.");
    } finally {
      if (requestId === communityStatusRequestRef.current) setLoadingCommunityStatus(false);
    }
  }

  async function removeConnectedCommunityUser(record: CommunityAdminStatus["recent"][number]) {
    try {
      setRemovingCommunityUserId(record.id);
      await removeCommunityAuthorization(record.id);
      await refreshCommunityStatus();
      setSelectedCommunityMemberIds((current) => current.filter((id) => id !== record.id));
      setCommunityMemberPendingDeletion(null);
      notifySuccess(`${record.username} disconnected and removed from Members Stock.`);
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Connected user could not be removed.");
    } finally {
      setRemovingCommunityUserId(null);
    }
  }

  async function toggleCommunityAccessToken(record: CommunityAdminStatus["recent"][number]) {
    if (communityAccessTokens[record.id]) {
      setCommunityAccessTokens((current) => {
        const next = { ...current };
        delete next[record.id];
        return next;
      });
      return;
    }
    try {
      setLoadingCommunityAccessTokenId(record.id);
      const token = await getCommunityMemberAccessToken(record.id);
      setCommunityAccessTokens((current) => ({ ...current, [record.id]: token }));
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Access token could not be loaded.");
    } finally {
      setLoadingCommunityAccessTokenId(null);
    }
  }

  async function copyCommunityAccessToken(record: CommunityAdminStatus["recent"][number]) {
    const token = communityAccessTokens[record.id]?.accessToken;
    if (!token) return;
    try {
      await navigator.clipboard.writeText(token);
      notifySuccess(`${record.username} access token copied.`);
    } catch {
      notifyError("Access token could not be copied.");
    }
  }

  async function toggleCommunityAccountToken(record: CommunityAdminStatus["recent"][number]) {
    if (communityAccountTokens[record.id]) {
      setCommunityAccountTokens((current) => {
        const next = { ...current };
        delete next[record.id];
        return next;
      });
      return;
    }
    try {
      setLoadingCommunityAccountTokenId(record.id);
      const result = await getCommunityMemberAccountToken(record.id);
      setCommunityAccountTokens((current) => ({ ...current, [record.id]: result.accountToken }));
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "User token could not be loaded.");
    } finally {
      setLoadingCommunityAccountTokenId(null);
    }
  }

  async function copyCommunityAccountToken(record: CommunityAdminStatus["recent"][number]) {
    const token = communityAccountTokens[record.id];
    if (!token) return;
    try {
      await navigator.clipboard.writeText(token);
      notifySuccess(`${record.username} user token copied.`);
    } catch {
      notifyError("User token could not be copied.");
    }
  }

  async function reorderSelectedCommunityMembers(direction: "top" | "up" | "down" | "bottom") {
    if (!selectedCommunityMemberIds.length || communityBulkAction) return;
    try {
      setCommunityBulkAction(direction);
      await reorderCommunityAuthorizations(selectedCommunityMemberIds, communityStockType, direction);
      await refreshCommunityStatus();
      notifySuccess(`${selectedCommunityMemberIds.length} member${selectedCommunityMemberIds.length === 1 ? "" : "s"} moved ${direction}.`);
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Member priority could not be updated.");
    } finally {
      setCommunityBulkAction(null);
    }
  }

  async function removeSelectedCommunityMembers() {
    if (!selectedCommunityMemberIds.length || communityBulkAction) return;
    try {
      setCommunityBulkAction("delete");
      const result = await removeCommunityAuthorizations(selectedCommunityMemberIds);
      await refreshCommunityStatus();
      setSelectedCommunityMemberIds([]);
      setCommunityBulkDeleteOpen(false);
      notifySuccess(`${result.removed} member${result.removed === 1 ? "" : "s"} removed${result.skippedReserved ? `; ${result.skippedReserved} reserved member${result.skippedReserved === 1 ? " was" : "s were"} kept` : ""}.`);
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Selected members could not be removed.");
    } finally {
      setCommunityBulkAction(null);
    }
  }

  async function transferSelectedCommunityMembers() {
    if (!selectedCommunityMemberIds.length || !communityTransferCategoryId || communityBulkAction) return;
    const target = communityCategories.find((category) => category.id === communityTransferCategoryId);
    try {
      setCommunityBulkAction("transfer");
      const result = await transferCommunityAuthorizations(selectedCommunityMemberIds, communityStockType, communityTransferCategoryId);
      await refreshCommunityStatus();
      setSelectedCommunityMemberIds([]);
      notifySuccess(`${result.moved} member${result.moved === 1 ? "" : "s"} moved to ${target?.name ?? "the selected category"}${result.skippedReserved ? `; ${result.skippedReserved} reserved member${result.skippedReserved === 1 ? " was" : "s were"} kept` : ""}.`);
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Selected members could not be transferred.");
    } finally {
      setCommunityBulkAction(null);
    }
  }

  async function exportSelectedCommunityTokens(tokenType: "access" | "account") {
    if (!selectedCommunityMemberIds.length || exportingCommunityTokens) return;
    try {
      setExportingCommunityTokens(tokenType);
      const result = await downloadCommunityMemberTokens(selectedCommunityMemberIds, tokenType);
      const url = URL.createObjectURL(result.blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `members-${tokenType === "account" ? "user" : "access"}-tokens-${new Date().toISOString().slice(0, 10)}.txt`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      notifySuccess(`${result.count} ${tokenType === "account" ? "user" : "access"} token${result.count === 1 ? "" : "s"} downloaded${result.skipped ? `; ${result.skipped} member${result.skipped === 1 ? " was" : "s were"} skipped` : ""}.`);
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Selected tokens could not be downloaded.");
    } finally {
      setExportingCommunityTokens(null);
    }
  }

  async function handleSaveOnliner(event: FormEvent) {
    event.preventDefault();
    try {
      setSavingOnliner(true);
      const snapshot = await saveDiscordOnliner({
        enabled: onlinerDraft.enabled,
        statuses: onlinerDraft.statuses,
        activityChances: onlinerDraft.activityChances,
        randomizeEnabled: onlinerDraft.randomizeEnabled,
        spotifyPlaylistId: onlinerDraft.spotifyPlaylistId.trim(),
        youtubePlaylistId: onlinerDraft.youtubePlaylistId.trim(),
        games: parseOnlinerBulkLines(onlinerDraft.games),
        music: parseOnlinerBulkLines(onlinerDraft.music),
        streamingUsers: parseOnlinerBulkLines(onlinerDraft.streamingUsers),
        streamingCategories: parseOnlinerBulkLines(onlinerDraft.streamingCategories),
        streamingTitles: parseOnlinerBulkLines(onlinerDraft.streamingTitles),
        watch: parseOnlinerBulkLines(onlinerDraft.watch),
        rotationMinMinutes: Math.min(60, Math.max(30, Number(onlinerDraft.rotationMinMinutes) || 30)),
        rotationMaxMinutes: Math.min(60, Math.max(30, Number(onlinerDraft.rotationMinMinutes) || 30, Number(onlinerDraft.rotationMaxMinutes) || 60)),
        connectionDelaySeconds: Math.min(300, Math.max(1, Number(onlinerDraft.connectionDelaySeconds) || 3))
      });
      setOnlinerSnapshot(snapshot);
      notifySuccess(!snapshot.enabled
        ? "Onliner saved in disabled state."
        : snapshot.applyResult?.connectionsRestarted
          ? "Onliner enabled and bot connections started."
          : snapshot.applyResult?.changed === false
            ? "No settings changed; existing Gateway connections were kept."
            : snapshot.applyResult?.presenceUpdated
              ? "Settings saved and presence updated without reconnecting bots."
              : "Settings saved; existing Gateway connections were kept.");
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Onliner settings could not be saved.");
    } finally {
      setSavingOnliner(false);
    }
  }

  async function handleAddOnlinerAccount() {
    const botToken = onlinerAccountDraft.botToken.trim();
    if (!botToken) {
      notifyError("Enter the Discord bot token.");
      return;
    }
    try {
      setAddingOnlinerAccount(true);
      const snapshot = await addDiscordOnlinerAccount({ botToken, richPresenceEnabled: onlinerAccountDraft.richPresenceEnabled });
      setOnlinerSnapshot(snapshot);
      setOnlinerAccountDraft(EMPTY_ONLINER_ACCOUNT_DRAFT);
      notifySuccess("Bot profile added; the Onliner worker will connect it.");
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Bot profile could not be added.");
    } finally {
      setAddingOnlinerAccount(false);
    }
  }

  async function handleAddOnlinerAccountsBulk(event: FormEvent) {
    event.preventDefault();
    const botTokens = parseOnlinerBulkTokenLines(onlinerBulkTokenDraft);
    if (!botTokens.length) {
      notifyError("Paste at least one bot token.");
      return;
    }
    const accounts = botTokens.map((botToken, index) => ({ botToken, richPresenceEnabled: onlinerBulkRichPresenceEnabled, lineNumber: index + 1 }));
    try {
      setAddingOnlinerBulk(true);
      const snapshot = await addDiscordOnlinerAccountsBulk(accounts);
      setOnlinerSnapshot(snapshot);
      setOnlinerBulkTokenDraft("");
      setOnlinerBulkRichPresenceEnabled(true);
      setShowOnlinerBulkModal(false);
      notifySuccess(`${accounts.length} bot profile${accounts.length === 1 ? "" : "s"} added; the Onliner worker will connect them.`);
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Bot profiles could not be added.");
    } finally {
      setAddingOnlinerBulk(false);
    }
  }

  function closeOnlinerAccountEditor() {
    if (savingOnlinerAccount) return;
    onlinerCredentialRequestRef.current += 1;
    setEditingOnlinerAccountId(null);
    setOnlinerEditDraft(EMPTY_ONLINER_ACCOUNT_EDIT_DRAFT);
    setLoadingOnlinerCredentials(false);
    setShowOnlinerEditToken(false);
  }

  async function handleOpenOnlinerAccountEditor(accountId: string) {
    const requestId = onlinerCredentialRequestRef.current + 1;
    onlinerCredentialRequestRef.current = requestId;
    try {
      setEditingOnlinerAccountId(accountId);
      setOnlinerEditDraft(EMPTY_ONLINER_ACCOUNT_EDIT_DRAFT);
      setShowOnlinerEditToken(false);
      setLoadingOnlinerCredentials(true);
      const credentials = await getDiscordOnlinerAccountCredentials(accountId);
      if (requestId !== onlinerCredentialRequestRef.current) return;
      setOnlinerEditDraft({
        botToken: credentials.botToken,
        proxyUrl: credentials.proxyUrl,
        richPresenceEnabled: credentials.richPresenceEnabled
      });
    } catch (error) {
      if (requestId !== onlinerCredentialRequestRef.current) return;
      setEditingOnlinerAccountId(null);
      notifyError(error instanceof Error ? error.message : "Bot profile credentials could not be loaded.");
    } finally {
      if (requestId === onlinerCredentialRequestRef.current) setLoadingOnlinerCredentials(false);
    }
  }

  async function handleUpdateOnlinerAccount(event: FormEvent) {
    event.preventDefault();
    if (!editingOnlinerAccountId) return;
    const botToken = onlinerEditDraft.botToken.trim();
    if (!botToken) {
      notifyError("The bot token is required.");
      return;
    }
    try {
      setSavingOnlinerAccount(true);
      const snapshot = await updateDiscordOnlinerAccount(editingOnlinerAccountId, {
        botToken,
        richPresenceEnabled: onlinerEditDraft.richPresenceEnabled
      });
      onlinerCredentialRequestRef.current += 1;
      setOnlinerSnapshot(snapshot);
      setEditingOnlinerAccountId(null);
      setOnlinerEditDraft(EMPTY_ONLINER_ACCOUNT_EDIT_DRAFT);
      setShowOnlinerEditToken(false);
      notifySuccess("Bot profile saved; the worker restarts only this bot if its credentials changed.");
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Bot profile could not be updated.");
    } finally {
      setSavingOnlinerAccount(false);
    }
  }

  async function handleSaveOnlinerProxies() {
    try {
      setSavingOnlinerProxies(true);
      const result = await saveDiscordOnlinerProxies(parseProxyDraft(normalizeOnlinerProxyImportDraft(onlinerProxyDraft)));
      setOnlinerProxyDraft(result.proxies.join("\n"));
      setOnlinerProxyCount(result.count);
      setOnlinerAvailableProxyCount(result.availableCount);
      setOnlinerCoolingProxyCount(result.coolingDownCount);
      setOnlinerProxyDetails(result.details);
      setOnlinerSnapshot(await getDiscordOnliner());
      notifySuccess(`${result.count} Onliner prox${result.count === 1 ? "y" : "ies"} saved and assigned automatically.`);
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Onliner proxies could not be saved.");
    } finally {
      setSavingOnlinerProxies(false);
    }
  }

  async function handleAddOnlinerProxies(event: FormEvent) {
    event.preventDefault();
    const proxies = parseProxyDraft(normalizeOnlinerProxyImportDraft(onlinerProxyAddDraft));
    if (!proxies.length) return;
    try {
      setAddingOnlinerProxies(true);
      const result = await addDiscordOnlinerProxies(proxies);
      setOnlinerProxyDraft(result.proxies.join("\n"));
      setOnlinerProxyCount(result.count);
      setOnlinerAvailableProxyCount(result.availableCount);
      setOnlinerCoolingProxyCount(result.coolingDownCount);
      setOnlinerProxyDetails(result.details);
      setOnlinerProxyAddDraft("");
      setShowAddOnlinerProxiesModal(false);
      notifySuccess(result.addedCount
        ? `${result.addedCount} prox${result.addedCount === 1 ? "y" : "ies"} added without changing active connections${result.duplicateCount ? `; ${result.duplicateCount} duplicate${result.duplicateCount === 1 ? " was" : "s were"} skipped` : ""}.`
        : "All entered proxies were already saved. Active connections were not changed.");
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Onliner proxies could not be added.");
    } finally {
      setAddingOnlinerProxies(false);
    }
  }

  async function handleRemoveOnlinerProxy(proxy: string) {
    try {
      setRemovingOnlinerProxy(proxy);
      const result = await removeDiscordOnlinerProxy(proxy);
      setOnlinerProxyDraft(result.proxies.join("\n"));
      setOnlinerProxyCount(result.count);
      setOnlinerAvailableProxyCount(result.availableCount);
      setOnlinerCoolingProxyCount(result.coolingDownCount);
      setOnlinerProxyDetails(result.details);
      if (result.reassignedAccounts) setOnlinerSnapshot(await getDiscordOnliner());
      notifySuccess(result.reassignedAccounts
        ? `Proxy removed; only its ${result.reassignedAccounts} assigned account${result.reassignedAccounts === 1 ? " was" : "s were"} moved and reconnected.`
        : "Proxy removed. No active connections were changed.");
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Onliner proxy could not be removed.");
    } finally {
      setRemovingOnlinerProxy(null);
    }
  }

  async function handleRemoveOnlinerAccount(accountId: string) {
    if (onlinerBulkInFlightRef.current) return;
    try {
      setRemovingOnlinerAccountId(accountId);
      setOnlinerSnapshot(await removeDiscordOnlinerAccount(accountId));
      notifySuccess("Bot profile removed.");
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Bot profile could not be removed.");
    } finally {
      setRemovingOnlinerAccountId(null);
    }
  }

  async function handleReconnectOnlinerAccount(accountId: string) {
    if (onlinerBulkInFlightRef.current) return;
    try {
      setReconnectingOnlinerAccountId(accountId);
      setOnlinerSnapshot(await reconnectDiscordOnlinerAccount(accountId));
      notifySuccess("Bot Gateway connection is restarting.");
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Bot Gateway connection could not be restarted.");
    } finally {
      setReconnectingOnlinerAccountId(null);
    }
  }

  async function handleRotateOnlinerProxy(accountId: string) {
    if (onlinerBulkInFlightRef.current) return;
    try {
      setChangingOnlinerProxyId(accountId);
      setOnlinerSnapshot(await rotateDiscordOnlinerAccountProxy(accountId));
      const proxies = await getDiscordOnlinerProxies();
      setOnlinerAvailableProxyCount(proxies.availableCount);
      setOnlinerCoolingProxyCount(proxies.coolingDownCount);
      setOnlinerProxyDetails(proxies.details);
      notifySuccess("A healthier proxy was assigned and this Gateway connection is restarting.");
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Another proxy could not be assigned.");
    } finally {
      setChangingOnlinerProxyId(null);
    }
  }

  async function handleOnlinerBulkAction(action: "reconnect" | "rotate-proxy" | "remove", ids = selectedOnlinerAccountIds) {
    if (onlinerBulkInFlightRef.current || !ids.length || removingOnlinerAccountId || reconnectingOnlinerAccountId || changingOnlinerProxyId || savingOnlinerAccount || onlinerControlAction) return;
    onlinerBulkInFlightRef.current = true;
    setOnlinerBulkAction(action);
    try {
      const result = await bulkDiscordOnlinerAccounts(action, ids);
      setOnlinerSnapshot(result.snapshot);
      setSelectedOnlinerAccountIds(result.failures.map((failure) => failure.accountId));
      setOnlinerAccountsPendingRemoval([]);
      if (result.failures.length) notifyError(`${result.succeededIds.length} processed; ${result.failures.length} failed. ${result.failures[0].message}`);
      else notifySuccess(`${result.succeededIds.length} bots ${action === "remove" ? "removed" : action === "reconnect" ? "queued for reconnect" : "assigned another proxy"}.`);
      if (action !== "reconnect") {
        const proxies = await getDiscordOnlinerProxies();
        setOnlinerAvailableProxyCount(proxies.availableCount);
        setOnlinerCoolingProxyCount(proxies.coolingDownCount);
        setOnlinerProxyDetails(proxies.details);
      }
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Bulk bot action failed.");
    } finally {
      onlinerBulkInFlightRef.current = false;
      setOnlinerBulkAction(null);
    }
  }

  async function handleOnlinerControl(action: "start" | "reconnect" | "connect_all" | "continue" | "pause" | "stop") {
    if (onlinerBulkInFlightRef.current) return;
    try {
      setOnlinerControlAction(action);
      const snapshot = action === "start"
        ? await reconnectDiscordOnliner()
        : action === "connect_all"
          ? await connectAllDiscordOnlinerAccountsNow()
        : action === "continue" || action === "reconnect"
          ? await continueDiscordOnlinerConnections()
          : action === "pause"
            ? await pauseDiscordOnlinerConnections()
            : await stopDiscordOnlinerConnections();
      setOnlinerSnapshot(snapshot);
      notifySuccess(action === "start"
        ? "Gateway connection process started from the beginning."
        : action === "connect_all"
          ? "All disconnected bot profiles are connecting at once. Connected bots were left online."
        : action === "reconnect"
          ? "Disconnected Gateway connections are restarting. Connected bots were left online."
          : action === "continue"
          ? "Gateway connection process continued with the remaining bots."
          : action === "pause"
          ? "New Gateway connections paused; connected bots were kept online."
          : "All Gateway connections stopped.");
    } catch (error) {
      notifyError(error instanceof Error ? error.message : `Onliner could not ${action} connections.`);
    } finally {
      setOnlinerControlAction(null);
    }
  }

  async function handleClearOnliner() {
    try {
      setSavingOnliner(true);
      const snapshot = await clearDiscordOnliner();
      setOnlinerSnapshot(snapshot);
      setOnlinerDraft(EMPTY_ONLINER_DRAFT);
      setOnlinerAccountDraft(EMPTY_ONLINER_ACCOUNT_DRAFT);
      notifySuccess("All Onliner bot profiles and settings removed.");
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Onliner settings could not be removed.");
    } finally {
      setSavingOnliner(false);
    }
  }

  async function handleClearOnlinerLogs() {
    try {
      await clearDiscordOnlinerLogs();
      onlinerLogCursorRef.current = 0;
      setOnlinerIssueLogs([]);
      setOnlinerSnapshot((current) => current ? { ...current, logs: [] } : current);
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Onliner console could not be cleared.");
    }
  }

  async function loadCommunityConfiguration() {
    setSettingsLoading(true);
    setSettingsError("");
    try {
      const config = await getCommunityConfig();
      setCommunityConfig(config);
      setCommunityConfigDraft({
        clientId: config.clientId,
        clientSecret: "",
        botToken: "",
        guildId: config.guildId
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Members bot settings could not be loaded.";
      setSettingsError(message);
      notifyError(message);
    } finally {
      setSettingsLoading(false);
    }
  }

  async function refreshSettingsConnections() {
    setSettingsLoading(true);
    setSettingsError("");
    try {
      const [admin, config] = await Promise.all([getAdminConfig(), getCommunityConfig()]);
      setDcordConfigured(admin.dcordConfigured);
      setSalta7Configured(admin.salta7Configured === true);
      setBoostStock(admin.boostStock);
      setCommunityConfig(config);
      if (!communityConfig) setCommunityConfigDraft((current) => ({ ...current, clientId: current.clientId || config.clientId, guildId: current.guildId || config.guildId }));
    } catch (error) {
      const message = error instanceof Error ? error.message : "Connection status could not be refreshed.";
      setSettingsError(message);
    } finally { setSettingsLoading(false); }
  }

  async function handleSaveCommunityConfig(event: FormEvent) {
    event.preventDefault();
    try {
      setSavingCommunityConfig(true);
      const config = await saveCommunityConfig(communityConfigDraft);
      setCommunityConfig(config);
      setCommunityConfigDraft({ clientId: config.clientId, guildId: config.guildId, clientSecret: "", botToken: "" });
      setShowCommunityGuildManager(false);
      setCommunityGuilds([]);
      setSelectedCommunityGuildIds({});
      await refreshCommunityStatus();
      notifySuccess(`${config.guildName ?? "Members bot"} verified and saved securely.`);
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Members bot settings could not be saved.");
    } finally {
      setSavingCommunityConfig(false);
    }
  }

  async function handleClearCommunityConfig() {
    try {
      setSavingCommunityConfig(true);
      await clearCommunityConfig();
      setShowCommunityGuildManager(false);
      setCommunityGuilds([]);
      setSelectedCommunityGuildIds({});
      await loadCommunityConfiguration();
      communityStatusRequestRef.current += 1;
      setCommunityStatus(null);
      setCommunityMembersCategory(null);
      setLoadingCommunityStatus(false);
      notifySuccess("Saved Members bot settings removed.");
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Members bot settings could not be removed.");
    } finally {
      setSavingCommunityConfig(false);
    }
  }

  async function loadCommunityGuildList() {
    setCommunityGuildsError("");
    try {
      setLoadingCommunityGuilds(true);
      const result = await getCommunityBotGuilds();
      setCommunityGuilds(result.guilds);
      setSelectedCommunityGuildIds((current) => Object.fromEntries(result.guilds.filter((guild) => current[guild.id]).map((guild) => [guild.id, true])));
    } catch (error) {
      const message = error instanceof Error ? error.message : "The Members bot server list could not be loaded.";
      setCommunityGuildsError(message);
      notifyError(message);
    } finally {
      setLoadingCommunityGuilds(false);
    }
  }

  async function toggleCommunityGuildManager() {
    const opening = !showCommunityGuildManager;
    setShowCommunityGuildManager(opening);
    if (opening) await loadCommunityGuildList();
  }

  function handleLeaveSelectedCommunityGuilds() {
    const selectedGuilds = communityGuilds.filter((guild) => selectedCommunityGuildIds[guild.id]);
    if (leavingCommunityGuilds || !selectedGuilds.length) return;
    setCommunityGuildsPendingLeave(selectedGuilds);
  }

  async function confirmLeaveSelectedCommunityGuilds() {
    const guildIds = communityGuildsPendingLeave.map((guild) => guild.id);
    if (leavingCommunityGuilds || !guildIds.length) return;
    try {
      setLeavingCommunityGuilds(true);
      setCommunityGuildLeaveProgress({ active: true, total: guildIds.length, completed: 0, currentGuilds: [], startedAt: new Date().toISOString(), finishedAt: null });
      let progressPollingActive = true;
      const progressTimer = window.setInterval(() => {
        void getCommunityGuildLeaveProgress().then((progress) => {
          if (!progressPollingActive || !progress.active) return;
          setCommunityGuildLeaveProgress((current) => ({
            ...progress,
            total: Math.max(current?.total ?? 0, progress.total),
            completed: Math.max(current?.completed ?? 0, progress.completed)
          }));
        }).catch(() => {});
      }, 400);
      let result;
      try {
        result = await leaveCommunityBotGuilds(guildIds);
        const finalProgress = await getCommunityGuildLeaveProgress().catch(() => null);
        if (finalProgress) setCommunityGuildLeaveProgress(finalProgress);
      } finally {
        progressPollingActive = false;
        window.clearInterval(progressTimer);
      }
      setCommunityGuildsPendingLeave([]);
      setSelectedCommunityGuildIds({});
      const removedGuildIds = new Set([...result.leftGuildIds, ...result.alreadyLeftGuildIds]);
      setCommunityGuilds((current) => current.filter((guild) => !removedGuildIds.has(guild.id)));
      setCommunityConfig((current) => current ? {
        ...current,
        activeGuildCount: current.activeGuildCount === null
          ? Math.max(0, communityGuilds.length - removedGuildIds.size)
          : Math.max(0, current.activeGuildCount - removedGuildIds.size),
        activeGuildCountExact: true
      } : current);
      notifySuccess(`${result.left} server${result.left === 1 ? "" : "s"} left${result.failed ? `; ${result.failed} failed` : ""}.`);
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "The Members bot could not leave its servers.");
    } finally {
      setLeavingCommunityGuilds(false);
    }
  }

  function beginEditingCommunityCategory(category: CommunityStockCategory) {
    setEditingCommunityCategoryId(category.id);
    setCommunityCategoryDraft({
      name: category.name,
      joinMethods: category.joinMethods?.length ? category.joinMethods : ["create_invite", "experimental_join", "directly"],
      isPeriodic: category.isPeriodic,
      checkReplacementEnabled: category.checkReplacementEnabled,
      reactionUseEnabled: category.reactionUseEnabled,
      publicLeaveAllEnabled: category.publicLeaveAllEnabled === true,
      iconName: category.iconName || (category.isPeriodic ? "Timer" : "Users"),
      colorKey: category.colorKey || "violet"
    });
    setCommunityCategoryModalOpen(true);
  }

  function beginCreatingCommunityCategory() {
    setEditingCommunityCategoryId(null);
    setCommunityCategoryDraft({ name: "", joinMethods: ["create_invite", "experimental_join", "directly"], isPeriodic: false, checkReplacementEnabled: true, reactionUseEnabled: false, publicLeaveAllEnabled: false, iconName: "Users", colorKey: "violet" });
    setCommunityCategoryModalOpen(true);
  }

  function beginAddingCommunityAccount(category: CommunityStockCategory) {
    setCommunityAccountCategory(category);
    setCommunityAccountMode("single");
    setCommunityAccountToken("");
    setCommunityAccountProxies("");
    setCommunityUseAuthProxies(false);
    setShowCommunityAccountToken(false);
    setCommunityConnectToOnliner(false);
    setCommunityGatewayBeforeAuth(false);
    setCommunityAccountRichPresence(true);
    setCommunityAccountProgress({ completed: 0, total: 0 });
    setCommunityAccountBulkErrors([]);
  }

  function closeCommunityAccountModal() {
    setCommunityAccountCategory(null);
    setCommunityAccountMode("single");
    setCommunityAccountToken("");
    setCommunityAccountProxies("");
    setCommunityUseAuthProxies(false);
    setShowCommunityAccountToken(false);
    setCommunityConnectToOnliner(false);
    setCommunityGatewayBeforeAuth(false);
    setCommunityAccountRichPresence(true);
    setCommunityAccountProgress({ completed: 0, total: 0 });
    setCommunityAccountBulkErrors([]);
  }

  async function handleAddCommunityAccount(event: FormEvent) {
    event.preventDefault();
    const category = communityAccountCategory;
    if (!category || addingCommunityAccount) return;
    const accountTokens = communityAccountMode === "bulk"
      ? parseOnlinerBulkTokenLines(communityAccountToken)
      : [communityAccountToken.trim()].filter(Boolean);
    if (!accountTokens.length || accountTokens.some((token) => token.length < 20)) {
      return notifyError(communityAccountMode === "bulk" ? "Enter one valid Discord account token per line." : "Enter a valid Discord account token.");
    }
    if (accountTokens.length > 500) return notifyError("You can add up to 500 accounts in one bulk operation.");
    let accountPairs;
    try {
      accountPairs = communityUseAuthProxies
        ? parseStockAccountPairs(communityAccountToken, communityAccountProxies)
        : accountTokens.map((token, index) => ({ token, proxy: undefined, lineNumber: index + 1 }));
    } catch (error) {
      return notifyError(error instanceof Error ? error.message : "Check the account and proxy lines.");
    }
    if (communityAccountMode === "single" && accountPairs.length !== 1) return notifyError("Use bulk mode to add multiple accounts.");
    try {
      setAddingCommunityAccount(true);
      setCommunityAccountBulkErrors([]);
      setCommunityAccountProgress({ completed: 0, total: accountTokens.length });
      const successes = [];
      const failures: Array<{ lineNumber: number; message: string }> = [];
      for (let index = 0; index < accountPairs.length; index += 1) {
        try {
          const result = await addCommunityAccount(accountPairs[index].token, category.id, {
            connect: communityConnectToOnliner,
            gatewayBeforeAuth: communityGatewayBeforeAuth,
            richPresenceEnabled: communityAccountRichPresence,
            authProxy: accountPairs[index].proxy
          });
          successes.push(result);
        } catch (error) {
          failures.push({ lineNumber: index + 1, message: error instanceof Error ? error.message : "Account could not be authorized." });
        } finally {
          setCommunityAccountProgress({ completed: index + 1, total: accountTokens.length });
        }
      }
      // Retain failed pairs together before refresh so retries cannot shift proxies.
      setCommunityAccountToken(failures.map(failure => accountPairs[failure.lineNumber - 1].token).join("\n"));
      if (communityUseAuthProxies) setCommunityAccountProxies(failures.map(failure => accountPairs[failure.lineNumber - 1].proxy).join("\n"));
      setCommunityAccountBulkErrors(failures);
      setCommunityStockType(category.id);
      await refreshCommunityStatus(category.id);
      if (failures.length) {
        notifyError(`${successes.length} account${successes.length === 1 ? "" : "s"} added; ${failures.length} failed. Check the line details in the modal.`);
      } else {
        const result = successes[0];
        closeCommunityAccountModal();
        notifySuccess(accountTokens.length === 1
          ? `${result.member.displayName || result.member.username} authorized and added to ${result.categoryName}${result.onlinerConnected ? result.onlinerAlreadyConnected ? "; already connected to Onliner" : " and connected to Onliner" : ""}.`
          : `${successes.length} accounts authorized and added to ${result.categoryName}${communityConnectToOnliner ? " and connected to Onliner" : ""}.`);
      }
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Discord account could not be authorized.");
    } finally {
      setAddingCommunityAccount(false);
    }
  }

  function beginConnectingCommunityMemberToOnliner(record: CommunityAdminStatus["recent"][number]) {
    if (!record.hasStoredAccountToken) {
      notifyError("This older record has no saved account token. Add the account again once, then connect it to Onliner without re-entering the token.");
      return;
    }
    setCommunityOnlinerMember(record);
    setCommunityOnlinerBulkMembers(null);
    setCommunityOnlinerBulkErrors([]);
    setCommunityOnlinerRichPresence(true);
  }

  function beginConnectingSelectedCommunityMembers() {
    if (communityBulkAction || communityOnlinerActionId || communityRichPresenceActionId) return;
    const selected = new Set(selectedCommunityMemberIds);
    const members = communityCategoryRecords.filter((record) => selected.has(record.id));
    if (!members.length) return;
    if (members.every((member) => member.onlinerConnected)) return notifySuccess("Selected accounts are already on Onliner.");
    setCommunityOnlinerMember(null);
    setCommunityOnlinerBulkMembers(members);
    setCommunityOnlinerBulkErrors([]);
    setCommunityOnlinerBulkProgress({ completed: 0, total: 0 });
    setCommunityOnlinerRichPresence(true);
  }

  function closeCommunityOnlinerModal() {
    setCommunityOnlinerMember(null);
    setCommunityOnlinerBulkMembers(null);
    setCommunityOnlinerBulkErrors([]);
    setCommunityOnlinerBulkProgress({ completed: 0, total: 0 });
    setCommunityOnlinerRichPresence(true);
  }

  async function connectSelectedCommunityOnliner() {
    if (!communityOnlinerBulkMembers?.length || communityBulkAction || communityOnlinerActionId || communityRichPresenceActionId || communityOnlinerBulkInFlightRef.current) return;
    const members = [...communityOnlinerBulkMembers];
    communityOnlinerBulkInFlightRef.current = true;
    setCommunityBulkAction("onliner_connect");
    setCommunityOnlinerBulkErrors([]);
    try {
      const result = await connectCommunityMembersToOnliner(members, communityOnlinerRichPresence, { onProgress: setCommunityOnlinerBulkProgress });
      const added = new Map(result.connected.map((member) => [member.id, member.accountId]));
      setCommunityStatus((current) => current ? { ...current, recent: current.recent.map((record) => added.has(record.id)
        ? { ...record, onlinerConnected: true, onlinerAccountId: added.get(record.id)!, onlinerConnectionState: "connecting", onlinerLastError: null, onlinerRichPresenceEnabled: communityOnlinerRichPresence }
        : record) } : current);
      const failedIds = new Set(result.failed.map((member) => member.id));
      setSelectedCommunityMemberIds([...failedIds]);
      setCommunityMemberPage(1);
      if (result.failed.length) {
        setCommunityOnlinerBulkMembers(members.filter((member) => failedIds.has(member.id)));
        setCommunityOnlinerBulkErrors(result.failed);
        setCommunityOnlinerBulkProgress({ completed: 0, total: 0 });
        notifyError(`${result.connected.length} accounts added to Onliner; ${result.failed.length} failed${result.skipped.length ? `; ${result.skipped.length} already on Onliner` : ""}. Only failed accounts remain selected.`);
      } else {
        closeCommunityOnlinerModal();
        notifySuccess(`${result.connected.length} accounts added to Onliner${result.skipped.length ? `; ${result.skipped.length} already on Onliner` : ""}.`);
      }
      await refreshCommunityStatus(communityStockType).catch(() => notifyError("Connections were saved. Refresh Members Stock to load their latest status."));
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Selected accounts could not be connected.");
    } finally {
      communityOnlinerBulkInFlightRef.current = false;
      setCommunityBulkAction(null);
    }
  }

  async function handleConnectCommunityMemberToOnliner(event: FormEvent) {
    event.preventDefault();
    if (communityOnlinerBulkMembers) { await connectSelectedCommunityOnliner(); return; }
    const member = communityOnlinerMember;
    if (!member || communityOnlinerActionId) return;
    try {
      setCommunityOnlinerActionId(member.id);
      await connectCommunityMemberToOnliner(member.id, communityOnlinerRichPresence);
      await refreshCommunityStatus(communityStockType);
      closeCommunityOnlinerModal();
      notifySuccess(`${member.displayName || member.username} connected to Onliner.`);
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Member could not be connected to Onliner.");
    } finally {
      setCommunityOnlinerActionId(null);
    }
  }

  async function reconnectSelectedCommunityOnliner() {
    if (communityOnlinerBulkInFlightRef.current || communityBulkAction || communityOnlinerActionId || communityRichPresenceActionId) return;
    const members = communityReconnectMembers;
    const accountIds = [...new Set(members.map(member => member.onlinerAccountId!))];
    if (!accountIds.length) return;
    communityOnlinerBulkInFlightRef.current = true;
    setCommunityBulkAction("onliner_reconnect");
    try {
      const result = await bulkDiscordOnlinerAccounts("reconnect", accountIds);
      setOnlinerSnapshot(result.snapshot);
      const queuedIds = new Set(result.succeededIds);
      setCommunityStatus(current => current ? { ...current, recent: current.recent.map(record => record.onlinerAccountId && queuedIds.has(record.onlinerAccountId)
        ? { ...record, onlinerConnectionState: "reconnecting", onlinerLastError: null }
        : record) } : current);
      const skipped = selectedCommunityMemberIds.length - members.length;
      const summary = `${result.succeededIds.length} accounts queued for reconnect${skipped ? `; ${skipped} without an Onliner profile skipped` : ""}.`;
      if (result.failures.length) notifyError(`${summary} ${result.failures.length} failed: ${result.failures[0].message}`);
      else notifySuccess(summary);
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Selected accounts could not be reconnected.");
    } finally {
      communityOnlinerBulkInFlightRef.current = false;
      setCommunityBulkAction(null);
    }
  }

  async function disconnectSelectedCommunityOnliner() {
    if (!selectedCommunityMemberIds.length || communityBulkAction || communityOnlinerActionId || communityRichPresenceActionId) return;
    const ids = [...selectedCommunityMemberIds];
    setCommunityBulkAction("onliner_disconnect");
    try {
      const result = await disconnectCommunityMembersFromOnliner(ids);
      const selected = new Set(ids);
      setCommunityStatus((current) => current ? { ...current, recent: current.recent.map((record) => selected.has(record.id)
        ? { ...record, onlinerConnected: false, onlinerAccountId: null, onlinerConnectionState: null, onlinerLastError: null, onlinerRichPresenceEnabled: null }
        : record) } : current);
      setSelectedCommunityMemberIds([]);
      await refreshCommunityStatus(communityStockType);
      notifySuccess(`${result.removedMembers} members removed from Onliner${result.skipped ? `; ${result.skipped} already disconnected` : ""}. Members Stock was not changed.`);
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Selected members could not be disconnected.");
    } finally { setCommunityBulkAction(null); }
  }

  async function disconnectCommunityMemberOnliner(record: CommunityAdminStatus["recent"][number]) {
    if (communityOnlinerActionId || communityBulkAction) return;
    try {
      setCommunityOnlinerActionId(record.id);
      await disconnectCommunityMemberFromOnliner(record.id);
      await refreshCommunityStatus(communityStockType);
      notifySuccess(`${record.displayName || record.username} removed from Onliner. Members Stock was not changed.`);
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Member could not be removed from Onliner.");
    } finally {
      setCommunityOnlinerActionId(null);
    }
  }

  async function toggleCommunityMemberRichPresence(record: CommunityAdminStatus["recent"][number]) {
    if (communityOnlinerActionId || communityRichPresenceActionId || !record.onlinerConnected) return;
    const enabled = record.onlinerRichPresenceEnabled !== true;
    try {
      setCommunityRichPresenceActionId(record.id);
      const result = await updateCommunityMemberRichPresence(record.id, enabled);
      setCommunityStatus((current) => current ? {
        ...current,
        recent: current.recent.map((item) => item.id === record.id
          ? { ...item, onlinerRichPresenceEnabled: result.enabled }
          : item)
      } : current);
      notifySuccess(`Rich Presence turned ${result.enabled ? "on" : "off"} without reconnecting ${record.displayName || record.username}.`);
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Rich Presence could not be updated.");
    } finally {
      setCommunityRichPresenceActionId(null);
    }
  }

  function resetCommunityCategoryDraft() {
    setEditingCommunityCategoryId(null);
    setCommunityCategoryDraft({ name: "", joinMethods: ["create_invite", "experimental_join", "directly"], isPeriodic: false, checkReplacementEnabled: true, reactionUseEnabled: false, publicLeaveAllEnabled: false, iconName: "Users", colorKey: "violet" });
    setCommunityCategoryModalOpen(false);
  }

  async function handleSaveCommunityCategory(event: FormEvent) {
    event.preventDefault();
    const input = {
      name: communityCategoryDraft.name.trim(),
      joinMethods: communityCategoryDraft.joinMethods,
      isPeriodic: communityCategoryDraft.isPeriodic,
      checkReplacementEnabled: communityCategoryDraft.checkReplacementEnabled,
      reactionUseEnabled: communityCategoryDraft.reactionUseEnabled,
      publicLeaveAllEnabled: communityCategoryDraft.publicLeaveAllEnabled,
      iconName: communityCategoryDraft.iconName.trim(),
      colorKey: communityCategoryDraft.colorKey
    };
    if (!input.name) return notifyError("Category name is required.");
    if (!input.joinMethods.length) return notifyError("Enable at least one join method.");
    if (!COMMUNITY_CATEGORY_ICONS[input.iconName]) return notifyError("Choose a valid Lucide icon name.");
    try {
      setSavingCommunityCategory(true);
      // Stop any older status/poll request from repainting the old category.
      communityStatusRequestRef.current += 1;
      if (editingCommunityCategoryId) await updateCommunityStockCategory(editingCommunityCategoryId, input);
      else await createCommunityStockCategory(input);
      await refreshCommunityStatus();
      resetCommunityCategoryDraft();
      notifySuccess(editingCommunityCategoryId ? "Category updated." : "Category created.");
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Category could not be saved.");
    } finally {
      setSavingCommunityCategory(false);
    }
  }

  async function handleDeleteCommunityCategory() {
    const category = communityCategoryPendingDeletion;
    if (!category) return;
    try {
      setSavingCommunityCategory(true);
      // Stop any older status/poll request from restoring the deleted card.
      communityStatusRequestRef.current += 1;
      await deleteCommunityStockCategory(category.id);
      await refreshCommunityStatus();
      if (editingCommunityCategoryId === category.id) resetCommunityCategoryDraft();
      setCommunityCategoryPendingDeletion(null);
      notifySuccess("Category deleted.");
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Category could not be deleted.");
    } finally {
      setSavingCommunityCategory(false);
    }
  }

  async function handleImportCommunityStock(event: FormEvent) {
    event.preventDefault();
    if (!communityImportFile || !stockTargetReady || importingCommunityStock) return;
    try {
      setImportingCommunityStock(true);
      if (communityImportFile.size > 10 * 1024 * 1024) throw new Error("OAuth stock JSON must be smaller than 10 MB.");
      const parsed = JSON.parse(await communityImportFile.text()) as unknown;
      const records = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === "object" && "records" in parsed && Array.isArray((parsed as { records?: unknown }).records)
          ? (parsed as { records: unknown[] }).records
          : null;
      if (!records?.length) throw new Error("Select a JSON file containing OAuth stock records.");
      const sanitizedRecords = records.map((record) => {
        const value = record && typeof record === "object" ? record as Record<string, unknown> : {};
        return {
          user_id: value.user_id ?? value.userId,
          access_token: value.access_token ?? value.accessToken,
          refresh_token: value.refresh_token ?? value.refreshToken,
          authed_timestamp: value.authed_timestamp ?? value.authedTimestamp,
          expires_in: value.expires_in ?? value.expiresIn
        };
      });
      setCommunityImportProgress({ processed: 0, total: sanitizedRecords.length });
      const result = { total: sanitizedRecords.length, imported: 0, failed: 0, skipped: 0, errors: [] as Array<{ record: string; message: string }>, errorCounts: {} as Record<string, number>, categoryName: "" };
      const importBatchSize = 100;
      for (let start = 0; start < sanitizedRecords.length; start += importBatchSize) {
        const batch = sanitizedRecords.slice(start, start + importBatchSize);
        const batchResult = await importCommunityOAuthStock(batch, communityStockType, stockAuthorizationBotId || undefined);
        result.imported += batchResult.imported;
        result.failed += batchResult.failed;
        result.skipped += batchResult.skipped;
        result.errors.push(...batchResult.errors.slice(0, Math.max(0, 25 - result.errors.length)));
        for (const [message, count] of Object.entries(batchResult.errorCounts ?? {})) {
          result.errorCounts[message] = (result.errorCounts[message] ?? 0) + count;
        }
        result.categoryName = batchResult.categoryName || communityVisibleCategory?.name || result.categoryName;
        setCommunityImportProgress({ processed: Math.min(start + batch.length, sanitizedRecords.length), total: sanitizedRecords.length });
      }
      await refreshCommunityStatus();
      setCommunityImportFile(null);
      if (communityImportInputRef.current) communityImportInputRef.current.value = "";
      const summary = `${result.imported} imported to ${result.categoryName ?? communityVisibleCategory?.name ?? "category"}, ${result.skipped} skipped, ${result.failed} failed.`;
      if (result.failed) {
        const leadingReason = Object.entries(result.errorCounts).sort((left, right) => right[1] - left[1])[0];
        notifyError(leadingReason ? `${summary} ${leadingReason[1]}: ${leadingReason[0]}` : summary);
      }
      else notifySuccess(summary);
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "OAuth stock could not be imported.");
    } finally {
      setImportingCommunityStock(false);
      setCommunityImportProgress(null);
    }
  }

  async function handleExportCommunityStock() {
    if (!stockTargetReady || exportingCommunityStock) return;
    try {
      setExportingCommunityStock(true);
      const records = await exportCommunityOAuthStock(communityStockType, stockAuthorizationBotId || undefined);
      if (!records.length) throw new Error("There are no OAuth records in this category to export.");

      const blob = new Blob([JSON.stringify(records, null, 2)], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const categoryName = (communityVisibleCategory?.name ?? communityStockType)
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") || "stock";
      link.href = url;
      link.download = `members-${categoryName}${stockAuthorizationBotId ? `-${stockAuthorizationBotId}` : ""}-oauth-stock.json`;
      link.click();
      URL.revokeObjectURL(url);
      setCommunityExportOpen(false);
      notifySuccess(`${records.length} OAuth record${records.length === 1 ? "" : "s"} exported.`);
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "OAuth stock could not be exported.");
    } finally {
      setExportingCommunityStock(false);
    }
  }

  function changeOrderInviteConversion(enabled: boolean) {
    setAutoConvertInvites(enabled);
    setResolvedOrderInvite(null);
    setBoostInviteConversionError(null);
    try {
      if (enabled) localStorage.setItem(ORDER_INVITE_CONVERSION_KEY, String(ORDER_INVITE_CONVERSION_END));
      else localStorage.removeItem(ORDER_INVITE_CONVERSION_KEY);
    } catch {
      // The current tab can still use the preference when storage is unavailable.
    }
  }

  function updateOrderInvite(value: string, committed = false) {
    const serverId = extractDiscordInviteCode(value) ?? value;
    if (committed) setCommittedOrderTarget(serverId.trim());
    if (serverId === form.serverId) return;

    if (!committed) setCommittedOrderTarget(null);
    availabilityRequestRef.current += 1;
    setResolvedOrderInvite(null);
    setBoostInviteConversionError(null);
    setAvailability("");
    setAvailabilityMaximum(null);
    setForm((current) => ({ ...current, serverId }));
  }

  function handleOrderInvitePaste(event: ClipboardEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    if (input.selectionStart !== 0 || input.selectionEnd !== input.value.length) return;

    const pasted = event.clipboardData.getData("text").trim();
    const inviteCode = extractDiscordInviteCode(pasted);
    if (!inviteCode) return;

    event.preventDefault();
    updateOrderInvite(pasted, true);
  }

  function handleOrderInviteKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Enter" || event.nativeEvent.isComposing || isOrderTargetCommitted) return;
    if (selectedIsCommunity) event.preventDefault();
    setCommittedOrderTarget(orderInvite);
  }

  async function refreshAvailability(requestId: number) {
    try {
      const serverId = form.serverId.trim();
      if (selectedIsCommunity) {
        const convertInvite = canConvertOrderInvite && !isGuildId(serverId);
        const resolution = convertedMembersInvite ?? await resolveDiscordGuildInfo(serverId, convertInvite
          ? { fresh: true, joinMethod: "create_invite", includeGuildChecks: true }
          : undefined);
        if (requestId !== availabilityRequestRef.current) return;
        const { guildId } = resolution;
        if (convertInvite && !convertedMembersInvite && isGuildId(guildId)) {
          setResolvedOrderInvite({ invite: serverId, resolution });
        }
        const allocations = form.communityMultiCategory
          ? communityCategories.flatMap((category) => Number(form.communityCategoryAmounts[category.id] ?? 0) > 0 ? [category] : [])
          : communityCategories.filter((category) => category.id === form.communityCategoryId);
        if (!allocations.length) throw new Error("Choose at least one stock category.");
        const availabilityEntries = await Promise.all(allocations.map(async (category) => {
          const data = await checkAvailableAmount(
            form.service,
            serverId,
            form.duration,
            category.id,
            effectiveCommunityJoinMethod,
            guildId,
            "regular",
            undefined,
            form.directJoinProvider
          );
          return [category.id, {
            ...data,
            breakdown: data.breakdown ?? {
              stockReady: data.maximum,
              previouslyDelivered: 0,
              activeForServer: 0,
              serverLimit: 0
            }
          }] as const;
        }));
        if (requestId !== availabilityRequestRef.current) return;
        const nextAvailability = Object.fromEntries(availabilityEntries.map(([categoryId, data]) => [categoryId, data.maximum]));
        const totalMaximum = availabilityEntries.reduce((total, [, data]) => total + data.maximum, 0);
        const totalBreakdown = availabilityEntries.reduce((total, [, data]) => ({
          stockReady: total.stockReady + data.breakdown.stockReady,
          previouslyDelivered: total.previouslyDelivered + data.breakdown.previouslyDelivered,
          activeForServer: total.activeForServer + data.breakdown.activeForServer,
          serverLimit: total.serverLimit + data.breakdown.serverLimit
        }), { stockReady: 0, previouslyDelivered: 0, activeForServer: 0, serverLimit: 0 });
        const unavailableReasons = [
          totalBreakdown.previouslyDelivered ? `${totalBreakdown.previouslyDelivered} already in this server` : "",
          totalBreakdown.activeForServer ? `${totalBreakdown.activeForServer} already queued for this server` : "",
          totalBreakdown.serverLimit ? `${totalBreakdown.serverLimit} at the 100-server limit` : ""
        ].filter(Boolean);
        setCommunityAvailability(nextAvailability);
        setAvailability(`${totalMaximum} order-ready from ${totalBreakdown.stockReady} in stock${unavailableReasons.length ? ` · ${unavailableReasons.join(" · ")}` : ""}`);
        setAvailabilityMaximum(totalMaximum);
        return;
      }
      const data = await checkAvailableAmount(
        form.service,
        serverId,
        form.duration,
        undefined,
        undefined,
        undefined,
        form.boostStockPool,
        form.boostStockPool === "rotating" ? Number(form.rotatingDurationDays) : undefined
      );
      if (requestId !== availabilityRequestRef.current) return;
      setAvailability(`Available ${data.available} / max ${data.maximum}`);
      setAvailabilityMaximum(data.maximum);
    } catch (error) {
      if (requestId !== availabilityRequestRef.current) return;
      setAvailability(error instanceof Error ? error.message : "Availability could not be loaded. Try the invite again.");
      setAvailabilityMaximum(null);
      setCommunityAvailability({});
    } finally {
      if (requestId === availabilityRequestRef.current) setCheckingAvailability(false);
    }
  }

  async function handleSaveDcordApiKey(event: FormEvent) {
    event.preventDefault();
    const value = dcordApiKey.trim();
    if (!value) {
      notifyError("Dcord API key is required.");
      return;
    }

    try {
      setSavingDcordApiKey(true);
      await saveDcordApiKey(value);
      setDcordConfigured(true);
      setDcordApiKey("");
      notifySuccess("Dcord API key saved securely.");
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Dcord API key could not be saved.");
    } finally {
      setSavingDcordApiKey(false);
    }
  }

  async function handleSaveSalta7ApiKey(event: FormEvent) {
    event.preventDefault();
    try {
      setSavingSalta7ApiKey(true);
      await saveSalta7ApiKey(salta7ApiKey.trim());
      setSalta7Configured(true); setSalta7ApiKey(""); notifySuccess("Salta7 API key verified and saved.");
    } catch (error) { notifyError(error instanceof Error ? error.message : "Salta7 key could not be saved."); }
    finally { setSavingSalta7ApiKey(false); }
  }

  async function handleClearSalta7ApiKey() {
    try {
      setSavingSalta7ApiKey(true); await clearSalta7ApiKey();
      setSalta7Configured(false); setSalta7ApiKey(""); notifySuccess("Salta7 API key removed.");
    } catch (error) { notifyError(error instanceof Error ? error.message : "Salta7 key could not be removed."); }
    finally { setSavingSalta7ApiKey(false); }
  }

  async function handleCheckSalta7() {
    try {
      setCheckingSalta7(true); const result = await checkSalta7Connection();
      notifySuccess(result.balance === undefined ? result.message : `${result.message} Balance: $${result.balance.toFixed(2)}`);
    } catch (error) { notifyError(error instanceof Error ? error.message : "Salta7 connection failed."); }
    finally { setCheckingSalta7(false); }
  }

  async function handleClearDcordApiKey() {
    try {
      setSavingDcordApiKey(true);
      await clearDcordApiKey();
      setDcordConfigured(false);
      setDcordApiKey("");
      notifySuccess("Dcord API key removed from the server.");
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Dcord API key could not be removed.");
    } finally {
      setSavingDcordApiKey(false);
    }
  }

  async function handleSaveBoostStock(event: FormEvent) {
    event.preventDefault();
    if (boostStockMutationInFlight.current) return;
    if (!boostTokenDrafts.oneMonthTokens.trim() && !boostTokenDrafts.threeMonthTokens.trim()) {
      notifyError("Paste at least one boost token.");
      return;
    }

    try {
      boostStockMutationInFlight.current = true;
      setSavingBoostStock(true);
      const result = await saveBoostStock({ ...boostTokenDrafts, removeTwoFactor: removeBoostTokenTwoFactor });
      setBoostStock(result.stock);
      setBoostTokenDrafts(EMPTY_BOOST_TOKEN_DRAFTS);
      setRemoveBoostTokenTwoFactor(false);
      setShowAddTokensModal(false);
      boostStockMutationInFlight.current = false;
      void refreshBoostStockTokens();
      notifySuccess("Boost stock updated.");
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Boost stock could not be saved.");
    } finally {
      boostStockMutationInFlight.current = false;
      setSavingBoostStock(false);
    }
  }

  async function handleSaveDcordProxies() {
    const proxies = parseProxyDraft(dcordProxyDraft);
    try {
      setSavingDcordProxies(true);
      const result = await saveDcordProxies(proxies);
      setDcordProxyDraft(result.proxies.join("\n"));
      setDcordProxyCount(result.count);
      notifySuccess(`${result.count} sticky prox${result.count === 1 ? "y" : "ies"} saved.`);
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Dcord proxies could not be saved.");
    } finally {
      setSavingDcordProxies(false);
    }
  }

  async function handleClearDcordProxies() {
    try {
      setSavingDcordProxies(true);
      await clearDcordProxies();
      setDcordProxyDraft("");
      setDcordProxyCount(0);
      notifySuccess("Sticky proxy list cleared.");
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Dcord proxies could not be cleared.");
    } finally {
      setSavingDcordProxies(false);
    }
  }

  function getSelectedTokens(duration: 1 | 3) {
    const source = duration === 3 ? boostTokenLists.threeMonthTokens : boostTokenLists.oneMonthTokens;
    return source.filter((token) => selectedBoostTokens[`${duration}:${token}`] && token.toLowerCase().includes(boostSearch.toLowerCase().trim()));
  }

  function toggleBoostToken(duration: 1 | 3, token: string, checked: boolean) {
    setSelectedBoostTokens((current) => ({
      ...current,
      [`${duration}:${token}`]: checked
    }));
  }

  function setAllBoostTokens(duration: 1 | 3, checked: boolean) {
    const source = duration === 3 ? boostTokenLists.threeMonthTokens : boostTokenLists.oneMonthTokens;
    setSelectedBoostTokens((current) => {
      const next = { ...current };
      source.filter((token) => token.toLowerCase().includes(boostSearch.toLowerCase().trim())).forEach((token) => {
        next[`${duration}:${token}`] = checked;
      });
      return next;
    });
  }

  function downloadBoostTokens(duration: 1 | 3, onlySelected = false) {
    const tokens = onlySelected
      ? getSelectedTokens(duration)
      : duration === 3
        ? boostTokenLists.threeMonthTokens
        : boostTokenLists.oneMonthTokens;

    if (!tokens.length) {
      notifyError("No tokens to download.");
      return;
    }

    const blob = new Blob([`${tokens.join("\n")}\n`], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `boost-${duration}-month-tokens.txt`;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function copyBoostTokens(tokens: string[]) {
    if (!tokens.length) {
      notifyError("Select tokens to copy.");
      return;
    }

    try {
      await navigator.clipboard.writeText(tokens.join("\n"));
      notifySuccess(`${tokens.length} token${tokens.length === 1 ? "" : "s"} copied.`);
    } catch {
      notifyError("Selected tokens could not be copied.");
    }
  }

  async function removeSelectedBoostTokens(duration: 1 | 3) {
    if (boostStockMutationInFlight.current) return;
    const tokens = getSelectedTokens(duration);
    if (!tokens.length) {
      notifyError("Select tokens to remove.");
      return;
    }

    try {
      boostStockMutationInFlight.current = true;
      setDeletingBoostTokens(true);
      applyBoostStockSnapshot(await deleteBoostStockTokens({ duration, tokens }));
      notifySuccess(`${tokens.length} token removed.`);
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Selected tokens could not be removed.");
    } finally {
      boostStockMutationInFlight.current = false;
      setDeletingBoostTokens(false);
    }
  }

  async function markSelectedBoostTokensUsed(duration: 1 | 3) {
    if (boostStockMutationInFlight.current) return;
    const tokens = getSelectedTokens(duration);
    if (!tokens.length) {
      notifyError("Select tokens to mark as used.");
      return;
    }

    try {
      boostStockMutationInFlight.current = true;
      setMarkingBoostTokensUsed(true);
      applyBoostStockSnapshot(await markBoostStockTokensUsed({ duration, tokens }));
      notifySuccess(`${tokens.length} token moved to used tokens.`);
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Selected tokens could not be marked as used.");
    } finally {
      boostStockMutationInFlight.current = false;
      setMarkingBoostTokensUsed(false);
    }
  }

  async function shuffleSelectedBoostTokens(duration: 1 | 3) {
    if (boostStockMutationInFlight.current || loadingBoostStock) return;
    const tokens = getSelectedTokens(duration);
    if (tokens.length < 2) { notifyError("Select at least two tokens to shuffle."); return; }
    boostStockMutationInFlight.current = true;
    setShufflingBoostTokens(true);
    try {
      const result = await shuffleBoostStockTokens({ duration, tokens });
      applyBoostStockSnapshot(result, true);
      notifySuccess(`${result.shuffled} stock tokens shuffled. Delivery order saved.`);
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Stock tokens could not be shuffled.");
    } finally {
      boostStockMutationInFlight.current = false;
      setShufflingBoostTokens(false);
    }
  }

  async function submitBoostTokenChecks(duration: 1 | 3, tokens: string[], rowToken?: string) {
    if (boostStockMutationInFlight.current || loadingBoostStock || loadingBoostChecks || !tokens.length) return;
    boostStockMutationInFlight.current = true;
    setBoostCheckAction({ duration, token: rowToken });
    try {
      const result = await checkBoostStockTokens(duration, tokens);
      if (result.submitted) {
        const skipped = result.skipped ? ` ${result.skipped} already pending.` : "";
        notifySuccess(`${result.submitted} token check${result.submitted === 1 ? "" : "s"} queued.${skipped}`);
      } else {
        notifySuccess("Selected tokens are already being checked.");
      }
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Token check failed.");
    } finally {
      boostStockMutationInFlight.current = false;
      setBoostCheckAction(null);
      setLoadingBoostChecks(true);
      setBoostCheckRevision(revision => revision + 1);
    }
  }

  function toggleUsedBoostToken(id: string, checked: boolean) {
    setSelectedUsedBoostTokens((current) => ({
      ...current,
      [id]: checked
    }));
  }

  function setAllUsedBoostTokens(checked: boolean) {
    setSelectedUsedBoostTokens((current) => {
      const next = { ...current };
      filteredUsedBoostTokens.forEach((item) => {
        next[item.id] = checked;
      });
      return next;
    });
  }

  function getUsedTokensForDownload(onlySelected = false) {
    const source = onlySelected ? filteredUsedBoostTokens.filter((item) => selectedUsedBoostTokens[item.id]) : filteredUsedBoostTokens;
    return source.map((item) => item.token);
  }

  function downloadUsedBoostTokens(onlySelected = false) {
    const tokens = getUsedTokensForDownload(onlySelected);
    if (!tokens.length) {
      notifyError("No used tokens to download.");
      return;
    }

    const blob = new Blob([`${tokens.join("\n")}\n`], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = onlySelected ? "used-boost-tokens-selected.txt" : "used-boost-tokens.txt";
    link.click();
    URL.revokeObjectURL(url);
  }

  async function handleReturnUsedBoostTokens(ids: string[]) {
    if (!ids.length) {
      notifyError("Select used tokens first.");
      return;
    }

    try {
      setReturningUsedTokenId(ids.length === 1 ? ids[0] : "__bulk__");
      applyBoostStockSnapshot(await returnUsedBoostToken(ids));
      notifySuccess(`${ids.length} token returned to stock.`);
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Token could not be returned to stock.");
    } finally {
      setReturningUsedTokenId(null);
    }
  }

  async function handleReturnUsedBoostToken(item: BoostUsedToken) {
    await handleReturnUsedBoostTokens([item.id]);
  }

  async function handleDeleteUsedBoostTokens(ids: string[]) {
    if (!ids.length) {
      notifyError("Select used tokens first.");
      return;
    }

    const confirmed = window.confirm(`${ids.length} used token record will be deleted. Tokens will not return to stock.`);
    if (!confirmed) return;

    try {
      setDeletingUsedTokens(true);
      applyBoostStockSnapshot(await deleteUsedBoostTokens(ids));
      notifySuccess(`${ids.length} used token record deleted.`);
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Used token records could not be deleted.");
    } finally {
      setDeletingUsedTokens(false);
    }
  }

  function persistOrders(nextOrders: TrackedOrder[]) {
    setOrders(nextOrders);
    void saveTrackedOrders(nextOrders).catch((error) => {
      notifyError(error instanceof Error ? error.message : "Orders could not be saved.");
    });
  }

  function updateLocalOrder(nextOrder: TrackedOrder) {
    const nextOrders = orders.map((order) => (order.uniqid === nextOrder.uniqid ? nextOrder : order));
    persistOrders(nextOrders);
  }

  function mergeTrackedOrder(order: TrackedOrder, status: OrderStatusResponse): TrackedOrder {
    const resolvedAmount = typeof status.amount === "number" ? status.amount : typeof status.quantity === "number" ? status.quantity : order.amount;
    const parsedStatusDelay = parseDelay(status.delay);
    const resolvedStatusDelay = parsedStatusDelay ?? order.statusDelay;
    const resolvedAdded =
      typeof status.added === "number"
        ? status.added
        : String(status.status ?? "").toUpperCase() === "COMPLETED" && typeof resolvedAmount === "number"
          ? resolvedAmount
          : order.added;

    return {
      ...order,
      status: String(status.status ?? order.status ?? "NEW"),
      waitingCode: status.waitingCode ?? null,
      amount: typeof resolvedAmount === "number" ? resolvedAmount : order.amount,
      added: typeof resolvedAdded === "number" ? resolvedAdded : order.added,
      serverName: typeof status.serverName === "string" ? status.serverName : order.serverName,
      duration: status.duration === 1 || status.duration === 3 ? status.duration : order.duration,
      boostStockPool: status.boostStockPool ?? order.boostStockPool,
      rotatingDurationDays: status.rotatingDurationDays ?? order.rotatingDurationDays,
      expiredAt: typeof (status.expiredAt ?? status.expired_at) === "string" ? String(status.expiredAt ?? status.expired_at) : order.expiredAt,
      membersLeftAt: typeof status.membersLeftAt === "string" ? status.membersLeftAt : order.membersLeftAt,
      autoLeaveJob: status.autoLeaveJob && typeof status.autoLeaveJob === "object" && !Array.isArray(status.autoLeaveJob)
        ? status.autoLeaveJob
        : order.autoLeaveJob,
      statusDelay: typeof resolvedStatusDelay === "number" ? resolvedStatusDelay : order.statusDelay,
      details: typeof status.details === "string" ? status.details : order.details,
      reactionMessageLink: typeof status.reactionMessageLink === "string" ? status.reactionMessageLink : order.reactionMessageLink,
      reactionCapacity: typeof status.reactionCapacity === "number" ? status.reactionCapacity : order.reactionCapacity,
      customerReactions: status.customerReactions ?? order.customerReactions,
      reactionRequests: Array.isArray(status.reactionRequests) ? status.reactionRequests : order.reactionRequests,
      communityResults: Array.isArray(status.communityResults) ? status.communityResults as Array<Record<string, unknown>> : order.communityResults
    };
  }

  function areTrackedOrdersEqual(a: TrackedOrder, b: TrackedOrder) {
    return (
      a.uniqid === b.uniqid &&
      a.status === b.status &&
      a.waitingCode === b.waitingCode &&
      a.amount === b.amount &&
      a.added === b.added &&
      a.serverName === b.serverName &&
      a.statusDelay === b.statusDelay &&
      a.details === b.details &&
      a.cost === b.cost &&
      a.serverId === b.serverId &&
      a.serverInvite === b.serverInvite &&
      a.serverMemberCount === b.serverMemberCount &&
      a.service === b.service &&
      a.provider === b.provider &&
      a.duration === b.duration &&
      a.boostStockPool === b.boostStockPool &&
      a.rotatingDurationDays === b.rotatingDurationDays &&
      a.expiredAt === b.expiredAt &&
      JSON.stringify(a.autoLeaveJob ?? null) === JSON.stringify(b.autoLeaveJob ?? null) &&
      JSON.stringify(a.customerReactions ?? null) === JSON.stringify(b.customerReactions ?? null)
    );
  }

  async function handleRestartOrder(order: TrackedOrder) {
    if (restartingOrderId) return;

    try {
      setRestartingOrderId(order.uniqid);
      if (order.provider !== "community") throw new Error("Only Members orders can be continued here.");
      await restartCommunityOrder(order.uniqid);
      notifySuccess(`Continue request sent for ${order.uniqid}.`);

      try {
        const status = await getOrderStatus(order.uniqid, order.provider);
        updateLocalOrder(mergeTrackedOrder(order, status));
      } catch {
        // The regular Orders refresh can verify the status if the upstream service needs more time.
      }
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Order could not be continued.");
    } finally {
      setRestartingOrderId(null);
    }
  }

  async function syncTrackedOrders() {
    const syncTargets = activeOrders.filter((order) => order.uniqid);
    if (!syncTargets.length) {
      notifyError("No tracked orders to refresh.");
      return;
    }

    try {
      setRefreshingManage(true);
      const updates = await syncActiveOrders(syncTargets);
      const updatesById = new Map(updates.map((order) => [order.uniqid, order]));
      const nextOrders = orders.map((order) => updatesById.get(order.uniqid) ?? order);
      const changed = nextOrders.some((nextOrder, index) => !areTrackedOrdersEqual(nextOrder, orders[index]));
      if (changed) {
        setOrders(nextOrders);
        await saveTrackedOrders(nextOrders);
      }
      notifySuccess("Orders synced.");
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Orders could not be refreshed.");
    } finally {
      setRefreshingManage(false);
    }
  }

  async function copyGuestLink(order: TrackedOrder) {
    const link = buildGuestOrderLink(order);

    try {
      await navigator.clipboard.writeText(link);
      notifySuccess("Guest link copied.");
    } catch {
      notifyError("Guest link could not be copied.");
    }
  }

  async function copyBotInviteLink(link: string) {
    try {
      await navigator.clipboard.writeText(link);
      notifySuccess("Bot invite link copied.");
    } catch {
      notifyError("Bot invite link could not be copied.");
    }
  }

  async function confirmTrackedOrderDeletion() {
    if (!orderPendingDeletion || deletingTrackedOrder) return;
    const target = orderPendingDeletion;
    const nextOrders = orders.filter((item) => item.uniqid !== target.uniqid);

    try {
      setDeletingTrackedOrder(true);
      await deleteTrackedOrder(target.uniqid);
      setOrders(nextOrders);
      setOrderPendingDeletion(null);
      notifySuccess(`Order ${target.uniqid} removed from tracking.`);
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Order could not be removed.");
    } finally {
      setDeletingTrackedOrder(false);
    }
  }

  async function confirmExpiredOrderAutoLeave() {
    if (!orderPendingAutoLeave || autoLeavingOrderId) return;
    const target = orderPendingAutoLeave;

    try {
      setAutoLeavingOrderId(target.uniqid);
      const result = await leaveAllCommunityOrderMembers(target.uniqid, true);
      updateLocalOrder(mergeTrackedOrder(target, result.order));
      setOrderPendingAutoLeave(null);
      notifySuccess(`${result.summary.scheduled ?? result.summary.total} members scheduled. The first leave attempt starts in 5 minutes.`);
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Expired order members could not leave the server.");
    } finally {
      setAutoLeavingOrderId(null);
    }
  }

  async function submitCreateOrder(payload: OrderDraft) {
    const targetId = String(payload.id ?? "").trim();
    const payloadIsBoost = isBoostService(payload.service);
    const payloadIsCommunity = isCommunityService(payload.service);
    const resolvedBeforeCreate = await resolveDiscordGuildInfo(targetId, {
      fresh: true,
      joinMethod: payloadIsCommunity && payload.joinMethod === "create_invite" ? payload.joinMethod : undefined
    });
    if (!payload.allowAgeRestricted && resolvedBeforeCreate.ageRestricted !== false) {
      throw new Error(resolvedBeforeCreate.ageRestricted === true ? DISCORD_AGE_RESTRICTION_MESSAGE : DISCORD_AGE_RESTRICTION_UNKNOWN_MESSAGE);
    }
    const boostProvider = payload.boostProvider;
    if (boostProvider === "macboosts") {
      if (!payload.macBoostsProduct) throw new Error(`Choose an ${MACBOOSTS_SERVICE.name} package.`);
      await macBoosts.submit({
        invite: targetId, amount: payload.amount, boostType: payload.macBoostsProduct.id, pricePerBoost: payload.macBoostsProduct.pricePerBoost
      }, { allowAgeRestricted: payload.allowAgeRestricted, allowMembershipScreening: payload.allowMembershipScreening }, {
        packageLabel: payload.macBoostsProduct.label, guildName: resolvedBeforeCreate.guildName, guildId: resolvedBeforeCreate.guildId
      });
      return;
    }
    if (boostProvider === "solarix") {
      if (!solarix) throw new Error("SolarixAIO is unavailable.");
      await solarix.submitOrder({ invite: targetId, amount: payload.amount, duration: payload.duration === 3 ? "3m" : "1m" }, {
        allowAgeRestricted: payload.allowAgeRestricted, allowMembershipScreening: payload.allowMembershipScreening
      });
      return;
    }
    const created = await createOrder({
      ...payload,
      boostProvider,
      id: targetId,
      resolvedGuildId: resolvedBeforeCreate.guildId,
      resolvedGuildName: resolvedBeforeCreate.guildName,
      resolvedMemberCount: resolvedBeforeCreate.approximateMemberCount,
      resolvedBypassesJoinApplication: resolvedBeforeCreate.bypassesJoinApplication
    });
    const serverId = created.serverId ?? resolvedBeforeCreate?.guildId ?? "";
    const serverName = created.serverName ?? resolvedBeforeCreate?.guildName;
    const serverMemberCount = created.serverMemberCount ?? resolvedBeforeCreate?.approximateMemberCount;
    const createdStock = (created as { stock?: BoostStock }).stock;
    if (createdStock) {
      setBoostStock(createdStock);
    }
    if (payload.boostStockPool === "rotating") void refreshRotatingStock();

    const nextOrder: TrackedOrder = {
      uniqid: created.uniqid,
      provider: payloadIsBoost ? "dcord" : "community",
      boostProvider: payloadIsBoost ? boostProvider : undefined,
      service: payload.service,
      serverId,
      serverName,
      amount: payload.amount,
      added: 0,
      delay: payloadIsBoost ? undefined : payload.delay,
      speedProfile: payloadIsCommunity ? payload.speedProfile : undefined,
      joinMethod: payloadIsCommunity ? payload.joinMethod : undefined,
      directJoinProvider: payloadIsCommunity ? created.directJoinProvider ?? payload.directJoinProvider : undefined,
      isEldoradoSale: payload.isEldoradoSale,
      duration: payloadIsBoost ? payload.duration : undefined,
      boostStockPool: payloadIsBoost ? payload.boostStockPool : undefined,
      rotatingDurationDays: payloadIsBoost && payload.boostStockPool === "rotating" ? created.rotatingDurationDays ?? payload.rotatingDurationDays : undefined,
      useProxy: payloadIsBoost ? payload.boostProvider === "dcord" && payload.boostStockPool !== "rotating" : undefined,
      concurrency: payloadIsBoost ? created.concurrency : undefined,
      cost: created.cost,
      botInvite: created.bot_invite,
      botApplicationId: created.botApplicationId, botName: created.botName, poolBotId: created.poolBotId, customBot: created.customBot, automaticBot: created.automaticBot,
      categoryId: created.categoryId,
      categoryName: created.categoryName,
      categoryAllocations: created.categoryAllocations,
      categoryIsPeriodic: created.categoryIsPeriodic,
      reactionMessageLink: created.reactionMessageLink,
      reactionCapacity: created.reactionCapacity,
      durationMonths: created.durationMonths,
      expiredAt: created.expiredAt,
      serverInvite: extractDiscordInviteCode(targetId) ? targetId : undefined,
      serverMemberCount,
      createdAt: created.createdAt ?? new Date().toISOString(),
      status: created.status ?? "NEW",
      waitingCode: created.waitingCode,
      details: created.details
    };

    persistOrders([nextOrder, ...orders]);
    notifySuccess(isCommunityServerQueued(nextOrder) ? `Order queued. ${COMMUNITY_SERVER_QUEUE_MESSAGE}` : `Order created: ${created.uniqid}`);
    const providerQuery = payloadIsBoost ? "&provider=dcord" : "&provider=community";
    navigate(`/orders?uniqid=${encodeURIComponent(created.uniqid)}${providerQuery}`);
  }

  function handleCreateOrder(event: FormEvent) {
    event.preventDefault();
    if (usesProviderStock && !selectedCanCreate) return;
    const boostProvider = form.boostProvider;
    if (selectedIsBoost && form.boostStockPool === "rotating" && !isValidRotatingDurationDays(Number(form.rotatingDurationDays))) {
      notifyError(`Choose a Rotating duration between ${ROTATING_MIN_DAYS} and ${ROTATING_MAX_DAYS} whole days.`);
      return;
    }
    if (selectedIsCommunity && (!isOrderTargetCommitted || checkingAvailability || availabilityMaximum === null)) {
      notifyError("Wait for the available member count to load.");
      return;
    }
    if (selectedIsCommunity && selectedCommunityAllocations.some(({ category, amount }) => amount > (communityAvailability[category.id] ?? 0))) {
      notifyError("One or more selected categories do not have enough available members.");
      return;
    }
    if (selectedIsCommunity && !selectedCommunityJoinMethods.length) {
      notifyError("Selected categories do not share an enabled join method.");
      return;
    }

    const convertedTarget = Date.now() < ORDER_INVITE_CONVERSION_END ? convertedOrderServerId : undefined;
    const payload: OrderDraft = {
      service: form.service,
      id: convertedTarget ?? form.serverId.trim(),
      amount: form.amount,
      delay: selectedIsBoost ? undefined : form.delay,
      duration: selectedIsBoost && !selectedIsMacBoosts ? form.duration : undefined,
      boostStockPool: selectedIsBoost ? form.boostStockPool : undefined,
      rotatingDurationDays: selectedIsBoost && form.boostStockPool === "rotating" ? Number(form.rotatingDurationDays) : undefined,
      boostProvider: selectedIsBoost ? boostProvider : undefined,
      macBoostsProduct: selectedIsMacBoosts ? macBoostsProduct : undefined,
      useProxy: selectedIsBoost ? boostProvider === "dcord" && form.boostStockPool !== "rotating" : undefined,
      categoryId: selectedIsCommunity ? form.communityCategoryId : undefined,
      categoryAllocations: selectedIsCommunity && form.communityMultiCategory ? selectedCommunityAllocations.map(({ category, amount }) => ({ categoryId: category.id, amount })) : undefined,
      durationMonths: selectedIsCommunity && selectedCommunityHasPeriodic ? form.communityDurationMonths : undefined,
      speedProfile: selectedIsCommunity ? form.communitySpeedProfile : undefined,
      joinMethod: selectedIsCommunity ? effectiveCommunityJoinMethod : undefined,
      directJoinProvider: selectedIsCommunity && effectiveCommunityJoinMethod === "directly" ? form.directJoinProvider : undefined,
      reactionLimit: selectedIsCommunity && selectedCommunityHasReactions && form.communityReactions ? form.communityReactionLimit : undefined,
      isEldoradoSale: !usesProviderStock && form.isEldoradoSale
    };

    if (selectedIsBoost && form.amount % boostAmountStep !== 0) {
      notifyError("Boost amount must be an even number.");
      return;
    }
    setOrderConfirmationPayload(payload);
  }

  function presentCreateOrderWarning(error: unknown, payload: OrderDraft) {
    if (!(error instanceof Error)) return false;
    if ([DISCORD_AGE_RESTRICTION_MESSAGE, DISCORD_AGE_RESTRICTION_UNKNOWN_MESSAGE].includes(error.message)) {
      setBoostScreeningPendingPayload(null);
      setAgeRestrictionPending({ payload, unknown: error.message === DISCORD_AGE_RESTRICTION_UNKNOWN_MESSAGE });
      return true;
    }
    if (isBoostService(payload.service) && error.message === BOOST_MEMBERSHIP_SCREENING_MESSAGE) {
      setAgeRestrictionPending(null);
      setBoostScreeningPendingPayload(payload);
      return true;
    }
    return false;
  }

  async function confirmCreateOrder() {
    if (!orderConfirmationPayload || creating) return;
    const payload = orderConfirmationPayload;
    setOrderConfirmationPayload(null);
    setCreating(true);
    try {
      await submitCreateOrder(payload);
    } catch (error) {
      if (presentCreateOrderWarning(error, payload)) return;
      notifyError(error instanceof Error ? error.message : "Order could not be created.");
    } finally {
      setCreating(false);
    }
  }

  async function continueBoostOrderDespiteScreening() {
    if (!boostScreeningPendingPayload || creating) return;
    const payload = { ...boostScreeningPendingPayload, allowMembershipScreening: true };
    setCreating(true);
    try {
      await submitCreateOrder(payload);
      setBoostScreeningPendingPayload(null);
    } catch (error) {
      if (presentCreateOrderWarning(error, payload)) return;
      notifyError(error instanceof Error ? error.message : "Order could not be created.");
    } finally {
      setCreating(false);
    }
  }

  async function continueOrderDespiteAgeRestriction() {
    if (!ageRestrictionPending || creating) return;
    const payload = { ...ageRestrictionPending.payload, allowAgeRestricted: true };
    setCreating(true);
    try {
      await submitCreateOrder(payload);
      setAgeRestrictionPending(null);
    } catch (error) {
      if (presentCreateOrderWarning(error, payload)) return;
      notifyError(error instanceof Error ? error.message : "Order could not be created.");
    } finally { setCreating(false); }
  }

  const communityStockLoading = !communityStatus && !communityStatusError;
  const communityMembersLoading = Boolean(communityStatus?.configured && communityMembersCategory !== communityStockType && !communityStatusError);
  const communityStockConfigured = Boolean(communityStatus?.configured);
  const communityStockBadge = communityStockLoading
    ? { label: "Loading", variant: "secondary" as const }
    : communityStockConfigured
      ? { label: "Ready", variant: "success" as const }
      : { label: "Setup required", variant: "destructive" as const };
  const communityVisibleCategory = communityCategories.find((category) => category.id === communityStockType);
  const communityVisibleSummary = communityVisibleCategory?.summary ?? communityStatus?.categories?.[communityStockType] ?? {
    joined: 0,
    authorized: 0,
    ready: 0,
    alreadyMember: 0,
    failed: 0
  };
  const communityTotalUsers = communityVisibleSummary.authorized + communityVisibleSummary.failed;
  const communityCategoryRecords = (communityStatus?.recent ?? [])
    .filter((record) => record.stockType === communityStockType);
  const communityReconnectMembers = communityCategoryRecords.filter(record => selectedCommunityMemberIds.includes(record.id) && record.onlinerConnected && record.onlinerAccountId);
  const communityMemberQuery = communityMemberSearch.trim().replace(/^@/, "").toLowerCase();
  const communityVisibleRecords = communityCategoryRecords
    .filter((record) => !communityMemberQuery || [record.username, record.displayName, record.id]
      .some((value) => value?.toLowerCase().includes(communityMemberQuery)))
    .filter((record) => {
      const count = record.joinedServerCount ?? 0;
      if (communityServerFilter === "all") return true;
      if (communityServerFilter === "joined") return count > 0;
      return count === { zero: 0, one: 1, two: 2, three: 3 }[communityServerFilter];
    })
    .filter((record) => {
      if (communityMemberFilter === "active") return record.status !== "failed";
      if (communityMemberFilter === "inactive") return record.status === "failed";
      if (communityMemberFilter === "onliner") return record.onlinerConnected;
      if (communityMemberFilter === "onliner_failed") return record.onlinerConnected && record.onlinerConnectionState === "error";
      if (communityMemberFilter === "not_onliner") return !record.onlinerConnected;
      return true;
    })
    .sort((left, right) => {
      if (communityMemberSort !== "name") {
        const serverOrder = (left.joinedServerCount ?? 0) - (right.joinedServerCount ?? 0);
        if (serverOrder) return communityMemberSort === "servers_asc" ? serverOrder : -serverOrder;
      }
      const leftName = left.displayName || left.username;
      const rightName = right.displayName || right.username;
      const nameOrder = leftName.localeCompare(rightName, undefined, { sensitivity: "base", numeric: true });
      return nameOrder || left.id.localeCompare(right.id);
    });
  const communityPagination = paginate(communityVisibleRecords, communityMemberPage, communityMemberPageSize);
  const visibleCommunityRecords = communityPagination.items;
  const zeroServerCommunityRecords = communityVisibleRecords.filter((record) => (record.joinedServerCount ?? 0) === 0);

  const communityStockPanel = communityStockLoading ? <MembersStockSkeleton /> : (
    <div className="members-stock-workspace">
      <MembersStockHeader ready={communityCategories.reduce((sum, category) => sum + category.summary.ready, 0)} total={communityCategories.reduce((sum, category) => sum + category.summary.authorized + category.summary.failed, 0)} status={communityStockBadge.label !== "Ready" ? <Badge variant={communityStockBadge.variant}>{communityStockBadge.label}</Badge> : undefined} actions={<>
          <Button type="button" variant="secondary" size="sm" disabled={!communityStockConfigured || importingCommunityStock} onClick={() => { setStockTargetReady(false); setCommunityImportOpen(true); }}><UploadCloud className="h-3.5 w-3.5" />Import stock</Button>
          <Button type="button" variant="ghost" size="sm" disabled={!communityStockConfigured || !communityCategoryRecords.length || exportingCommunityStock} onClick={() => { setStockTargetReady(false); setCommunityExportOpen(true); }}>
            {exportingCommunityStock ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            {exportingCommunityStock ? "Exporting..." : "Export stock"}
          </Button>
          <Button type="button" size="sm" disabled={!communityStockConfigured || !communityVisibleCategory || addingCommunityAccount} onClick={() => communityVisibleCategory && beginAddingCommunityAccount(communityVisibleCategory)}>
              <UserPlus className="h-4 w-4" /> Add account
            </Button>
        </>} />
      <section className="members-stock-pools" aria-label="Member pools">
        <div className="members-stock-section-heading"><h3>Member pools<span>{communityCategories.length}</span></h3><Button type="button" size="sm" variant="accentGhost" disabled={!communityStockConfigured} onClick={beginCreatingCommunityCategory}><Plus className="h-3.5 w-3.5" />New category</Button></div>
        <div className="members-stock-categories">
          {communityCategories.map(category => {
            const hasStock = category.summary.authorized + category.summary.failed > 0;
            const CategoryIcon = getCommunityCategoryIcon(category.iconName);
            return <MembersStockCategory key={category.id} category={category} selected={communityStockType === category.id} icon={<CategoryIcon className="h-4 w-4" />} onSelect={() => {
              setCommunityStockType(category.id); setSelectedCommunityMemberIds([]); setExpandedCommunityMemberId(null);
              setCommunityMemberPage(1); setCommunityAccessTokens({}); setCommunityImportFile(null);
              if (communityImportInputRef.current) communityImportInputRef.current.value = "";
            }} indicators={<>
              {category.checkReplacementEnabled ? <span className="community-category-rule-indicator" title="Check Members replacement enabled" aria-label="Check Members replacement enabled"><RefreshCw aria-hidden="true" /></span> : null}
              {(category.joinMethods?.length ? category.joinMethods : ["create_invite", "experimental_join", "directly"]).map(method => {
                const MethodIcon = method === "experimental_join" ? ListChecks : method === "directly" ? UserPlus : Bot;
                const methodLabel = method === "experimental_join" ? "Experimental Join" : method === "directly" ? "Directly" : "Create Invite";
                return <span key={method} className="community-category-rule-indicator" title={methodLabel + " active"} aria-label={methodLabel + " active"}><MethodIcon aria-hidden="true" /></span>;
              })}
            </>} actions={<>                  <Button type="button" variant="ghost" size="icon-sm" title={`Move existing ${category.name} orders`} aria-label={`Move existing ${category.name} orders`} disabled={communityCategories.length < 2 || savingCommunityCategory} onClick={() => setCommunityOrderTransferSource(category)}><ArrowRightLeft className="h-3.5 w-3.5" /></Button>
                  <Button type="button" variant="ghost" size="icon-sm" title={`Edit ${category.name}`} onClick={() => beginEditingCommunityCategory(category)}><Settings2 className="h-3.5 w-3.5" /></Button>
                  <Button type="button" variant="dangerGhost" size="icon-sm" title={hasStock ? "Empty this category before deleting it" : `Delete ${category.name}`} disabled={hasStock || savingCommunityCategory} onClick={() => setCommunityCategoryPendingDeletion(category)}><Trash2 className="h-3.5 w-3.5" /></Button>
</>} />;
          })}
        </div>
      </section>
      <MembersStockSummary total={communityTotalUsers} available={communityVisibleSummary.ready} active={communityVisibleSummary.authorized} inactive={communityVisibleSummary.failed} />
      {communityStatusError ? <div className="app-panel-soft members-stock-load-error" role="alert"><span>{communityStatusError}</span><Button type="button" size="sm" variant="secondary" disabled={loadingCommunityStatus} onClick={() => void refreshCommunityStatus()}>Retry</Button></div> : !communityStockConfigured ? <div className="app-panel-soft members-stock-setup"><TriangleAlert className="h-4 w-4" />Members Stock bot is not configured.</div> : null}
      {communityMembersLoading ? <MembersStockListSkeleton /> : <section className="app-panel members-stock-list" aria-label="Stock members">
        <header className="members-stock-list-heading"><h3>{communityVisibleCategory?.name ?? "Stock"} members<Badge variant="secondary">{communityCategoryRecords.length.toLocaleString("en-US")}</Badge></h3><div><Button type="button" variant="secondary" size="xs"
            disabled={!zeroServerCommunityRecords.length || communityBulkAction !== null}
            title="Select all members with 0 servers matching the current filters, including unloaded rows"
            onClick={() => setSelectedCommunityMemberIds(zeroServerCommunityRecords.map((record) => record.id))}>
            <ListChecks className="h-3.5 w-3.5" />Select 0 servers ({zeroServerCommunityRecords.length})
          </Button><Button type="button" variant="secondary" size="sm" disabled={loadingCommunityStatus || communityStatus?.syncing || !communityStockConfigured || communityBulkAction !== null} onClick={() => void refreshCommunityStock()}>
              <RefreshCw className={`h-3.5 w-3.5 ${loadingCommunityStatus || communityStatus?.syncing ? "animate-spin" : ""}`} />
              {communityStatus?.syncing && communityStatus.syncProgress
                ? `Refreshing ${communityStatus.syncProgress.checked}/${communityStatus.syncProgress.total}`
                : "Refresh"}
            </Button></div></header>
        <div className="members-stock-filters">
          <label className="community-member-search">
            <Search className="h-3.5 w-3.5" aria-hidden="true" />
            <Input value={communityMemberSearch} placeholder="Search username, name or ID..." aria-label="Search stock members by username, display name or ID" onChange={(event) => {
              setCommunityMemberSearch(event.target.value);
              setCommunityMemberPage(1);
              setSelectedCommunityMemberIds([]);
            }} />
          </label>

          <FilterDropdown
            label="Member filter"
            showLabel={false}
            className="community-member-filter"
            value={communityMemberFilter}
            options={[
              { value: "all", label: `All members (${communityCategoryRecords.length})` },
              { value: "active", label: `Active (${communityCategoryRecords.filter((record) => record.status !== "failed").length})` },
              { value: "inactive", label: `Inactive (${communityCategoryRecords.filter((record) => record.status === "failed").length})` },
              { value: "onliner", label: `Onliner (${communityCategoryRecords.filter((record) => record.onlinerConnected).length})` },
              { value: "onliner_failed", label: `Onliner failed (${communityCategoryRecords.filter((record) => record.onlinerConnected && record.onlinerConnectionState === "error").length})` },
              { value: "not_onliner", label: `Not on Onliner (${communityCategoryRecords.filter((record) => !record.onlinerConnected).length})` }
            ]}
            onChange={(value) => {
              setCommunityMemberFilter(value as "all" | "active" | "inactive" | "onliner" | "onliner_failed" | "not_onliner");
              setSelectedCommunityMemberIds([]);
              setCommunityMemberPage(1);
            }}
          />
          <FilterDropdown
            label="Server count filter"
            showLabel={false}
            className="community-member-filter"
            value={communityServerFilter}
            options={[
              { value: "all", label: "All server counts" },
              { value: "zero", label: `0 servers (${communityCategoryRecords.filter((record) => (record.joinedServerCount ?? 0) === 0).length})` },
              { value: "one", label: `1 server (${communityCategoryRecords.filter((record) => record.joinedServerCount === 1).length})` },
              { value: "two", label: `2 servers (${communityCategoryRecords.filter((record) => record.joinedServerCount === 2).length})` },
              { value: "three", label: `3 servers (${communityCategoryRecords.filter((record) => record.joinedServerCount === 3).length})` },
              { value: "joined", label: `1+ servers (${communityCategoryRecords.filter((record) => (record.joinedServerCount ?? 0) > 0).length})` }
            ]}
            onChange={(value) => {
              setCommunityServerFilter(value as "all" | "zero" | "one" | "two" | "three" | "joined");
              setSelectedCommunityMemberIds([]);
              setCommunityMemberPage(1);
            }}
          />
          <FilterDropdown
            label="Sort members"
            showLabel={false}
            className="community-member-filter"
            value={communityMemberSort}
            options={[
              { value: "name", label: "Name · A–Z" },
              { value: "servers_asc", label: "Servers · Low to high" },
              { value: "servers_desc", label: "Servers · High to low" }
            ]}
            onChange={(value) => {
              setCommunityMemberSort(value as "name" | "servers_asc" | "servers_desc");
              setCommunityMemberPage(1);
            }}
          />

        </div>
        <div className="members-stock-selection"><label className="community-member-select-all">
            <input
              type="checkbox"
              aria-label="Select all filtered members"
              disabled={!communityVisibleRecords.length}
              checked={communityVisibleRecords.length > 0 && selectedCommunityMemberIds.length === communityVisibleRecords.length}
              ref={(element) => { if (element) element.indeterminate = selectedCommunityMemberIds.length > 0 && selectedCommunityMemberIds.length < communityVisibleRecords.length; }}
              onChange={(event) => setSelectedCommunityMemberIds(event.target.checked ? communityVisibleRecords.map((record) => record.id) : [])}
            />
            <span>{selectedCommunityMemberIds.length ? `${selectedCommunityMemberIds.length} selected` : `Select all · ${communityVisibleRecords.length}`}</span>
          </label><span>{!selectedCommunityMemberIds.length ? communityVisibleRecords.length.toLocaleString("en-US") + " matching members" : null}{selectedCommunityMemberIds.length ? <Button type="button" size="xs" variant="ghost" disabled={communityBulkAction !== null} onClick={() => setSelectedCommunityMemberIds([])}>Clear</Button> : null}</span></div>
        {selectedCommunityMemberIds.length > 0 ? <MembersStockBulkActions
          connection={<>
            <Button type="button" variant="secondary" size="sm"
              title="Connect selected accounts to Onliner using their saved tokens"
              disabled={!selectedCommunityMemberIds.length || communityBulkAction !== null || communityOnlinerActionId !== null || communityRichPresenceActionId !== null}
              onClick={beginConnectingSelectedCommunityMembers}>
              {communityBulkAction === "onliner_connect" ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <RadioTower className="h-3.5 w-3.5" />}
              {communityBulkAction === "onliner_connect" ? "Connecting..." : "Connect"}
            </Button>
            <Button type="button" variant="secondary" size="sm"
              title="Reconnect selected Onliner accounts using their assigned proxies"
              disabled={!communityReconnectMembers.length || communityBulkAction !== null || communityOnlinerActionId !== null || communityRichPresenceActionId !== null}
              onClick={() => void reconnectSelectedCommunityOnliner()}>
              {communityBulkAction === "onliner_reconnect" ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              {communityBulkAction === "onliner_reconnect" ? "Reconnecting..." : "Re-connect"}
            </Button>
            <Button type="button" variant="dangerGhost" size="sm"
              title="Disconnect selected accounts from Onliner and keep them in Members Stock"
              disabled={!selectedCommunityMemberIds.length || communityBulkAction !== null || communityOnlinerActionId !== null || communityRichPresenceActionId !== null}
              onClick={() => void disconnectSelectedCommunityOnliner()}>
              {communityBulkAction === "onliner_disconnect" ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Power className="h-3.5 w-3.5" />}
              {communityBulkAction === "onliner_disconnect" ? "Disconnecting..." : "Disconnect"}
            </Button>
          </>}
          transfer={<>
            <div className="community-member-transfer-actions">
              <FilterDropdown label="Transfer destination" showLabel={false} className="community-member-filter community-member-transfer-picker" value={communityTransferCategoryId} options={communityCategories.filter((category) => category.id !== communityStockType).map((category) => ({ value: category.id, label: `To: ${category.name}` }))} onChange={setCommunityTransferCategoryId} disabled={!communityCategories.some((category) => category.id !== communityStockType) || communityBulkAction !== null} />
              <Button type="button" variant="secondary" size="sm" disabled={!selectedCommunityMemberIds.length || !communityTransferCategoryId || communityBulkAction !== null} onClick={() => void transferSelectedCommunityMembers()}>
                {communityBulkAction === "transfer" ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : null}
                {communityBulkAction === "transfer" ? "Transferring..." : "Transfer"}
              </Button>
            </div>
          </>}
          remove={<Button type="button" variant="dangerGhost" size="sm" disabled={!selectedCommunityMemberIds.length || communityBulkAction !== null} onClick={() => setCommunityBulkDeleteOpen(true)}><Trash2 className="h-3.5 w-3.5" /> Delete selected</Button>}
          tokens={<>
            <Button type="button" variant="secondary" size="sm" title="Download selected access tokens as TXT" disabled={!selectedCommunityMemberIds.length || communityBulkAction !== null || exportingCommunityTokens !== null} onClick={() => void exportSelectedCommunityTokens("access")}>
              {exportingCommunityTokens === "access" ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />} Access tokens
            </Button>
            <Button type="button" variant="secondary" size="sm" title="Download selected user tokens as TXT" disabled={!selectedCommunityMemberIds.length || communityBulkAction !== null || exportingCommunityTokens !== null} onClick={() => void exportSelectedCommunityTokens("account")}>
              {exportingCommunityTokens === "account" ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />} User tokens
            </Button>
          </>}
          order={<>
            <Button type="button" variant="secondary" size="sm" title="Move selected to top" disabled={!selectedCommunityMemberIds.length || communityBulkAction !== null} onClick={() => void reorderSelectedCommunityMembers("top")}><ChevronsUp className="h-3.5 w-3.5" /> Top</Button>
            <Button type="button" variant="secondary" size="sm" title="Move selected up" disabled={!selectedCommunityMemberIds.length || communityBulkAction !== null} onClick={() => void reorderSelectedCommunityMembers("up")}><ChevronUp className="h-3.5 w-3.5" /> Up</Button>
            <Button type="button" variant="secondary" size="sm" title="Move selected down" disabled={!selectedCommunityMemberIds.length || communityBulkAction !== null} onClick={() => void reorderSelectedCommunityMembers("down")}><ChevronDown className="h-3.5 w-3.5" /> Down</Button>
            <Button type="button" variant="secondary" size="sm" title="Move selected to bottom" disabled={!selectedCommunityMemberIds.length || communityBulkAction !== null} onClick={() => void reorderSelectedCommunityMembers("bottom")}><ChevronsDown className="h-3.5 w-3.5" /> Bottom</Button>
          </>}
        /> : null}
        {communityVisibleRecords.length ? <>
          <div className="members-stock-member-scroll" role="list" aria-label="Members">
            {visibleCommunityRecords.map(record => {
              const revealedToken = communityAccessTokens[record.id];
              const revealedAccountToken = communityAccountTokens[record.id];
              return <MembersStockRow key={record.id} record={record} selected={selectedCommunityMemberIds.includes(record.id)} onSelect={selected => setSelectedCommunityMemberIds(current => selected ? [...current, record.id] : current.filter(id => id !== record.id))}
                open={expandedCommunityMemberId === record.id} onToggle={() => setExpandedCommunityMemberId(current => current === record.id ? null : record.id)}
                badges={<MembersStockBadges record={record} />} actions={<>
                  {record.onlinerConnected ? (
                    <Button
                      type="button"
                      size="icon-sm"
                      variant={record.onlinerRichPresenceEnabled === true ? "secondary" : "ghost"}
                      className="community-rich-presence-action"
                      title={`Turn Rich Presence ${record.onlinerRichPresenceEnabled === true ? "off" : "on"} without reconnecting`}
                      aria-label={`Turn Rich Presence ${record.onlinerRichPresenceEnabled === true ? "off" : "on"} for ${record.username}`}
                      disabled={communityOnlinerActionId !== null || communityRichPresenceActionId !== null || communityBulkAction !== null}
                      onClick={() => void toggleCommunityMemberRichPresence(record)}
                    >
                      {communityRichPresenceActionId === record.id
                        ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        : <Star className={`h-3.5 w-3.5 ${record.onlinerRichPresenceEnabled === true ? "fill-current" : ""}`} aria-hidden="true" />}
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    size="icon-sm"
                    variant={record.onlinerConnected ? "dangerGhost" : "secondary"}
                    title={record.onlinerConnected ? `Remove ${record.username} from Onliner` : `Connect ${record.username} to Onliner`}
                    aria-label={record.onlinerConnected ? `Remove ${record.username} from Onliner` : `Connect ${record.username} to Onliner`}
                    disabled={communityOnlinerActionId !== null || communityRichPresenceActionId !== null || communityBulkAction !== null}
                    onClick={() => record.onlinerConnected ? void disconnectCommunityMemberOnliner(record) : beginConnectingCommunityMemberToOnliner(record)}
                  >
                    {communityOnlinerActionId === record.id
                      ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      : record.onlinerConnected ? <Power className="h-3.5 w-3.5" aria-hidden="true" /> : <RadioTower className="h-3.5 w-3.5" aria-hidden="true" />}
                  </Button>
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="dangerGhost"
                    title={`Remove ${record.username} from Members Stock`}
                    aria-label={`Remove ${record.username} from Members Stock`}
                    disabled={removingCommunityUserId !== null || Boolean(record.reservedOrderId)}
                    onClick={() => setCommunityMemberPendingDeletion(record)}
                  >
                    {removingCommunityUserId === record.id
                      ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      : <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />}
                  </Button>
                </>}>
                <MembersStockMetadata accountId={record.id} authorizedAt={record.authorizedAt} />
                {record.details ? <p>{record.details}</p> : null}
                {record.onlinerConnected && record.onlinerLastError ? <div className="community-member-onliner-error"><TriangleAlert className="h-3.5 w-3.5" /><span>{record.onlinerLastError}</span></div> : null}
                <div className="members-stock-secrets">
                  <MembersStockSecret label="Access token" username={record.username} value={revealedToken?.accessToken} expiresAt={revealedToken?.expiresAt} busy={loadingCommunityAccessTokenId === record.id} disabled={loadingCommunityAccessTokenId !== null} onToggle={() => void toggleCommunityAccessToken(record)} onCopy={() => void copyCommunityAccessToken(record)} />
                  {record.hasStoredAccountToken ? <MembersStockSecret label="User token" username={record.username} value={revealedAccountToken} busy={loadingCommunityAccountTokenId === record.id} disabled={loadingCommunityAccountTokenId !== null} onToggle={() => void toggleCommunityAccountToken(record)} onCopy={() => void copyCommunityAccountToken(record)} /> : null}
                </div>
              </MembersStockRow>;
            })}
          </div>
          <div className="members-stock-list-footer"><ListPagination {...communityPagination} onChange={setCommunityMemberPage} onPageSizeChange={setCommunityMemberPageSize} label="Member stock pages" /></div>
        </> : <div className="stock-empty-state"><Users className="h-6 w-6" /><strong>{communityStatusError && communityMembersCategory !== communityStockType ? "Members could not be loaded" : communityCategoryRecords.length ? "No matching members" : "No members in this pool"}</strong><span>{communityCategoryRecords.length ? "No members match the selected filters." : communityVisibleCategory?.name ?? "Members Stock"}</span></div>}
      </section>}
      {communityImportOpen ? <MembersStockImportDialog category={communityVisibleCategory?.name ?? "Selected category"} busy={importingCommunityStock} onClose={() => setCommunityImportOpen(false)}><form onSubmit={handleImportCommunityStock} className="community-stock-import"><OAuthBotTargetField value={stockAuthorizationBotId} onChange={setStockAuthorizationBotId} defaultName={communityStatus?.bot?.name} disabled={importingCommunityStock} onReadyChange={setStockTargetReady} /><input
          ref={communityImportInputRef}
          id="community-oauth-stock-file"
          className="sr-only"
          type="file"
          accept=".json,application/json"
          disabled={!communityStockConfigured || importingCommunityStock}
          onChange={(event) => setCommunityImportFile(event.target.files?.[0] ?? null)}
        />

        <div className="community-stock-import-actions">
          {communityImportFile ? <span className="community-stock-import-file"><FileJson className="h-3.5 w-3.5" /><strong>{communityImportFile.name}</strong><small>{Math.max(0.1, communityImportFile.size / 1024).toFixed(1)} KB</small><button type="button" aria-label="Clear selected file" onClick={() => { setCommunityImportFile(null); if (communityImportInputRef.current) communityImportInputRef.current.value = ""; }}><X className="h-3 w-3" /></button></span> : null}
          <Button autoFocus type="button" variant="secondary" disabled={!communityStockConfigured || importingCommunityStock} onClick={() => communityImportInputRef.current?.click()}>
            <FileJson className="h-4 w-4" /> {communityImportFile ? "Change JSON" : "Choose JSON"}
          </Button>
          <Button type="submit" disabled={!communityStockConfigured || !communityImportFile || importingCommunityStock || !stockTargetReady}>
            {importingCommunityStock ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <UploadCloud className="h-4 w-4" />}
            {importingCommunityStock && communityImportProgress
              ? `Importing ${communityImportProgress.processed}/${communityImportProgress.total}`
              : importingCommunityStock ? "Validating & importing..." : "Import stock"}
          </Button>
</div></form></MembersStockImportDialog> : null}
      {communityExportOpen ? <BotSettingsDialog title="Export OAuth accounts" busy={exportingCommunityStock} onClose={() => setCommunityExportOpen(false)}>
        <form onSubmit={event => { event.preventDefault(); void handleExportCommunityStock(); }}>
          <div className="settings-card-body"><p className="settings-field-note">{communityVisibleCategory?.name ?? "Selected category"} · JSON export</p><OAuthBotTargetField value={stockAuthorizationBotId} onChange={setStockAuthorizationBotId} defaultName={communityStatus?.bot?.name} disabled={exportingCommunityStock} onReadyChange={setStockTargetReady} /></div>
          <footer className="settings-card-footer"><Button type="button" variant="secondary" size="sm" disabled={exportingCommunityStock} onClick={() => setCommunityExportOpen(false)}>Cancel</Button><Button type="submit" variant="secondary" size="sm" disabled={!stockTargetReady || exportingCommunityStock}>{exportingCommunityStock ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}Export stock</Button></footer>
        </form>
      </BotSettingsDialog> : null}
    </div>
  );
  const showManageSkeleton = refreshingManage && !orders.length;
  const waitingForInitialOnlinerData = activeTab === "onliner" && (
    !onlinerSnapshot ||
    (onlinerSnapshot.accounts.length === 0 && onlinerSnapshot.worker?.status !== "online")
  );
  const onlinerNextConnectionSeconds = onlinerSnapshot?.nextConnectionAt
    ? Math.max(0, Math.ceil((new Date(onlinerSnapshot.nextConnectionAt).getTime() - onlinerCountdownNow) / 1_000))
    : null;
  const sortedOnlinerAccounts = useMemo(() => {
    const search = onlinerAccountSearch.trim().toLowerCase();
    return (onlinerSnapshot?.accounts ?? [])
      .filter((account) => onlinerAccountFilter === "all" || account.connectionState === onlinerAccountFilter)
      .filter((account) => onlinerPresenceFilter === "all" || account.richPresenceEnabled === (onlinerPresenceFilter === "on"))
      .filter((account) => !search || [account.bot?.username, account.bot?.tag, account.bot?.id, account.id]
        .some((value) => value?.toLowerCase().includes(search)))
      .sort((left, right) => Number(right.connectionState === "reconnecting") - Number(left.connectionState === "reconnecting"));
  }, [onlinerSnapshot?.accounts, onlinerAccountSearch, onlinerAccountFilter, onlinerPresenceFilter]);
  useEffect(() => { setOnlinerAccountPage(1); setSelectedOnlinerAccountIds([]); }, [onlinerAccountSearch, onlinerAccountFilter, onlinerPresenceFilter]);
  useEffect(() => {
    const existing = new Set(onlinerSnapshot?.accounts.map((account) => account.id) ?? []);
    setSelectedOnlinerAccountIds((ids) => ids.filter((id) => existing.has(id)));
  }, [onlinerSnapshot?.accounts]);
  const onlinerPagination = paginate(sortedOnlinerAccounts, onlinerAccountPage, onlinerAccountPageSize);
  const filteredOnlinerProxies = useMemo(() => {
    const search = onlinerProxySearch.trim().toLowerCase();
    const isIssue = (proxy: DiscordOnlinerProxyDetail) => ["issue", "cooling"].includes(getOnlinerProxyStatus(proxy));
    return onlinerProxyDetails
      .filter((proxy) => onlinerProxyFilter === "all" || getOnlinerProxyStatus(proxy) === onlinerProxyFilter)
      .filter((proxy) => !search || [formatOnlinerProxyLabel(proxy.proxy), proxy.countryName, proxy.countryCode]
        .some((value) => value?.toLowerCase().includes(search)))
      .sort((left, right) => Number(isIssue(left)) - Number(isIssue(right)));
  }, [onlinerProxyDetails, onlinerProxyFilter, onlinerProxySearch]);
  const visibleOnlinerAccounts = onlinerPagination.items;
  const selectedOnlinerAccountSet = new Set(selectedOnlinerAccountIds);
  const onlinerAccountsBusy = Boolean(onlinerBulkAction || removingOnlinerAccountId || reconnectingOnlinerAccountId || changingOnlinerProxyId || savingOnlinerAccount || onlinerControlAction);
  const selectedOnlinerPageCount = visibleOnlinerAccounts.filter((account) => selectedOnlinerAccountSet.has(account.id)).length;
  const visibleGatewayLogs = (onlinerConsoleView === "issues" ? onlinerIssueLogs : onlinerSnapshot?.logs ?? [])
    .filter((entry) => isVisibleGatewayConsoleLog(entry.message));

  return (
    <div className="relative">
      <TimedReveal
        key={activeTab}
        fallback={<HomePageSkeleton tab={activeTab} />}
        delay={PAGE_SKELETON_DELAY}
        hold={waitingForInitialOnlinerData}
        maxDelay={activeTab === "onliner" ? ONLINER_SKELETON_MAX_DELAY : undefined}
      >
        <div className="space-y-5 tab-slide-in">
        {activeTab === "create" ? (
          <>
            <header className="page-heading">
              <div>
                <p className={labelClass}>Create</p>
                <h1 className="page-title">New order</h1>
                <p className="app-copy page-copy">Member and Boost deliveries.</p>
              </div>
            </header>

            <section className={`${shell} p-5 sm:p-6`}>
              <div className="mb-6 flex items-center gap-4">
                <div className="flex items-center gap-3">
                  <span className="stat-icon" aria-hidden="true">
                    <Plus className="h-4 w-4" />
                  </span>
                  <div>
                    <p className={labelClass}>Order setup</p>
                    <h2 className="app-title mt-1 text-xl">Configure order</h2>
                  </div>
                </div>
              </div>

              <form onSubmit={handleCreateOrder} className="grid gap-6">
                <div className="grid gap-4 md:grid-cols-2">
                  <fieldset className="service-selector md:col-span-2">
                    <legend className="sr-only">Service category</legend>
                    <div className="service-selector-heading">
                      <div>
                        <span className={fieldLabelClass}>Choose service</span>
                        <p className="service-selector-copy">Members or Boosts.</p>
                      </div>
                      <span className="service-selector-count">2 services</span>
                    </div>
                    <div className="service-grid service-grid-compact choose-service-grid">
                      {[
                        { value: "community", title: "Members", description: "Connected OAuth stock", icon: Users },
                        { value: "boosts", title: "Boosts", description: "Join + boost delivery", icon: boostServiceOption?.icon ?? Plus }
                      ].map((option, index) => {
                        const Icon = option.icon;
                        const selected = option.value === "boosts"
                          ? selectedIsBoost
                          : selectedIsCommunity;

                        return (
                          <label key={option.value} className={`service-option ${selected ? "is-selected" : ""}`} data-service={option.value}>
                            <input
                              className="sr-only"
                              type="radio"
                              name="serviceCategory"
                              value={option.value}
                              checked={selected}
                              onChange={() =>
                                setForm((current) => ({
                                  ...current,
                                  service: option.value === "boosts"
                                    ? "DCORD-BOOSTS"
                                    : "COMMUNITY-OFFLINE",
                                  communityCategoryId: option.value === "community" ? (communityCategories[0]?.id ?? current.communityCategoryId) : current.communityCategoryId,
                                  communityMultiCategory: option.value === "community" ? false : current.communityMultiCategory,
                                  communityCategoryAmounts: option.value === "community" && communityCategories[0]
                                    ? { [communityCategories[0].id]: Math.max(1, Math.min(100, communityCategories[0].summary.ready || 1)) }
                                    : current.communityCategoryAmounts,
                                  amount: option.value === "boosts" ? 2 : option.value === "community" ? Math.max(1, Math.min(100, communityCategories[0]?.summary.ready ?? 1)) : 100,
                                  delay: option.value === "community" ? current.communityCustomDelay : current.delay,
                                  communitySpeedProfile: option.value === "community" ? "custom" : current.communitySpeedProfile,
                                }))
                              }
                            />
                            <span className="service-option-head" aria-hidden="true">
                              <span className="service-option-icon">
                                <Icon className="h-5 w-5" />
                              </span>
                              <span className="service-option-state">
                                {selected ? (
                                  <>
                                    <Check className="h-3 w-3" />
                                    Selected
                                  </>
                                ) : (
                                  String(index + 1).padStart(2, "0")
                                )}
                              </span>
                            </span>
                            <span className="service-option-title">{option.title}</span>
                            <span className="service-option-description">{option.description}</span>
                            <span className="service-option-code">{option.value}</span>
                          </label>

                        );
                      })}
                    </div>
                  </fieldset>

                  {selectedIsCommunity ? (
                    <fieldset className="service-selector md:col-span-2">
                      <legend className="sr-only">Members 2 service</legend>
                      <div className="service-selector-heading">
                        <div>
                          <span className={fieldLabelClass}>Stock category</span>
                          <p className="service-selector-copy">Stock category for this order.</p>
                        </div>
                        <div className="community-category-heading-actions">
                          <span className="service-selector-count">{communityCategories.length} categories</span>
                          <button
                            type="button"
                            className={form.communityMultiCategory ? "is-selected" : ""}
                            aria-pressed={form.communityMultiCategory}
                            onClick={() => setForm((current) => {
                              if (current.communityMultiCategory) {
                                const firstSelectedId = Object.keys(current.communityCategoryAmounts).find((categoryId) => Number(current.communityCategoryAmounts[categoryId]) > 0)
                                  ?? current.communityCategoryId;
                                const amount = Math.max(1, Number(current.communityCategoryAmounts[firstSelectedId]) || current.amount);
                                return { ...current, communityMultiCategory: false, communityCategoryId: firstSelectedId, amount };
                              }
                              return {
                                ...current,
                                communityMultiCategory: true,
                                communityCategoryAmounts: { [current.communityCategoryId]: current.amount }
                              };
                            })}
                          >
                            {form.communityMultiCategory ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                            Multiple categories
                          </button>
                        </div>
                      </div>
                      <div className="service-grid community-mode-grid">
                        {communityCategories.map((category) => {
                          const Icon = getCommunityCategoryIcon(category.iconName);
                          const categoryAmount = form.communityMultiCategory ? Number(form.communityCategoryAmounts[category.id] ?? 0) : form.amount;
                          const selected = form.communityMultiCategory ? categoryAmount > 0 : form.communityCategoryId === category.id;
                          const ready = category.summary.ready;
                          const available = communityAvailability[category.id] ?? ready;
                          return (
                            <div key={category.id} className={`community-category-choice ${selected && form.communityMultiCategory ? "is-expanded" : ""}`} style={getCommunityCategoryAppearance(category.colorKey)}>
                            <label className={`service-option ${selected ? "is-selected" : ""}`} data-service="COMMUNITY-CATEGORY" style={getCommunityCategoryAppearance(category.colorKey)}>
                              <input
                                className="sr-only"
                                type={form.communityMultiCategory ? "checkbox" : "radio"}
                                name="communityService"
                                value={category.id}
                                checked={selected}
                                onChange={() => {
                                  availabilityRequestRef.current += 1;
                                  setAvailability("");
                                  setAvailabilityMaximum(null);
                                  setForm((current) => {
                                    if (!current.communityMultiCategory) {
                                      return {
                                        ...current,
                                        service: "COMMUNITY-OFFLINE",
                                        communityCategoryId: category.id,
                                        amount: Math.max(1, Math.min(current.amount, available || 1))
                                      };
                                    }
                                    const nextAmounts = { ...current.communityCategoryAmounts };
                                    if (Number(nextAmounts[category.id] ?? 0) > 0) delete nextAmounts[category.id];
                                    else nextAmounts[category.id] = Math.max(1, Math.min(50, available || 1));
                                    const total = Object.values(nextAmounts).reduce((sum, value) => sum + (Number(value) || 0), 0);
                                    return {
                                      ...current,
                                      service: "COMMUNITY-OFFLINE",
                                      communityCategoryId: Object.keys(nextAmounts)[0] ?? category.id,
                                      communityCategoryAmounts: nextAmounts,
                                      amount: total
                                    };
                                  });
                                }}
                              />
                              <span className="service-option-head" aria-hidden="true">
                                <span className="service-option-icon"><Icon className="h-5 w-5" /></span>
                                <span className="service-option-state">{selected ? <><Check className="h-3 w-3" /> Selected</> : "Select"}</span>
                              </span>
                              <span className="service-option-title">{category.name}</span>
                              <span className="service-option-description">{ready} members ready in stock</span>
                              <span className="community-service-option-footer">
                                <span className="service-option-code service-option-code-badge"><span>{ready} MEMBERS</span></span>
                                <span className="service-option-code">{category.isPeriodic ? "Period based" : "No expiration"}</span>
                              </span>
                            </label>
                            {selected && form.communityMultiCategory ? (
                              <label className="community-category-drawer">
                                <span>
                                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span><strong>Order amount</strong><small>{available} available</small></span>
                                </span>
                                <input
                                  type="number"
                                  min={1}
                                  max={Math.max(1, available)}
                                  value={categoryAmount}
                                  onChange={(event) => {
                                    const nextAmount = Math.max(1, Math.min(Number(event.target.value) || 1, Math.max(1, available)));
                                    setForm((current) => {
                                      const nextAmounts = { ...current.communityCategoryAmounts, [category.id]: nextAmount };
                                      return { ...current, communityCategoryAmounts: nextAmounts, amount: Object.values(nextAmounts).reduce((sum, value) => sum + (Number(value) || 0), 0) };
                                    });
                                  }}
                                />
                              </label>
                            ) : null}
                            </div>
                          );
                        })}
                        {!communityCategories.length ? <p className="service-selector-copy">Create a Members Stock category before placing an order.</p> : null}
                      </div>
                    </fieldset>
                  ) : null}

                  {selectedIsMacBoosts ? <MacBoostsStockField stock={macBoosts.stock} loading={macBoostsLoading} error={macBoosts.stockError}
                    selected={macBoostsProduct?.id} disabled={creating} onSelect={setMacBoostType} onRefresh={macBoosts.refreshStock}
                    onOpenReceipt={macBoosts.requestId ? () => macBoosts.setReceiptOpen(true) : undefined} /> : selectedIsBoost ? (
                    <fieldset className="service-selector md:col-span-2">
                      <legend className="sr-only">Boost stock source</legend>
                      <div className="service-selector-heading">
                        <div>
                          <span className={fieldLabelClass}>Boost stock source</span>
                          <p className="service-selector-copy">{selectedIsSolarix ? "SolarixAIO stock for this order." : "Stock pool for this order."}</p>
                        </div>
                        <span className="service-selector-count">{selectedIsSolarix ? 2 : 3} stock options</span>
                      </div>
                      <div className="service-grid boost-duration-grid">
                        {([{ duration: 1, pool: "regular" }, { duration: 3, pool: "regular" }, { duration: 1, pool: "rotating" }] as const)
                          .filter(({ pool }) => !selectedIsSolarix || pool === "regular").map(({ duration, pool }, index) => {
                          const selected = form.duration === duration && form.boostStockPool === pool;
                          const solarixTier = selectedIsSolarix ? solarix?.stock?.tiers.find(tier => tier.duration === (duration === 3 ? "3m" : "1m")) : undefined;
                          const tokenStock = selectedIsSolarix ? solarixTier?.tokens : pool === "rotating" ? rotatingOrderCapacity / 2 : duration === 3 ? boostStock.threeMonth : boostStock.oneMonth;
                          const boostCapacity = selectedIsSolarix ? solarixTier?.boosts : (tokenStock ?? 0) * 2;
                          const requiredTokens = Math.max(1, Math.ceil((Number(form.amount) || 0) / 2));

                          return (
                            <div key={`${pool}-${duration}`} className={`community-category-choice boost-stock-choice${selected && pool === "rotating" ? " is-expanded" : ""}`}>
                            <label
                              className={`service-option ${selected ? "is-selected" : ""}`}
                              data-service={pool === "rotating" ? "boost-rotating" : duration === 3 ? "boost-duration-3" : "boost-duration-1"}
                            >
                              <input
                                className="sr-only"
                                type="radio"
                                name="boostDuration"
                                value={`${pool}-${duration}`}
                                checked={selected}
                                disabled={selectedIsSolarix && (solarixLoading || Boolean(solarix?.error) || !solarixTier)}
                                onChange={() =>
                                  setForm((current) => {
                                    const nextCapacity = boostCapacity ?? 0;
                                    const nextAmount = nextCapacity > 0 ? Math.min(current.amount, nextCapacity) : current.amount;
                                    return {
                                      ...current,
                                      duration: duration as 1 | 3,
                                      boostStockPool: pool,
                                      boostProvider: pool === "rotating" ? "salta7" : current.boostProvider,
                                      amount: nextAmount,
                                    };
                                  })
                                }
                              />
                              <span className="service-option-head" aria-hidden="true">
                                <span className="service-option-icon">
                                  <span className="text-sm font-semibold">{pool === "rotating" ? "RD" : `${duration}M`}</span>
                                </span>
                                <span className="service-option-state">
                                  {selected ? (
                                    <>
                                      <Check className="h-3 w-3" />
                                      Selected
                                    </>
                                  ) : (
                                    String(index + 1).padStart(2, "0")
                                  )}
                                </span>
                              </span>
                              <span className="service-option-title">{pool === "rotating" ? "Rotating" : `${duration} Month`}</span>
                              <BoostStockCounts loading={solarixLoading} tokens={tokenStock} boosts={boostCapacity} requiredTokens={requiredTokens} />
                            </label>
                            {selected && pool === "rotating" ? <RotatingDurationField value={form.rotatingDurationDays} disabled={creating} onChange={rotatingDurationDays => {
                              availabilityRequestRef.current += 1;
                              setAvailability("");
                              setAvailabilityMaximum(null);
                              setForm(current => ({ ...current, rotatingDurationDays }));
                            }} /> : null}
                            </div>
                          );
                        })}
                      </div>
                      {selectedIsSolarix && solarix?.error ? <div className="settings-load-error app-panel-soft mt-3" role="alert"><span>{solarix.error}</span><Button type="button" variant="secondary" size="xs" onClick={refreshSolarixStock}>Retry stock</Button></div> : null}
                      {selectedIsSolarix && !solarixLoading && solarix?.stock && !solarix.error ? <p className="settings-field-note">Stock checked at {new Date(solarix.stock.checkedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}. <Button type="button" variant="link" size="xs" onClick={refreshSolarixStock}>Refresh stock</Button></p> : null}
                    </fieldset>
                  ) : null}

                  {selectedIsBoost ? (
                    <div className="boost-order-block md:col-span-2">
                      <div className="boost-order-section-heading">
                        <div>
                          <span className={fieldLabelClass}>Boost details</span>
                          <p className="service-selector-copy">Set the boost amount and target server invite.</p>
                        </div>
                      </div>
                      <div className="boost-order-panel">
                        <BoostServiceField rotating={form.boostStockPool === "rotating"} useProxy={form.boostStockPool !== "rotating"} value={form.boostProvider} disabled={creating} onChange={boostProvider => setForm(current => {
                          const evenAmount = current.amount + current.amount % 2;
                          return { ...current, boostProvider: current.boostStockPool === "rotating" ? "salta7" : boostProvider,
                            amount: boostProvider === "macboosts" ? Math.min(MACBOOSTS_MAX_AMOUNT, evenAmount) : evenAmount };
                        })} />
                        <div className="boost-order-grid">
                          <div className="boost-order-field">
                            <span className="boost-order-label">Number of Boosts</span>
                            <div className="boost-amount-control">
                              <button
                                type="button"
                                aria-label="Decrease boosts"
                                disabled={selectedIsMacBoosts && form.amount <= boostAmountStep}
                                onClick={() => setForm((current) => {
                                  const amount = Math.max(boostAmountStep, current.amount - boostAmountStep);
                                  return { ...current, amount };
                                })}
                              >
                                <Minus className="h-4 w-4" aria-hidden="true" />
                              </button>
                              <div className="boost-amount-value" aria-live="polite">{form.amount}</div>
                              <button
                                type="button"
                                aria-label="Increase boosts"
                                disabled={selectedBoostCapacity <= 0 || form.amount >= selectedBoostCapacity}
                                onClick={() =>
                                  setForm((current) => {
                                    const amount = Math.min(Math.max(boostAmountStep, selectedBoostCapacity), current.amount + boostAmountStep);
                                    return { ...current, amount };
                                  })
                                }
                              >
                                <Plus className="h-4 w-4" aria-hidden="true" />
                              </button>
                            </div>
                          </div>

                          <div className="boost-order-field">
                            <label className="boost-order-label" htmlFor="boost-order-invite">{convertedBoostServerId ? "Server ID" : "Server Invite"}</label>
                            <div className="boost-invite-control">
                              {convertedBoostServerId ? null : <span>discord.gg/</span>}
                              <input
                                id="boost-order-invite"
                                className={convertedBoostServerId ? "col-span-full" : undefined}
                                value={convertedBoostServerId ?? form.serverId}
                                aria-describedby={convertedBoostServerId ? "boost-order-delivery-invite" : undefined}
                                onChange={(event) => updateOrderInvite(event.target.value)}
                                onBlur={() => setCommittedOrderTarget(orderInvite)}
                                onPaste={handleOrderInvitePaste}
                                onKeyDown={handleOrderInviteKeyDown}
                                placeholder="yourcode"
                                required
                              />
                            </div>
                            {convertedBoostServerId ? (
                              <>
                                <small id="boost-order-delivery-invite" className="app-copy break-all text-xs">Delivery invite discord.gg/{orderInvite}</small>
                                {convertedGuildChecks ? <DiscordGuildChecks {...convertedGuildChecks} /> : null}
                              </>
                            ) : canConvertBoostInvite && boostInviteConversionError?.invite === orderInvite ? (
                              <small className="app-copy text-xs" role="status">{boostInviteConversionError.message}</small>
                            ) : null}
                          </div>

                          {form.boostProvider === "dcord" && form.boostStockPool !== "rotating" ? <label className="boost-proxy-toggle is-enabled">
                            <input
                              type="checkbox"
                              checked
                              disabled
                            />
                            <span><ShieldCheck className="h-4 w-4" aria-hidden="true" /></span>
                            <strong>One-time proxy required</strong>
                            <small>{dcordProxyCount ? `${dcordProxyCount} available; one is consumed per token` : "No proxies saved"}</small>
                          </label> : null}

                          {!usesProviderStock ? <label className={`boost-proxy-toggle ${form.isEldoradoSale ? "is-enabled" : ""}`}>
                            <input type="checkbox" checked={form.isEldoradoSale} onChange={(event) => setForm((current) => ({ ...current, isEldoradoSale: event.target.checked }))} />
                            <span><Star className="h-4 w-4" aria-hidden="true" /></span>
                            <strong>Eldorado sale?</strong>
                            <small>Show Eldorado promotion on the customer monitor.</small>
                          </label> : null}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="boost-order-block md:col-span-2">
                      <div className="boost-order-section-heading">
                        <div>
                          <span className={fieldLabelClass}>Member details</span>
                          <p className="service-selector-copy">Set the member amount, invite, and delivery timing.</p>
                        </div>
                      </div>
                      <div className="boost-order-panel">
                        {selectedIsCommunity ? (
                          <>
                            <div className="community-join-method-field">
                              <div className="community-speed-profile-copy">
                                <span className="boost-order-label">Join method</span>
                                <small>Member delivery method.</small>
                              </div>
                              <div className="community-join-method-options" role="radiogroup" aria-label="Join method">
                                <button
                                  type="button"
                                  role="radio"
                                  aria-checked={form.communityJoinMethod === "create_invite"}
                                  disabled={!selectedCommunityJoinMethods.includes("create_invite")}
                                  className={form.communityJoinMethod === "create_invite" ? "is-selected" : ""}
                                  onClick={() => setForm((current) => ({ ...current, communityJoinMethod: "create_invite" }))}
                                >
                                  <Bot className="h-4 w-4" aria-hidden="true" />
                                  <span><strong>Create Invite</strong><small>Bot Invite · Create Invite only</small></span>
                                  {form.communityJoinMethod === "create_invite" ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : null}
                                </button>
                                <button
                                  type="button"
                                  role="radio"
                                  aria-checked={form.communityJoinMethod === "experimental_join"}
                                  disabled={!selectedCommunityJoinMethods.includes("experimental_join")}
                                  className={form.communityJoinMethod === "experimental_join" ? "is-selected" : ""}
                                  onClick={() => setForm((current) => ({ ...current, communityJoinMethod: "experimental_join" }))}
                                >
                                  <ListChecks className="h-4 w-4" aria-hidden="true" />
                                  <span><strong>Experimental Join</strong><small>Apply to Join · Bot approves requests</small></span>
                                  {form.communityJoinMethod === "experimental_join" ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : null}
                                </button>
                                <button
                                  type="button"
                                  role="radio"
                                  aria-checked={form.communityJoinMethod === "directly"}
                                  disabled={!selectedCommunityJoinMethods.includes("directly")}
                                  className={form.communityJoinMethod === "directly" ? "is-selected" : ""}
                                  onClick={() => setForm((current) => ({ ...current, communityJoinMethod: "directly" }))}
                                >
                                  <UserPlus className="h-4 w-4" aria-hidden="true" />
                                  <span><strong>Directly</strong><small>Dcord or Salta7 · No bot required</small></span>
                                  {form.communityJoinMethod === "directly" ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : null}
                                </button>
                              </div>
                              {!selectedCommunityJoinMethods.length ? (
                                <p className="community-experimental-join-note">
                                  <TriangleAlert className="h-3.5 w-3.5" aria-hidden="true" />
                                  Selected categories have no shared join method.
                                </p>
                              ) : null}
                              {form.communityJoinMethod === "experimental_join" ? (
                                <p className="community-experimental-join-note">
                                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                                  Requires Manage Server, Kick Members and Create Invite permissions.
                                </p>
                              ) : null}
                              {form.communityJoinMethod === "directly" ? (
                                <p className="community-experimental-join-note">
                                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                                  {form.directJoinProvider === "dcord" ? "Uses Dcord Join API with the account's assigned Onliner proxy." : "Joins your stock accounts through Salta7 without a bot."}
                                </p>
                              ) : null}
                            </div>

                            {form.communityJoinMethod === "directly" ? <BoostServiceField purpose="join" value={form.directJoinProvider} disabled={creating} onChange={directJoinProvider => setForm(current => ({ ...current, directJoinProvider }))} /> : null}

                            <div className="community-speed-profile-field">
                              <div className="community-speed-profile-copy">
                                <span className="boost-order-label">Delivery speed</span>
                                <small>Time between member joins.</small>
                              </div>
                              <CommunitySpeedProfileOptions creation value={form.communitySpeedProfile} disabled={creating}
                                onChange={(communitySpeedProfile, delay) => setForm(current => ({ ...current, delay, communitySpeedProfile }))}>
                                <label className={`community-speed-custom-option ${form.communitySpeedProfile === "custom" ? "is-selected" : ""}`}>
                                  <Settings2 className="h-4 w-4" aria-hidden="true" />
                                  <span className="community-speed-option-copy"><strong>Custom</strong><small>Exact delay</small></span>
                                  <span className="community-speed-custom-control">
                                    <input
                                      type="number"
                                      min={1}
                                      max={1200}
                                      value={form.communityCustomDelay}
                                      aria-label="Custom delay in seconds"
                                      onFocus={() => setForm((current) => ({ ...current, delay: current.communityCustomDelay, communitySpeedProfile: "custom" }))}
                                      onChange={(event) => {
                                        const delay = Number(event.target.value) || 1;
                                        setForm((current) => ({ ...current, delay, communityCustomDelay: delay, communitySpeedProfile: "custom" }));
                                      }}
                                    />
                                    <em>s</em>
                                  </span>
                                </label>
                              </CommunitySpeedProfileOptions>
                            </div>

                          </>
                        ) : null}
                        <div className={`boost-order-grid members-order-grid ${selectedIsCommunity ? "is-community" : ""} ${selectedIsCommunity && selectedCommunityHasPeriodic ? "is-periodic" : ""}`}>
                          <div className="boost-order-field">
                            <span className="boost-order-label">Number of Members</span>
                            <input
                              className="boost-number-input"
                              type="number"
                              min={1}
                              max={selectedIsCommunity ? Math.max(1, selectedCommunityOrderLimit) : undefined}
                              value={form.amount}
                              readOnly={selectedIsCommunity && form.communityMultiCategory}
                              onChange={(event) => {
                                if (selectedIsCommunity && form.communityMultiCategory) return;
                                const requested = Math.max(1, Number(event.target.value) || 1);
                                const amount = selectedIsCommunity ? Math.min(requested, Math.max(1, selectedCommunityOrderLimit)) : requested;
                                setForm((current) => ({ ...current, amount }));
                              }}
                            />
                          </div>

                          <div className="boost-order-field">
                            <label className="boost-order-label" htmlFor="members-order-invite">{orderTargetIsServerId ? "Server ID" : "Server Invite"}</label>
                            <div className="boost-invite-control">
                              {orderTargetIsServerId ? null : <span>discord.gg/</span>}
                              <input
                                id="members-order-invite"
                                className={orderTargetIsServerId ? "col-span-full" : undefined}
                                value={convertedOrderServerId ?? form.serverId}
                                onChange={(event) => updateOrderInvite(event.target.value)}
                                onBlur={() => setCommittedOrderTarget(orderInvite)}
                                onPaste={handleOrderInvitePaste}
                                onKeyDown={handleOrderInviteKeyDown}
                                placeholder={canConvertOrderInvite ? "yourcode or server ID" : "yourcode"}
                                required
                              />
                            </div>
                            {convertedOrderServerId && convertedGuildChecks ? <DiscordGuildChecks {...convertedGuildChecks} /> : null}
                          </div>


                          {selectedIsCommunity && selectedCommunityHasPeriodic ? (
                            <div className="boost-order-field community-order-month-field">
                              <span className="boost-order-label">Month</span>
                              <div className="community-order-month-options" aria-label="Order support period">
                                {[1, 2, 3, 4, 5, 6].map((month) => (
                                  <button key={month} type="button" title={`${month} month${month === 1 ? "" : "s"}`} aria-pressed={form.communityDurationMonths === month} className={form.communityDurationMonths === month ? "is-selected" : ""} onClick={() => setForm((current) => ({ ...current, communityDurationMonths: month }))}>{month}</button>
                                ))}
                              </div>
                            </div>
                          ) : null}

                          {selectedIsCommunity && selectedCommunityHasReactions ? <OrderReactionOption enabled={form.communityReactions} memberCount={Number(form.amount)} dailyLimit={form.communityReactionLimit}
                            onEnabledChange={(enabled) => setForm((current) => ({ ...current, communityReactions: enabled, communityReactionLimit: enabled && current.amount >= 500 ? 100 : current.communityReactionLimit }))}
                            onDailyLimitChange={(limit) => setForm((current) => ({ ...current, communityReactionLimit: limit }))} /> : null}



                          <label className={`boost-proxy-toggle ${form.isEldoradoSale ? "is-enabled" : ""}`}>
                            <input type="checkbox" checked={form.isEldoradoSale} onChange={(event) => setForm((current) => ({ ...current, isEldoradoSale: event.target.checked }))} />
                            <span><Star className="h-4 w-4" aria-hidden="true" /></span>
                            <strong>Eldorado sale?</strong>
                            <small>Show Eldorado promotion on the customer monitor.</small>
                          </label>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap gap-3">
                  <Button className="min-w-[150px] px-4 py-2.5 max-sm:w-full" type="submit" disabled={creating || !selectedCanCreate}>
                    {creating ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Plus className="h-4 w-4" aria-hidden="true" />}
                    {creating ? usesProviderStock ? "Checking order..." : "Creating..." : "Create order"}
                  </Button>
                  {!selectedApiConfigured && !solarixLoading && !macBoostsLoading ? (
                    <Button asChild variant="secondary" className="max-sm:w-full">
                      <Link to="/console?tab=settings">
                        <Settings2 className="h-4 w-4" aria-hidden="true" />
                        Configure {selectedIsBoost ? getBoostProviderName(form.boostProvider)
                          : communityStatus?.configured && effectiveCommunityJoinMethod === "directly" ? form.directJoinProvider === "dcord" ? "Dcord" : "Salta7" : "Members bot"}
                      </Link>
                    </Button>
                  ) : null}
                  {selectedIsCommunity && selectedApiConfigured && selectedCommunityReady === 0 ? (
                    <span className="self-center text-sm text-[var(--app-muted)]">No {selectedCommunityCategory?.name ?? "category"} members are available.</span>
                  ) : null}
                </div>

                {availability ? (
                  <div className="app-panel-soft px-4 py-3 text-sm text-[var(--app-text-secondary)]" role="status" aria-live="polite">
                    {availability}
                  </div>
                ) : checkingAvailability ? (
                  <div className="app-panel-soft px-4 py-3">
                    <div className="app-skeleton app-skeleton-line w-32" />
                  </div>
                ) : null}
              </form>
            </section>
          </>
        ) : null}

        {activeTab === "manage" ? (
          <OrdersWorkspace
            orders={orders}
            loading={showManageSkeleton}
            syncing={refreshingManage}
            canSync={activeOrders.length > 0}
            autoLeavingId={autoLeavingOrderId}
            resumingId={restartingOrderId}
            onSync={() => void syncTrackedOrders()}
            onCopyMonitor={(order) => void copyGuestLink(order)}
            onCopyInvite={(invite) => void copyBotInviteLink(invite)}
            onAutoLeave={setOrderPendingAutoLeave}
            onDelete={setOrderPendingDeletion}
            onResume={(order) => void handleRestartOrder(order)}
            onReactionUpdated={(updated) => setOrders((current) => current.map((order) => order.uniqid === updated.uniqid ? mergeTrackedOrder(order, updated) : order))}
          />
        ) : null}

        {activeTab === "stock" ? (
          <StockWorkspace category={stockCategory} onCategoryChange={setStockCategory} heading={
            <header className="page-heading stock-page-heading">
              <div>
                <p className={labelClass}>Stock</p>
                <h1 className="page-title">Inventory</h1>
                <p className="app-copy page-copy">Manage Boost Stock and Members Stock separately.</p>
              </div>
              {stockCategory === "boosts" ? <div className="stock-heading-actions">
                <Button type="button" size="sm" disabled={shufflingBoostTokens || boostCheckAction !== null} onClick={() => setShowAddTokensModal(true)}>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Add tokens
                </Button>
                <Button type="button" variant="secondary" size="sm" disabled={loadingBoostStock || rotatingLoading || shufflingBoostTokens || boostCheckAction !== null} onClick={() => { void refreshBoostStockTokens(); void refreshRotatingStock(); }}>
                  <RefreshCw className={`h-4 w-4 ${loadingBoostStock || rotatingLoading ? "animate-spin" : ""}`} aria-hidden="true" />
                  Refresh
                </Button>
              </div> : null}
            </header>
          }>

            {stockCategory === "boosts" ? <>
            <section className={`${shell} stock-workbench boost-workbench`}>
              <div className="boost-inventory-heading">
                <div><span className="boost-heading-icon"><Zap className="h-5 w-5" /></span><div className="boost-heading-copy"><h2>Boost inventory</h2><p>Every account, delivery and rotation in one place.</p></div></div>
                <div className="boost-inventory-totals"><span className="boost-live-indicator">{(boostStock.oneMonth + boostStock.threeMonth) * 2 + rotatingCapacity} boosts ready</span><span className="boost-account-total">{boostStock.oneMonth + boostStock.threeMonth + rotatingAccounts.length} accounts in stock</span></div>
              </div>
              <div className="boost-pool-grid" role="tablist" aria-label="Boost inventory pools">
                {[
                  { id: "one", title: "1 month", count: boostStock.oneMonth, ready: boostStock.oneMonth * 2, icon: Zap, description: "Single delivery · 30 days", active: stockView === "active" && boostPool === 1, select: () => { setStockView("active"); setBoostPool(1); } },
                  { id: "three", title: "3 month", count: boostStock.threeMonth, ready: boostStock.threeMonth * 2, icon: Gem, description: "Single delivery · 90 days", active: stockView === "active" && boostPool === 3, select: () => { setStockView("active"); setBoostPool(3); } },
                  { id: "rotating", title: "Rotating", count: rotatingAccounts.length, ready: rotatingCapacity, icon: RefreshCw, description: "Reusable accounts · custom delivery periods", active: stockView === "rotating", select: () => setStockView("rotating") }
                ].map((pool) => <button key={pool.id} type="button" role="tab" aria-selected={pool.active} className={`boost-pool-card ${pool.active ? "is-active" : ""}`} onClick={pool.select} title={`${pool.description} · ${pool.ready} boosts ready`}>
                  <pool.icon className="h-3.5 w-3.5" /><span>{pool.title}</span><span className="boost-pool-count">{pool.count} {pool.id === "rotating" ? "accounts" : "tokens"} · {pool.ready} boosts</span>
                </button>)}
                <button type="button" role="tab" aria-selected={stockView === "used"} className={`boost-pool-card boost-history-tab ${stockView === "used" ? "is-active" : ""}`} onClick={() => { setStockView("used"); setUsedTokenDurationFilter("all"); }}><History className="h-3.5 w-3.5" /><span>Used</span><span className="boost-pool-count">{regularUsedBoostTokens.length}</span></button>
                <button type="button" role="tab" aria-selected={stockView === "rotating_used"} className={`boost-pool-card boost-history-tab ${stockView === "rotating_used" ? "is-active" : ""}`} onClick={() => { setStockView("rotating_used"); setUsedTokenDurationFilter("all"); }}><History className="h-3.5 w-3.5" /><span>Rotating used</span><span className="boost-pool-count">{rotatingUsedBoostTokens.length}</span></button>
              </div>
              <div className="boost-workspace-toolbar">
                <label className="boost-stock-search"><Search className="h-4 w-4" /><Input aria-label="Search boost inventory" placeholder="Search tokens, servers or orders…" value={boostSearch} onChange={(event) => setBoostSearch(event.target.value)} /></label>
                <span className="boost-toolbar-context">{stockView === "rotating" ? "Custom delivery periods · automatic reuse" : stockView === "rotating_used" ? "Rotating delivery history · automatic reuse" : stockView === "used" ? "Delivery & token history" : `${boostPool * 30}-day delivery · 2 boosts per token`}</span>
              </div>
              {stockView === "rotating" ? <RotatingBoostStockPanel search={boostSearch} accounts={rotatingAccounts} availableOneMonth={boostStock.oneMonth} availableThreeMonth={boostStock.threeMonth} loading={rotatingLoading} error={rotatingError} onRefresh={() => { void refreshRotatingStock(); void refreshBoostStockTokens(); }} onChange={(accounts, stock) => { setRotatingAccounts(accounts); setBoostStock(stock); void refreshRotatingStock(); void refreshBoostStockTokens(); }} /> : null}
              {stockView === "active" ? (
                <div className="stock-inventory-groups" role="tabpanel">
                    {[
                      { duration: 1 as const, label: "1 month", tokens: boostTokenLists.oneMonthTokens },
                      { duration: 3 as const, label: "3 month", tokens: boostTokenLists.threeMonthTokens }
                    ].filter((group) => group.duration === boostPool).map((group) => {
                      const visibleTokens = group.tokens.filter((token) => token.toLowerCase().includes(boostSearch.toLowerCase().trim()));
                      const selectedTokens = getSelectedTokens(group.duration);
                      const selectedCount = selectedTokens.length;
                      const checkDisabled = loadingBoostStock || loadingBoostChecks || savingBoostStock || markingBoostTokensUsed || deletingBoostTokens || shufflingBoostTokens || boostCheckAction !== null;
                      return (
                        <section key={group.duration} className="stock-duration-section">
                          <div className={`stock-selection-bar ${selectedCount ? "has-selection" : ""}`}>
                            <label className="stock-select-all">
                              <input type="checkbox" checked={Boolean(visibleTokens.length && selectedCount === visibleTokens.length)} onChange={(event) => setAllBoostTokens(group.duration, event.target.checked)} disabled={!visibleTokens.length} />
                              <span>{selectedCount ? `${selectedCount} selected` : `Select filtered · ${visibleTokens.length} tokens`}</span>
                            </label>
                            <div className="stock-selection-actions">
                              {selectedCount ? <Button type="button" size="xs" variant="ghost" onClick={() => setAllBoostTokens(group.duration, false)}>Clear</Button> : <Button type="button" size="xs" variant="ghost" onClick={() => downloadBoostTokens(group.duration)} disabled={!group.tokens.length}><Download className="h-3.5 w-3.5" />Export all</Button>}
                              <Button type="button" size="xs" variant="secondary" onClick={() => downloadBoostTokens(group.duration, true)} disabled={!selectedCount}>
                                <Download className="h-3.5 w-3.5" aria-hidden="true" /> Download
                              </Button>
                              <Button type="button" size="xs" variant="secondary" onClick={() => void copyBoostTokens(getSelectedTokens(group.duration))} disabled={!selectedCount}>
                                <Copy className="h-3.5 w-3.5" aria-hidden="true" /> Copy
                              </Button>
                              {selectedCount > 0 && <BoostTokenCheckSelectedButton count={selectedCount}
                                busy={boostCheckAction?.duration === group.duration && boostCheckAction.token === undefined}
                                disabled={checkDisabled || selectedTokens.every(token => isBoostTokenCheckPending(boostTokenChecks.get(`${group.duration}:${token}`)))}
                                onCheck={() => void submitBoostTokenChecks(group.duration, selectedTokens)} />}
                              <BoostStockShuffleButton count={selectedCount} busy={shufflingBoostTokens} disabled={loadingBoostStock || savingBoostStock || markingBoostTokensUsed || deletingBoostTokens || boostCheckAction !== null} onShuffle={() => void shuffleSelectedBoostTokens(group.duration)} />
                              <Button type="button" size="xs" variant="secondary" onClick={() => void markSelectedBoostTokensUsed(group.duration)} disabled={!selectedCount || markingBoostTokensUsed || deletingBoostTokens || shufflingBoostTokens || boostCheckAction !== null}>
                                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                {markingBoostTokensUsed ? "Moving..." : "Mark used"}
                              </Button>
                              <Button type="button" size="xs" variant="dangerGhost" onClick={() => void removeSelectedBoostTokens(group.duration)} disabled={!selectedCount || deletingBoostTokens || markingBoostTokensUsed || shufflingBoostTokens || boostCheckAction !== null}>
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" /> Remove
                              </Button>
                            </div>
                          </div>

                          <div className="stock-token-scroll">
                            {visibleTokens.length ? (
                              <PaginatedList key={`${group.duration}:${boostSearch}`} items={visibleTokens} label="Ready token pages">{(pageItems, pageStart) => (
                              <ol className="stock-token-list">
                                {pageItems.map((token, pageIndex) => {
                                  const check = boostTokenChecks.get(`${group.duration}:${token}`);
                                  const pending = isBoostTokenCheckPending(check);
                                  const submitting = boostCheckAction?.duration === group.duration && boostCheckAction.token === token;
                                  const rowNumber = pageStart + pageIndex + 1;
                                  return (
                                    <li key={`${group.duration}-${token}`} className={selectedBoostTokens[`${group.duration}:${token}`] ? "is-selected" : ""}>
                                      <input type="checkbox" checked={Boolean(selectedBoostTokens[`${group.duration}:${token}`])} onChange={(event) => toggleBoostToken(group.duration, token, event.target.checked)} aria-label={`Select ${group.label} token ${rowNumber}`} />
                                      <span className="stock-token-index">{String(rowNumber).padStart(2, "0")}</span>
                                      <code title={token}>{token}</code>
                                      <span className="boost-token-tools boost-checked-token-tools">
                                        <BoostStockStatus tone="success">Ready</BoostStockStatus>
                                        <BoostTokenCheckBadge check={check} />
                                        <span className="community-member-row-actions">
                                          <Button type="button" variant="ghost" className="stock-row-action" size="icon-sm" title="Copy token" aria-label={`Copy token ${rowNumber}`} onClick={() => void copyBoostTokens([token])}><Copy className="h-3.5 w-3.5" /></Button>
                                          <Button type="button" variant="ghost" className="stock-row-action" size="icon-sm" title="Check token with Salta7 · 5 checks per token daily" aria-label={`Check token ${rowNumber}`} disabled={checkDisabled || pending} onClick={() => void submitBoostTokenChecks(group.duration, [token], token)}>
                                            {submitting || pending ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />}
                                          </Button>
                                        </span>
                                      </span>
                                    </li>
                                  );
                                })}
                              </ol>
                              )}</PaginatedList>
                            ) : (
                              <div className="stock-empty-state"><ListChecks className="h-5 w-5" /><strong>{boostSearch ? "No matching tokens" : "No tokens in this inventory"}</strong><span>{boostSearch ? "Try a different search." : `Add ${group.label} tokens to make them available for orders.`}</span></div>
                            )}
                          </div>
                        </section>
                      );
                    })}
                </div>
              ) : stockView === "used" || stockView === "rotating_used" ? (
                <div className="stock-used-view" role="tabpanel">
                  <div className="stock-used-filterbar">
                    <div className="stock-used-filter-group">
                      <span>Duration</span>
                      <div className="stock-duration-filter" role="group" aria-label="Filter used tokens by duration">
                        {[
                          { value: "all" as const, label: "All", count: scopedUsedBoostTokens.length },
                          { value: 1 as const, label: "1 Month", count: scopedUsedBoostTokens.filter((item) => item.duration === 1).length },
                          { value: 3 as const, label: "3 Month", count: scopedUsedBoostTokens.filter((item) => item.duration === 3).length }
                        ].map((option) => (
                          <button
                            key={option.value}
                            type="button"
                            className={usedTokenDurationFilter === option.value ? "is-active" : ""}
                            aria-pressed={usedTokenDurationFilter === option.value}
                            onClick={() => {
                              setUsedTokenDurationFilter(option.value);
                              setSelectedUsedBoostTokens({});
                            }}
                          >
                            {option.label}<span>{option.count}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="stock-used-filter-group">
                      <span>Status</span>
                      <div className="stock-duration-filter stock-status-filter" role="group" aria-label="Filter used tokens by status">
                        {[
                          { value: "all" as const, label: "All", count: scopedUsedBoostTokens.length },
                          { value: "boosted" as const, label: "Boosted", count: scopedUsedBoostTokens.filter((item) => item.boosted).length },
                          { value: "issues" as const, label: "Issues", count: scopedUsedBoostTokens.filter(isBoostUsedTokenIssue).length }
                        ].map((option) => (
                          <button
                            key={option.value}
                            type="button"
                            className={`${usedTokenStatusFilter === option.value ? "is-active" : ""} ${option.value === "issues" ? "is-issue-filter" : ""}`}
                            aria-pressed={usedTokenStatusFilter === option.value}
                            onClick={() => {
                              setUsedTokenStatusFilter(option.value);
                              setSelectedUsedBoostTokens({});
                            }}
                          >
                            {option.label}<span>{option.count}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                  <div className={`stock-selection-bar stock-used-actions ${selectedUsedTokenIds.length ? "has-selection" : ""}`}>
                    <label className="stock-select-all">
                      <input type="checkbox" checked={Boolean(filteredUsedBoostTokens.length && selectedUsedTokenIds.length === filteredUsedBoostTokens.length)} onChange={(event) => setAllUsedBoostTokens(event.target.checked)} disabled={!filteredUsedBoostTokens.length} />
                      <span>{selectedUsedTokenIds.length ? `${selectedUsedTokenIds.length} selected` : `Select all ${usedTokenDurationFilter === "all" ? "used tokens" : `${usedTokenDurationFilter} month`}`}</span>
                    </label>
                    <div className="stock-selection-actions">
                      {selectedUsedTokenIds.length ? <Button type="button" size="xs" variant="ghost" onClick={() => setAllUsedBoostTokens(false)}>Clear</Button> : null}
                      <Button type="button" size="xs" variant="secondary" onClick={() => downloadUsedBoostTokens()} disabled={!filteredUsedBoostTokens.length}>
                        <Download className="h-3.5 w-3.5" /> Download all
                      </Button>
                      <Button type="button" size="xs" variant="secondary" onClick={() => downloadUsedBoostTokens(true)} disabled={!selectedUsedTokenIds.length}>
                        <Download className="h-3.5 w-3.5" /> Download selected
                      </Button>
                      <Button type="button" size="xs" variant="secondary" onClick={() => void copyBoostTokens(getUsedTokensForDownload(true))} disabled={!selectedUsedTokenIds.length}>
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" /> Copy selected
                      </Button>
                      {stockView !== "rotating_used" ? <Button type="button" size="xs" variant="secondary" onClick={() => void handleReturnUsedBoostTokens(selectedUsedTokenIds)} disabled={!selectedUsedTokenIds.length || returningUsedTokenId !== null || deletingUsedTokens}>
                        <RotateCcw className="h-3.5 w-3.5" /> {returningUsedTokenId === "__bulk__" ? "Returning..." : "Return to stock"}
                      </Button> : null}
                      <Button type="button" size="xs" variant="dangerGhost" onClick={() => void handleDeleteUsedBoostTokens(selectedUsedTokenIds)} disabled={!selectedUsedTokenIds.length || deletingUsedTokens || returningUsedTokenId !== null}>
                        <Trash2 className="h-3.5 w-3.5" /> {deletingUsedTokens ? "Deleting..." : "Delete"}
                      </Button>
                    </div>
                  </div>

                  <div
                    className="stock-used-scroll"
                  >
                    {filteredUsedBoostTokens.length ? (
                      <>
                        <ol className="stock-used-list">
                        {visibleUsedBoostTokens.map((item, index) => (
                          <li key={item.id} className={selectedUsedBoostTokens[item.id] ? "is-selected" : ""}>
                            <input type="checkbox" checked={Boolean(selectedUsedBoostTokens[item.id])} onChange={(event) => toggleUsedBoostToken(item.id, event.target.checked)} aria-label={`Select used token ${usedTokenPagination.start + index + 1}`} />
                            <span className="stock-token-index">{String(usedTokenPagination.start + index + 1).padStart(2, "0")}</span>
                            <div className="stock-used-token-main">
                              <code title={item.token}>{item.token}</code>
                              <span>{item.orderId ? <Link className="boost-order-link" to={boostStockOrderLink(item.orderId)}>Order {item.orderId}<ExternalLink className="h-3 w-3" /></Link> : "Manually marked as used"}{item.boostMessage ? ` · ${item.boostMessage}` : ""}</span>
                            </div>
                            <span className="boost-duration-label">{item.boostStockPool === "rotating" ? `${getRotatingDurationDays(item)} days` : `${item.duration} month`}</span>
                            <span className="stock-used-date">{formatTrackedDate(item.resultAt ?? item.usedAt)}</span>
                            <BoostStockStatus tone={item.boosted ? "success" : isBoostUsedTokenIssue(item) ? "danger" : "neutral"}>{item.boosted ? "Boosted" : (item.status || "Pending").replace(/_/g, " ")}</BoostStockStatus>
                            {stockView !== "rotating_used" ? <Button type="button" size="icon-sm" variant="ghost" className="stock-row-action stock-row-action-return" title="Return to stock" aria-label={`Return used token ${usedTokenPagination.start + index + 1} to stock`} disabled={returningUsedTokenId !== null || deletingUsedTokens} onClick={() => void handleReturnUsedBoostToken(item)}>
                              {returningUsedTokenId === item.id ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
                            </Button> : null}
                          </li>
                        ))}
                        </ol>
                        <ListPagination {...usedTokenPagination} onChange={setUsedBoostTokenPage} onPageSizeChange={setUsedBoostTokenPageSize} label="Used token pages" />
                      </>
                    ) : (
                      <div className="stock-empty-state"><History className="h-5 w-5" /><strong>No matching used tokens</strong><span>Adjust the duration or status filters.</span></div>
                    )}
                  </div>
                </div>
              ) : null}
            </section>
            {stockView !== "rotating" && stockView !== "rotating_used" ? <details className={`${shell} dcord-proxy-panel boost-routing-details`}>
              <summary><span><Globe2 className="h-4 w-4" /> Delivery routing <Badge variant="secondary">{dcordProxyCount} proxies</Badge></span><ChevronDown className="h-4 w-4" /></summary>
              <ProxyRoutingEditor kicker="Dcord routing" title="One-time proxies"
                stats={<>{dcordProxyDraftCount} typed / {dcordProxyCount} saved</>}
                actions={<>
                  <Button type="button" variant="secondary" size="xs" disabled={loadingDcordProxies || savingDcordProxies} onClick={() => void refreshDcordProxies()}>
                    <RefreshCw className={`h-3.5 w-3.5 ${loadingDcordProxies ? "animate-spin" : ""}`} aria-hidden="true" />
                    Refresh
                  </Button>
                  <Button type="button" variant="dangerGhost" size="xs" disabled={savingDcordProxies || (!dcordProxyCount && !dcordProxyDraft.trim())} onClick={() => void handleClearDcordProxies()}>
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Clear
                  </Button>
                  <Button type="button" size="xs" disabled={savingDcordProxies} onClick={() => void handleSaveDcordProxies()}>
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    {savingDcordProxies ? "Saving..." : "Save"}
                  </Button>
                </>}>
              <textarea
                className="dcord-proxy-textarea"
                spellCheck={false}
                value={dcordProxyDraft}
                onChange={(event) => setDcordProxyDraft(normalizeProxyDraft(event.target.value))}
                placeholder={"user:pass@host:port\nhost:port:user:pass"}
                aria-label="One-time proxies"
              />
              </ProxyRoutingEditor>
            </details> : null}

            </> : communityStockPanel}
          </StockWorkspace>
        ) : null}

        {activeTab === "onliner" ? (
          <>
            <header className="page-heading">
              <div>
                <p className={labelClass}>Onliner</p>
                <h1 className="page-title">Discord bot presence</h1>
                <p className="app-copy page-copy">Keeps Discord accounts online through assigned proxies.</p>
              </div>
              <div className="page-heading-meta">
                <Badge variant={onlinerSnapshot?.worker?.status === "online" && !onlinerSnapshot.worker.connectionPaused ? "success" : onlinerSnapshot?.worker?.status === "standby" || onlinerSnapshot?.worker?.connectionPaused ? "secondary" : "destructive"}>
                  Worker {onlinerSnapshot?.worker?.connectionPaused ? "paused" : onlinerSnapshot?.worker?.status ?? "offline"}
                </Badge>
              </div>
            </header>

            <div className="grid gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] xl:items-start">
              <section className={`${shell} p-5 sm:p-6`}>
                <div className="flex items-center gap-3">
                  <span className="stat-icon" aria-hidden="true"><RadioTower className="h-4 w-4" /></span>
                  <div>
                    <p className={labelClass}>Gateway v10</p>
                    <h2 className="app-title mt-1 text-lg">Onliner configuration</h2>
                  </div>
                </div>

                <form className="mt-6 grid gap-5" onSubmit={handleSaveOnliner}>
                  <div className="onliner-account-manager">
                    <div className="onliner-account-manager-head">
                      <span><strong>Bot profiles</strong><small>Each bot can use a different proxy.</small></span>
                      <Badge variant={onlinerSnapshot?.accounts.length && onlinerSnapshot.connectedCount === onlinerSnapshot.accounts.length ? "success" : "secondary"}>
                        {onlinerSnapshot?.connectedCount ?? 0}/{onlinerSnapshot?.accounts.length ?? 0} connected
                      </Badge>
                    </div>
                    {onlinerSnapshot?.configured && onlinerSnapshot.enabled ? (
                      <div className="onliner-account-controls" aria-label="Bot profile connection controls">
                        <Button type="button" size="sm" variant="secondary" disabled={savingOnliner || onlinerControlAction !== null || onlinerSnapshot.worker?.connectionPaused !== true || onlinerSnapshot.connectedCount > 0} onClick={() => void handleOnlinerControl("start")} title="Start all bot connections after they have been stopped">
                          {onlinerControlAction === "start" ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
                          Start
                        </Button>
                        <Button type="button" size="sm" variant="secondary" disabled={savingOnliner || onlinerControlAction !== null || onlinerSnapshot.worker?.connectionPaused !== true || onlinerSnapshot.connectedCount === 0} onClick={() => void handleOnlinerControl("continue")} title="Continue connecting bots that are not online">
                          {onlinerControlAction === "continue" ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                          Continue
                        </Button>
                        <Button type="button" size="sm" variant="secondary" disabled={savingOnliner || onlinerControlAction !== null || onlinerSnapshot.connectedCount >= onlinerSnapshot.accounts.length} onClick={() => void handleOnlinerControl("reconnect")} title="Reconnect disconnected bots without interrupting bots that are already online">
                          {onlinerControlAction === "reconnect" ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />}
                          Reconnect
                        </Button>
                        <Button type="button" size="sm" variant="secondary" disabled={savingOnliner || onlinerControlAction !== null || onlinerSnapshot.connectedCount >= onlinerSnapshot.accounts.length} onClick={() => void handleOnlinerControl("connect_all")} title="Connect every disconnected bot immediately without waiting between profiles">
                          {onlinerControlAction === "connect_all" ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />}
                          Connect all now
                        </Button>
                        <Button type="button" size="sm" variant="secondary" disabled={savingOnliner || onlinerControlAction !== null || onlinerSnapshot.worker?.connectionPaused === true} onClick={() => void handleOnlinerControl("pause")} title="Pause pending connections without disconnecting bots that are already online">
                          {onlinerControlAction === "pause" ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Pause className="h-4 w-4" />}
                          Pause
                        </Button>
                        <Button type="button" size="sm" variant="destructive" disabled={savingOnliner || onlinerControlAction !== null || (onlinerSnapshot.connectedCount === 0 && onlinerSnapshot.worker?.connectionPaused === true)} onClick={() => void handleOnlinerControl("stop")} title="Disconnect every bot and stop new Gateway connections">
                          {onlinerControlAction === "stop" ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Square className="h-4 w-4" />}
                          Stop
                        </Button>
                      </div>
                    ) : null}
                    <label className="onliner-account-delay">
                      <span><strong>Connection delay</strong><small>Time between account connections.</small></span>
                      <span><Input type="number" min={1} max={300} value={onlinerDraft.connectionDelaySeconds} onChange={(event) => setOnlinerDraft((current) => ({ ...current, connectionDelaySeconds: Math.min(300, Math.max(1, Number(event.target.value) || 1)) }))} /><b>seconds</b></span>
                    </label>
                    {onlinerNextConnectionSeconds !== null ? (
                      <div className="onliner-next-connection" role="status" aria-live="polite">
                        <Timer className="h-4 w-4" aria-hidden="true" />
                        <span>Next bot connection in</span>
                        <strong>{onlinerNextConnectionSeconds}s</strong>
                      </div>
                    ) : null}
                    {onlinerSnapshot?.accounts.length ? (
                      <>
                      <div className="onliner-account-filters">
                        <Input aria-label="Search Onliner bots" placeholder="Search bot name or ID..." value={onlinerAccountSearch} onChange={(event) => setOnlinerAccountSearch(event.target.value)} />
                        <FilterDropdown label="Bot connection status" showLabel={false} value={onlinerAccountFilter} onChange={setOnlinerAccountFilter} options={[
                          { value: "all", label: "All statuses" },
                          { value: "connected", label: "Connected" },
                          { value: "connecting", label: "Connecting" },
                          { value: "reconnecting", label: "Reconnecting" },
                          { value: "disconnected", label: "Disconnected" },
                          { value: "error", label: "Error" }
                        ]} />
                        <FilterDropdown label="Bot Rich Presence" showLabel={false} value={onlinerPresenceFilter} onChange={setOnlinerPresenceFilter} options={[
                          { value: "all", label: "Rich Presence: all" },
                          { value: "on", label: "Rich Presence: on" },
                          { value: "off", label: "Rich Presence: off" }
                        ]} />
                      </div>
                      <div
                        className="onliner-account-list"
                      >
                        <div className="onliner-bulk-toolbar">
                          <label>
                            <input type="checkbox" aria-label="Select bots on this page" disabled={onlinerAccountsBusy || !visibleOnlinerAccounts.length}
                              checked={visibleOnlinerAccounts.length > 0 && selectedOnlinerPageCount === visibleOnlinerAccounts.length}
                              ref={(input) => { if (input) input.indeterminate = selectedOnlinerPageCount > 0 && selectedOnlinerPageCount < visibleOnlinerAccounts.length; }}
                              onChange={(event) => {
                                const checked = event.target.checked;
                                const pageIds = new Set(visibleOnlinerAccounts.map((account) => account.id));
                                setSelectedOnlinerAccountIds((ids) => checked ? [...new Set([...ids, ...pageIds])] : ids.filter((id) => !pageIds.has(id)));
                              }} />
                            <span>{selectedOnlinerAccountIds.length ? `${selectedOnlinerAccountIds.length} selected` : "Select page"}</span>
                          </label>
                          <div>
                            <Button type="button" variant="ghost" size="xs" disabled={onlinerAccountsBusy || !sortedOnlinerAccounts.length} onClick={() => setSelectedOnlinerAccountIds(sortedOnlinerAccounts.map((account) => account.id))}>Select filtered ({sortedOnlinerAccounts.length})</Button>
                            {selectedOnlinerAccountIds.length ? <Button type="button" variant="ghost" size="xs" disabled={onlinerAccountsBusy} onClick={() => setSelectedOnlinerAccountIds([])}>Clear</Button> : null}
                            <Button type="button" variant="secondary" size="xs" disabled={onlinerAccountsBusy || !selectedOnlinerAccountIds.length || !onlinerSnapshot.enabled || onlinerSnapshot.worker?.connectionPaused === true} onClick={() => void handleOnlinerBulkAction("reconnect")}><RefreshCw className="h-3.5 w-3.5" />Reconnect</Button>
                            <Button type="button" variant="secondary" size="xs" disabled={onlinerAccountsBusy || !selectedOnlinerAccountIds.length || onlinerProxyCount < 2} onClick={() => void handleOnlinerBulkAction("rotate-proxy")}><Globe2 className="h-3.5 w-3.5" />Change proxy</Button>
                            <Button type="button" variant="dangerGhost" size="xs" disabled={onlinerAccountsBusy || !selectedOnlinerAccountIds.length} onClick={() => setOnlinerAccountsPendingRemoval([...selectedOnlinerAccountIds])}><Trash2 className="h-3.5 w-3.5" />Remove</Button>
                          </div>
                          {onlinerBulkAction ? <span role="status">Processing selected bots…</span> : null}
                        </div>
                        {!visibleOnlinerAccounts.length ? <p className="app-copy p-4 text-xs" role="status">No bots match these filters.</p> : null}
                        {visibleOnlinerAccounts.map((account, index) => (
                          <div key={account.id} className="onliner-account-row is-selectable" data-state={account.connectionState} data-selected={selectedOnlinerAccountSet.has(account.id)}>
                            <input className="onliner-account-checkbox" type="checkbox" aria-label={`Select ${account.bot?.username ?? account.id}`} disabled={onlinerAccountsBusy} checked={selectedOnlinerAccountSet.has(account.id)} onChange={(event) => {
                              const checked = event.target.checked;
                              setSelectedOnlinerAccountIds((ids) => checked ? [...new Set([...ids, account.id])] : ids.filter((id) => id !== account.id));
                            }} />
                            <span className="onliner-bot-avatar" aria-hidden="true">
                              {account.bot?.avatarUrl ? <img src={account.bot.avatarUrl} alt="" /> : <Bot className="h-4 w-4" />}
                            </span>
                            <div className="onliner-account-copy">
                              <span className="onliner-account-identity">
                                <strong>{account.bot?.username ?? `Bot ${index + 1}`}</strong>
                                <Badge className="onliner-account-status-mobile" variant={account.connectionState === "connected" ? "success" : account.connectionState === "error" ? "destructive" : "secondary"}>
                                  {account.connectionState}
                                </Badge>
                              </span>
                              <small>{account.hasProxy ? "Pool proxy assigned" : "Proxy pool required"} · Rich Presence {account.richPresenceEnabled ? "on" : "off"}</small>
                              {account.lastError ? <em>{account.lastError}</em> : null}
                            </div>
                            <Badge className="onliner-account-status" variant={account.connectionState === "connected" ? "success" : account.connectionState === "error" ? "destructive" : "secondary"}>
                              {account.connectionState}
                            </Badge>
                            <div className="onliner-account-actions">
                              <Button className="onliner-account-reconnect" type="button" size="xs" variant="ghost" aria-label={`Reconnect ${account.bot?.username ?? `Bot ${index + 1}`}`} title="Reconnect this bot" disabled={Boolean(onlinerBulkAction) || reconnectingOnlinerAccountId !== null || removingOnlinerAccountId !== null || savingOnlinerAccount || onlinerControlAction !== null || onlinerSnapshot.worker?.connectionPaused === true} onClick={() => void handleReconnectOnlinerAccount(account.id)}>
                                {reconnectingOnlinerAccountId === account.id ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                              </Button>
                              <Button className="onliner-account-edit" type="button" size="xs" variant="ghost" aria-label={`Edit ${account.bot?.username ?? `Bot ${index + 1}`}`} title="Edit token" disabled={Boolean(onlinerBulkAction) || loadingOnlinerCredentials || savingOnlinerAccount || removingOnlinerAccountId !== null} onClick={() => void handleOpenOnlinerAccountEditor(account.id)}>
                                {loadingOnlinerCredentials && editingOnlinerAccountId === account.id ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Pencil className="h-3.5 w-3.5" />}
                              </Button>
                              <Button className="onliner-account-edit" type="button" size="xs" variant="ghost" aria-label={`Change proxy for ${account.bot?.username ?? `Bot ${index + 1}`}`} title="Change to another available proxy" disabled={Boolean(onlinerBulkAction) || changingOnlinerProxyId !== null || reconnectingOnlinerAccountId !== null || removingOnlinerAccountId !== null || onlinerProxyCount < 2} onClick={() => void handleRotateOnlinerProxy(account.id)}>
                                {changingOnlinerProxyId === account.id ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Globe2 className="h-3.5 w-3.5" />}
                              </Button>
                              <Button className="onliner-account-remove" type="button" size="xs" variant="dangerGhost" aria-label={`Remove ${account.bot?.username ?? `Bot ${index + 1}`}`} title="Remove bot profile" disabled={Boolean(onlinerBulkAction) || removingOnlinerAccountId !== null || savingOnlinerAccount} onClick={() => void handleRemoveOnlinerAccount(account.id)}>
                                {removingOnlinerAccountId === account.id ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                              </Button>
                            </div>
                          </div>
                          ))}
                      <ListPagination {...onlinerPagination} onChange={setOnlinerAccountPage} onPageSizeChange={setOnlinerAccountPageSize} label="Onliner account pages" />
                      </div>
                      </>
                    ) : null}
                    <div className="grid gap-4">
                      <label className="grid gap-2">
                        <span className={fieldLabelClass}>New bot token</span>
                        <Input type="password" value={onlinerAccountDraft.botToken} onChange={(event) => setOnlinerAccountDraft((current) => ({ ...current, botToken: event.target.value }))} placeholder="Discord bot token" autoComplete="new-password" />
                      </label>
                    </div>
                    <label className="onliner-enabled-card">
                      <input
                        type="checkbox"
                        checked={onlinerAccountDraft.richPresenceEnabled}
                        onChange={(event) => setOnlinerAccountDraft((current) => ({ ...current, richPresenceEnabled: event.target.checked }))}
                      />
                      <span className="stat-icon" aria-hidden="true"><Star className="h-4 w-4" /></span>
                      <span><strong>Use Rich Presence</strong><small>Shows activities on this account.</small></span>
                    </label>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <span className="app-copy text-xs">A proxy is selected automatically from the saved pool.</span>
                      <span className="flex flex-wrap gap-2">
                        <Button type="button" size="sm" variant="secondary" disabled={addingOnlinerAccount || addingOnlinerBulk} onClick={() => setShowOnlinerBulkModal(true)}>
                          <ListChecks className="h-4 w-4" /> Bulk add
                        </Button>
                        <Button type="button" size="sm" variant="secondary" disabled={addingOnlinerAccount || addingOnlinerBulk || !onlinerAccountDraft.botToken.trim() || !onlinerProxyCount} onClick={() => void handleAddOnlinerAccount()}>
                          {addingOnlinerAccount ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Add bot
                        </Button>
                      </span>
                    </div>
                    <section className="dcord-proxy-panel onliner-proxy-pool">
                      <header className="dcord-proxy-header">
                        <div><p className={labelClass}>Gateway routing</p><h2>Onliner proxy pool</h2></div>
                        <div className="dcord-proxy-actions">
                          <span>{parseProxyDraft(onlinerProxyDraft).length} typed / {onlinerProxyCount} saved · {onlinerAvailableProxyCount} available{onlinerCoolingProxyCount ? ` · ${onlinerCoolingProxyCount} cooling` : ""}</span>
                          <Button type="button" size="xs" disabled={savingOnlinerProxies} onClick={() => void handleSaveOnlinerProxies()}>
                            {savingOnlinerProxies ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                            {savingOnlinerProxies ? "Saving..." : "Save proxies"}
                          </Button>
                          <Button type="button" size="icon-sm" variant="secondary" aria-label="Add proxies" title="Add proxies without changing active connections" disabled={savingOnlinerProxies || addingOnlinerProxies} onClick={() => setShowAddOnlinerProxiesModal(true)}>
                            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                          </Button>
                        </div>
                      </header>
                      <textarea className="dcord-proxy-textarea" spellCheck={false} value={onlinerProxyDraft} onChange={(event) => setOnlinerProxyDraft(event.target.value)} onBlur={() => setOnlinerProxyDraft((value) => normalizeOnlinerProxyImportDraft(value))} placeholder={"host:port:user:pass\nhost:port:user:pass:old_ip\nsocks5://user:pass@host:port"} />
                      {onlinerProxyDetails.length ? (
                        <div className="onliner-proxy-usage">
                          <div className="onliner-account-filters onliner-proxy-filters">
                            <Input aria-label="Search Onliner proxies" placeholder="Search proxy or country..." value={onlinerProxySearch} onChange={(event) => setOnlinerProxySearch(event.target.value)} />
                            <FilterDropdown label="Proxy status" showLabel={false} value={onlinerProxyFilter} onChange={setOnlinerProxyFilter} options={[
                              { value: "all", label: "All statuses" },
                              { value: "live", label: "Live" },
                              { value: "available", label: "Available" },
                              { value: "issue", label: "Issue" },
                              { value: "cooling", label: "Cooling" }
                            ]} />
                          </div>
                          <div className="onliner-proxy-usage-heading">
                            <span>Saved proxy</span><span>Country</span><span>Accounts</span><span>Status</span><span>Health</span><span aria-hidden="true" />
                          </div>
                          <div className="onliner-proxy-usage-list">
                            {!filteredOnlinerProxies.length ? <p className="app-copy p-4 text-xs" role="status">No proxies match these filters.</p> : null}
                            <PaginatedList key={`${onlinerProxyFilter}:${onlinerProxySearch}`} items={filteredOnlinerProxies} label="Onliner proxy pages">{(pageItems) => (<>
                            {pageItems.map((proxy) => (
                              <div className="onliner-proxy-usage-row" key={proxy.proxy} data-status={proxy.status === "cooling" || proxy.errorAccounts > 0 ? "cooling" : proxy.connectedAccounts > 0 ? "live" : "available"}>
                                <span className="onliner-proxy-address"><Globe2 className="h-3.5 w-3.5" /><code>{formatOnlinerProxyLabel(proxy.proxy)}</code></span>
                                <span className="onliner-proxy-country"><i aria-hidden="true">{formatCountryFlag(proxy.countryCode)}</i><small>{proxy.countryName ?? "Unknown"}</small></span>
                                <span className="onliner-proxy-assigned"><Users className="h-3.5 w-3.5" /><strong>{proxy.assignedAccounts}</strong><small>{proxy.assignedAccounts === 1 ? "account" : "accounts"}</small></span>
                                <span className="onliner-proxy-health-state"><Badge variant={["cooling", "issue"].includes(getOnlinerProxyStatus(proxy)) ? "destructive" : "success"}>{({ cooling: "Cooling", issue: "Issue", live: "Live", available: "Available" })[getOnlinerProxyStatus(proxy)]}</Badge><small>{formatOnlinerProxyCooldown(proxy.cooldownUntil, onlinerCountdownNow)}</small></span>
                                <span className="onliner-proxy-health-copy">
                                  <strong>{proxy.failureCount ? `${proxy.failureCount} recent failure${proxy.failureCount === 1 ? "" : "s"}` : proxy.assignedAccounts ? `${proxy.connectedAccounts}/${proxy.assignedAccounts} connected${proxy.connectingAccounts ? ` · ${proxy.connectingAccounts} connecting` : ""}` : "No assigned accounts"}</strong>
                                  <small>{proxy.lastSuccessAt ? `Last success ${formatOnlinerProxyEvent(proxy.lastSuccessAt)}` : proxy.lastFailureAt ? `Last failure ${formatOnlinerProxyEvent(proxy.lastFailureAt)}` : "Waiting for first connection"}</small>
                                </span>
                                <button className="onliner-proxy-remove" type="button" aria-label={`Remove ${formatOnlinerProxyLabel(proxy.proxy)}`} title="Remove only this proxy" disabled={removingOnlinerProxy !== null || savingOnlinerProxies} onClick={() => void handleRemoveOnlinerProxy(proxy.proxy)}>
                                  {removingOnlinerProxy === proxy.proxy ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : <Minus aria-hidden="true" />}
                                </button>
                              </div>
                            ))}
                            </>)}</PaginatedList>
                          </div>
                        </div>
                      ) : null}
                      <p className="app-copy text-xs">Replacing the pool reassigns account proxies.</p>
                    </section>
                  </div>

                  <label className="onliner-enabled-card">
                    <input
                      type="checkbox"
                      checked={onlinerDraft.enabled}
                      onChange={(event) => setOnlinerDraft((current) => ({ ...current, enabled: event.target.checked }))}
                    />
                    <span className="stat-icon" aria-hidden="true"><Power className="h-4 w-4" /></span>
                    <span><strong>Keep bot online</strong><small>Connects on startup and reconnects after interruptions.</small></span>
                  </label>

                  <div className="onliner-presence-panel">
                    <div className="onliner-section-heading">
                      <span className="onliner-section-icon" aria-hidden="true"><SlidersHorizontal className="h-4 w-4" /></span>
                      <span><strong>Presence behavior</strong><small>Account status and activities.</small></span>
                    </div>
                    <div className="onliner-presence-settings">
                      <div className="onliner-setting-group">
                        <div className="onliner-setting-copy"><strong>Bot status</strong><small>Fixed or mixed online status.</small></div>
                        <div className="onliner-status-options">
                          <label data-status="mixed">
                            <input
                              type="checkbox"
                              checked={onlinerDraft.statuses.length === 3}
                              onChange={(event) => setOnlinerDraft((current) => ({
                                ...current,
                                statuses: event.target.checked ? ["online", "idle", "dnd"] : ["online"]
                              }))}
                            />
                            <i /> <span>Mixed</span>
                          </label>
                          {(["online", "idle", "dnd"] as const).map((status) => (
                            <label key={status} data-status={status}>
                              <input type="checkbox" checked={onlinerDraft.statuses.includes(status)} onChange={(event) => setOnlinerDraft((current) => ({
                                ...current,
                                statuses: event.target.checked ? [...new Set([...current.statuses, status])] : current.statuses.length > 1 ? current.statuses.filter((item) => item !== status) : current.statuses
                              }))} />
                              <i /> <span>{status === "dnd" ? "Do not disturb" : status}</span>
                            </label>
                          ))}
                        </div>
                      </div>
                      <div className="onliner-setting-group">
                        <div className="onliner-setting-copy"><strong>Activity chances</strong><small>Chance of each activity appearing when a presence is generated.</small></div>
                        <div className="onliner-chance-grid">
                          {(["playing", "streaming", "listening", "watching"] as const).map((type) => (
                            <label key={type}>
                              <span>{type}</span>
                              <span><Input aria-label={`${type} activity chance`} type="number" min={0} max={100} value={onlinerDraft.activityChances[type]} onChange={(event) => setOnlinerDraft((current) => ({ ...current, activityChances: { ...current.activityChances, [type]: Math.min(100, Math.max(0, Number(event.target.value) || 0)) } }))} /><b>%</b></span>
                            </label>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="onliner-activity-section">
                    <div className="onliner-section-heading">
                      <span className="onliner-section-icon" aria-hidden="true"><RadioTower className="h-4 w-4" /></span>
                      <span><strong>Activity content</strong><small>Content for account activities.</small></span>
                    </div>
                    <div className="onliner-source-grid">
                      <div className="onliner-source-card" data-source="playing">
                        <div className="onliner-source-head"><span aria-hidden="true"><Gamepad2 className="h-4 w-4" /></span><div><strong>Playing</strong><small>Discord games</small></div></div>
                        <p>Game names. Empty uses the built-in catalog.</p>
                        <label><span className={fieldLabelClass}>Game list</span><textarea className="onliner-game-textarea" value={onlinerDraft.games} onChange={(event) => setOnlinerDraft((current) => ({ ...current, games: event.target.value }))} placeholder={"Minecraft\nVALORANT\nLeague of Legends"} /></label>
                      </div>
                      <div className="onliner-source-card" data-source="listening">
                        <div className="onliner-source-head"><span aria-hidden="true"><Headphones className="h-4 w-4" /></span><div><strong>Listening</strong><small>Spotify</small></div></div>
                        <p>Playlist tracks for listening activity.</p>
                        <label><span className={fieldLabelClass}>Playlist ID</span><Input value={onlinerDraft.spotifyPlaylistId} maxLength={22} onChange={(event) => setOnlinerDraft((current) => ({ ...current, spotifyPlaylistId: event.target.value.trim() }))} placeholder="Spotify playlist ID" /></label>
                        <label><span className={fieldLabelClass}>Fallback tracks</span><textarea className="onliner-game-textarea" value={onlinerDraft.music} onChange={(event) => setOnlinerDraft((current) => ({ ...current, music: event.target.value }))} placeholder={"Track — Artist\nOne per line"} /></label>
                      </div>
                      <div className="onliner-source-card" data-source="watching">
                        <div className="onliner-source-head"><span aria-hidden="true"><Eye className="h-4 w-4" /></span><div><strong>Watching</strong><small>YouTube</small></div></div>
                        <p>Playlist videos for watching activity.</p>
                        <label><span className={fieldLabelClass}>Playlist</span><Input value={onlinerDraft.youtubePlaylistId} maxLength={100} onChange={(event) => setOnlinerDraft((current) => ({ ...current, youtubePlaylistId: event.target.value.trim() }))} placeholder="Playlist ID or URL" /></label>
                      </div>
                      <div className="onliner-source-card onliner-stream-card" data-source="streaming">
                        <div className="onliner-source-head"><span aria-hidden="true"><RadioTower className="h-4 w-4" /></span><div><strong>Streaming</strong><small>Twitch</small></div></div>
                        <p>Random user, category and title combinations.</p>
                        <div className="onliner-stream-grid">
                          <label><span className={fieldLabelClass}>Users</span><textarea className="onliner-game-textarea" value={onlinerDraft.streamingUsers} onChange={(event) => setOnlinerDraft((current) => ({ ...current, streamingUsers: event.target.value }))} placeholder={"tarik\nshroud\nxqc"} /></label>
                          <label><span className={fieldLabelClass}>Categories</span><textarea className="onliner-game-textarea" value={onlinerDraft.streamingCategories} onChange={(event) => setOnlinerDraft((current) => ({ ...current, streamingCategories: event.target.value }))} placeholder={"Just Chatting\nVALORANT\nMusic"} /></label>
                          <label><span className={fieldLabelClass}>Titles</span><textarea className="onliner-game-textarea" value={onlinerDraft.streamingTitles} onChange={(event) => setOnlinerDraft((current) => ({ ...current, streamingTitles: event.target.value }))} placeholder={"Chill vibes only\nLate night stream"} /></label>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="onliner-rotation-panel">
                    <label className="onliner-rotation-toggle"><input type="checkbox" checked={onlinerDraft.randomizeEnabled} onChange={(event) => setOnlinerDraft((current) => ({ ...current, randomizeEnabled: event.target.checked }))} /><span><strong>Randomize entire presence</strong><small>Re-roll status and every activity type at a random interval.</small></span></label>
                    {onlinerDraft.randomizeEnabled ? <div className="grid gap-4 sm:grid-cols-2">
                      <label className="grid gap-2"><span className={fieldLabelClass}>Minimum interval · minutes</span><Input type="number" min={30} max={60} value={onlinerDraft.rotationMinMinutes} onChange={(event) => setOnlinerDraft((current) => ({ ...current, rotationMinMinutes: Number(event.target.value) }))} /></label>
                      <label className="grid gap-2"><span className={fieldLabelClass}>Maximum interval · minutes</span><Input type="number" min={30} max={60} value={onlinerDraft.rotationMaxMinutes} onChange={(event) => setOnlinerDraft((current) => ({ ...current, rotationMaxMinutes: Number(event.target.value) }))} /></label>
                    </div> : null}
                  </div>

                  <div className="flex flex-wrap gap-3">
                    <Button type="submit" disabled={savingOnliner || loadingOnliner}>
                      {savingOnliner ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
                      {savingOnliner ? "Saving..." : "Save & apply"}
                    </Button>
                    {onlinerSnapshot?.configured ? (
                      <Button type="button" variant="destructive" disabled={savingOnliner} onClick={() => void handleClearOnliner()}>
                        <Trash2 className="h-4 w-4" /> Remove all
                      </Button>
                    ) : null}
                  </div>
                </form>
              </section>

              <section className={`${shell} onliner-console-panel overflow-hidden`}>
                <div className="onliner-console-head">
                  <div className="flex items-center gap-3">
                    <span className="stat-icon" aria-hidden="true"><Terminal className="h-4 w-4" /></span>
                    <div>
                      <p className={labelClass}>Live stream</p>
                      <h2 className="app-title mt-1 text-base">Gateway console</h2>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="onliner-console-live status-badge" data-state={onlinerLogTransport}>
                      <i />{onlinerLogTransport === "live" ? "Live" : onlinerLogTransport === "polling" ? "Live fallback" : "Connecting"}
                    </span>
                    <Button type="button" size="xs" variant="secondary" disabled={!visibleGatewayLogs.length} onClick={() => void handleClearOnlinerLogs()}>
                      <Trash2 className="h-3.5 w-3.5" /> Clear
                    </Button>
                  </div>
                </div>
                <div className="onliner-console-tabs" role="tablist" aria-label="Gateway console log type">
                  <button type="button" role="tab" aria-selected={onlinerConsoleView === "all"} data-active={onlinerConsoleView === "all"} onClick={() => setOnlinerConsoleView("all")}>
                    All logs
                  </button>
                  <button type="button" role="tab" aria-selected={onlinerConsoleView === "issues"} data-active={onlinerConsoleView === "issues"} onClick={() => setOnlinerConsoleView("issues")}>
                    <TriangleAlert className="h-3.5 w-3.5" /> Warnings &amp; errors
                    {onlinerIssueLogs.length ? <span>{onlinerIssueLogs.length}</span> : null}
                  </button>
                </div>
                <div className="onliner-console" role="log" aria-live="polite">
                  {visibleGatewayLogs.length ? <PaginatedList key={onlinerConsoleView} items={[...visibleGatewayLogs].reverse()} label="Gateway log pages">{(pageItems) => (<>
                  {pageItems.map((entry) => {
                    const accountIndex = entry.accountId ? (onlinerSnapshot?.accounts.findIndex((account) => account.id === entry.accountId) ?? -1) : -1;
                    const account = accountIndex >= 0 ? onlinerSnapshot?.accounts[accountIndex] ?? null : null;
                    const accountLabel = account ? account.bot?.username ?? `Bot ${accountIndex + 1}` : entry.accountId ? "Removed bot" : "System";
                    return (
                      <div key={entry.id} className="onliner-console-line" data-level={entry.level}>
                        <time dateTime={entry.timestamp}>{new Date(entry.timestamp).toLocaleTimeString()}</time>
                        <span className="onliner-console-level">{entry.level}</span>
                        <span className="onliner-console-account" title={accountLabel}>{accountLabel}</span>
                        <span className="onliner-console-message">{entry.message}</span>
                      </div>
                    );
                  })}
                  </>)}</PaginatedList> : (
                    <div className="onliner-console-empty">{onlinerConsoleView === "issues" ? "No warnings or errors have been recorded." : "Gateway events will appear here when the Onliner starts."}</div>
                  )}
                </div>
              </section>
            </div>
          </>
        ) : null}

        {activeTab === "settings" ? <SettingsWorkspace
          loading={settingsLoading || (!communityConfig && !settingsError)} error={settingsError}
          onRefresh={() => void refreshSettingsConnections()}
          inviteConversion={inviteConversionAvailable ? { enabled: autoConvertInvites, onChange: changeOrderInviteConversion } : undefined}
          members={{ config: communityConfig, draft: communityConfigDraft, onDraftChange: setCommunityConfigDraft, saving: savingCommunityConfig, onSave: handleSaveCommunityConfig, onRemove: () => void handleClearCommunityConfig() }}
          dcord={{ configured: dcordConfigured, draft: dcordApiKey, onDraftChange: setDcordApiKey, saving: savingDcordApiKey, onSave: handleSaveDcordApiKey, onRemove: () => void handleClearDcordApiKey() }}
          salta7={{ configured: salta7Configured, draft: salta7ApiKey, onDraftChange: setSalta7ApiKey, saving: savingSalta7ApiKey, onSave: handleSaveSalta7ApiKey, onRemove: () => void handleClearSalta7ApiKey(), checking: checkingSalta7, onCheck: () => void handleCheckSalta7() }}
          guilds={{ items: communityGuilds, loading: loadingCommunityGuilds, error: communityGuildsError, leaving: leavingCommunityGuilds, selected: selectedCommunityGuildIds, onSelectionChange: setSelectedCommunityGuildIds,
            onOpen: () => { if (!showCommunityGuildManager) void toggleCommunityGuildManager(); }, onRefresh: () => void loadCommunityGuildList(), onLeave: handleLeaveSelectedCommunityGuilds, progress: communityGuildLeaveProgress }}
        /> : null}
        </div>
      </TimedReveal>

      {communityGuildsPendingLeave.length ? (
        <div className="confirm-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !leavingCommunityGuilds) setCommunityGuildsPendingLeave([]); }}>
          <div className="confirm-modal" role="alertdialog" aria-modal="true" aria-labelledby="leave-community-guilds-title" aria-describedby="leave-community-guilds-description">
            <span className="confirm-modal-icon" aria-hidden="true"><LogOut className="h-5 w-5" /></span>
            <p className="app-kicker text-[var(--app-danger)]">Remove bot</p>
            <h2 id="leave-community-guilds-title">Leave {communityGuildsPendingLeave.length} selected server{communityGuildsPendingLeave.length === 1 ? "" : "s"}?</h2>
            <p id="leave-community-guilds-description">
              Removes the bot and stops deliveries, checks and replacements in these servers.
              {communityGuildsPendingLeave.some((guild) => guild.activeOrderCount > 0)
                ? ` The selection contains ${communityGuildsPendingLeave.reduce((total, guild) => total + guild.activeOrderCount, 0)} PROCESS order${communityGuildsPendingLeave.reduce((total, guild) => total + guild.activeOrderCount, 0) === 1 ? "" : "s"}.`
                : ""}
              {communityGuildsPendingLeave.some((guild) => guild.configured) ? " The configured Members Stock server is also selected." : ""}
            </p>
            {leavingCommunityGuilds && communityGuildLeaveProgress ? (
              <div className="community-guild-progress mt-4" role="status" aria-live="polite">
                <LoaderCircle className="h-4 w-4 animate-spin" />
                <span>
                  <strong>Removing servers · {communityGuildLeaveProgress.completed}/{communityGuildLeaveProgress.total}</strong>
                  <small>{communityGuildLeaveProgress.currentGuilds.length ? `Processing: ${communityGuildLeaveProgress.currentGuilds.map((guild) => guild.name).join(", ")}` : "Preparing the next server..."}</small>
                </span>
              </div>
            ) : null}
            <div className="confirm-modal-actions">
              <Button autoFocus type="button" variant="secondary" disabled={leavingCommunityGuilds} onClick={() => setCommunityGuildsPendingLeave([])}>Cancel</Button>
              <Button type="button" variant="destructive" disabled={leavingCommunityGuilds} onClick={() => void confirmLeaveSelectedCommunityGuilds()}>
                {leavingCommunityGuilds ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <LogOut className="h-4 w-4" />}
                {leavingCommunityGuilds ? "Leaving servers..." : "Leave selected"}
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {communityOnlinerMember || communityOnlinerBulkMembers ? (
        <div className="confirm-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && communityOnlinerActionId === null && communityBulkAction !== "onliner_connect") closeCommunityOnlinerModal(); }}>
          <form className={`confirm-modal community-account-modal${communityOnlinerBulkMembers ? " max-h-[calc(100dvh-40px)] overflow-y-auto" : ""}`} onSubmit={handleConnectCommunityMemberToOnliner} role="dialog" aria-modal="true" aria-labelledby="connect-member-onliner-title">
            <span className="confirm-modal-icon is-success" aria-hidden="true"><RadioTower className="h-5 w-5" /></span>
            <p className="app-kicker text-[var(--app-accent)]">Members Stock · Onliner</p>
            <h2 id="connect-member-onliner-title">Connect {communityOnlinerBulkMembers ? `${communityOnlinerBulkMembers.length} selected accounts` : communityOnlinerMember?.displayName || communityOnlinerMember?.username}</h2>
            <p>{communityOnlinerBulkMembers ? "Connects selected accounts. Already connected accounts are skipped." : "Connects this account through an assigned proxy."}</p>
            <label className="onliner-enabled-card mt-5 text-left">
              <input type="checkbox" checked={communityOnlinerRichPresence} disabled={communityOnlinerActionId !== null || communityBulkAction === "onliner_connect"} onChange={(event) => setCommunityOnlinerRichPresence(event.target.checked)} />
              <Star className="h-4 w-4 text-[var(--app-accent)]" aria-hidden="true" />
              <span><strong>Use Rich Presence</strong><small>Shows account activities.</small></span>
            </label>
            {communityBulkAction === "onliner_connect" ? <p className="community-account-bulk-summary" role="status"><span>{communityOnlinerBulkProgress.completed}/{communityOnlinerBulkProgress.total} processed</span></p> : null}
            {communityOnlinerBulkErrors.length ? <div className="community-account-bulk-errors" role="alert"><div className="community-account-bulk-error-heading"><span aria-hidden="true"><TriangleAlert className="h-4 w-4" /></span><div><strong>{communityOnlinerBulkErrors.length} accounts need attention</strong><small>Only failed accounts remain selected, ready to retry.</small></div></div><ul>{communityOnlinerBulkErrors.slice(0, 12).map((failure, index) => <li key={failure.id}><span>{index + 1}</span><div><strong>{failure.name}</strong><small>{failure.message}</small></div></li>)}</ul>{communityOnlinerBulkErrors.length > 12 ? <small>And {communityOnlinerBulkErrors.length - 12} more failed accounts.</small> : null}</div> : null}
            <div className="confirm-modal-actions">
              <Button type="button" variant="secondary" disabled={communityOnlinerActionId !== null || communityBulkAction === "onliner_connect"} onClick={closeCommunityOnlinerModal}>Cancel</Button>
              <Button autoFocus type="submit" disabled={communityOnlinerActionId !== null || communityBulkAction === "onliner_connect"}>
                {communityOnlinerActionId || communityBulkAction === "onliner_connect" ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <RadioTower className="h-4 w-4" />}
                {communityBulkAction === "onliner_connect" ? `${communityOnlinerBulkProgress.completed}/${communityOnlinerBulkProgress.total} connecting…` : communityOnlinerActionId ? "Connecting..." : communityOnlinerBulkMembers ? `Connect ${communityOnlinerBulkMembers.length} accounts` : "Connect to Onliner"}
              </Button>
            </div>
          </form>
        </div>
      ) : null}

      {communityAccountCategory ? (
        <div className="confirm-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !addingCommunityAccount) closeCommunityAccountModal(); }}>
          <form className={"confirm-modal community-account-modal community-account-add-modal" + (communityUseAuthProxies ? " has-auth-proxies" : "")} onSubmit={handleAddCommunityAccount} role="dialog" aria-modal="true" aria-labelledby="community-account-title">
            <span className="confirm-modal-icon is-success" aria-hidden="true"><UserPlus className="h-5 w-5" /></span>
            <p className="app-kicker text-[var(--app-accent)]">Members Stock · {communityAccountCategory.name}</p>
            <h2 id="community-account-title">Add Discord {communityAccountMode === "bulk" ? "accounts" : "account"}</h2>
            <p>Adds accounts to shared stock. Pool bots can be authorized from Inventory.</p>
            <div className="community-account-mode" role="group" aria-label="Account add mode">
              <Button
                type="button"
                size="sm"
                variant={communityAccountMode === "single" ? "default" : "secondary"}
                disabled={addingCommunityAccount}
                onClick={() => { setCommunityAccountMode("single"); setCommunityAccountToken(""); setCommunityAccountProxies(""); setCommunityAccountBulkErrors([]); setCommunityAccountProgress({ completed: 0, total: 0 }); }}
              >
                <UserPlus className="h-4 w-4" /> Single account
              </Button>
              <Button
                type="button"
                size="sm"
                variant={communityAccountMode === "bulk" ? "default" : "secondary"}
                disabled={addingCommunityAccount}
                onClick={() => { setCommunityAccountMode("bulk"); setCommunityAccountToken(""); setCommunityAccountProxies(""); setCommunityAccountBulkErrors([]); setCommunityAccountProgress({ completed: 0, total: 0 }); }}
              >
                <ListChecks className="h-4 w-4" /> Bulk accounts
              </Button>
            </div>
            <label className="onliner-enabled-card mt-4 text-left">
              <input type="checkbox" checked={communityUseAuthProxies} disabled={addingCommunityAccount} onChange={event => { setCommunityUseAuthProxies(event.target.checked); setCommunityAccountBulkErrors([]); }} />
              <ShieldCheck className="h-4 w-4 text-[var(--app-accent)]" aria-hidden="true" />
              <span><strong>Use dedicated auth proxies</strong><small>One proxy per account. Removed from the pool on disconnect.</small></span>
            </label>
            <div className={communityUseAuthProxies ? "community-account-paired-fields" : ""}>
            <label className="mt-5 grid min-w-0 gap-2 text-left">
              <span className={fieldLabelClass}>{communityAccountMode === "bulk" ? "Account tokens · one per line" : "Account token"}</span>
              {communityAccountMode === "single" ? <span className="onliner-secret-field">
                <Input
                  autoFocus
                  type={showCommunityAccountToken ? "text" : "password"}
                  value={communityAccountToken}
                  maxLength={4096}
                  autoComplete="off"
                  placeholder="Discord account token"
                  disabled={addingCommunityAccount}
                  onChange={(event) => setCommunityAccountToken(event.target.value)}
                />
                <button type="button" aria-label={showCommunityAccountToken ? "Hide account token" : "Show account token"} title={showCommunityAccountToken ? "Hide token" : "Show token"} disabled={addingCommunityAccount} onClick={() => setShowCommunityAccountToken((current) => !current)}>
                  {showCommunityAccountToken ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </span> : (
                <textarea
                  autoFocus
                  className="community-account-bulk-input"
                  value={communityAccountToken}
                  disabled={addingCommunityAccount}
                  spellCheck={false}
                  placeholder={"token_one\ntoken_two\nemail:password:token_three"}
                  onChange={(event) => { setCommunityAccountToken(event.target.value); setCommunityAccountBulkErrors([]); }}
                />
              )}
            </label>
            {communityUseAuthProxies ? (
              <label className="mt-5 grid min-w-0 gap-2 text-left">
                <span className={fieldLabelClass}>{communityAccountMode === "bulk" ? "Auth proxies · one per line" : "Auth proxy"}</span>
                {communityAccountMode === "bulk" ? (
                  <textarea className="community-account-bulk-input" value={communityAccountProxies} disabled={addingCommunityAccount} spellCheck={false} autoComplete="off" placeholder={"socks5://user:pass@host:1080\nhttp://user:pass@host:8080"} onChange={event => { setCommunityAccountProxies(event.target.value); setCommunityAccountBulkErrors([]); }} />
                ) : (
                  <Input type="password" value={communityAccountProxies} maxLength={2000} disabled={addingCommunityAccount} autoComplete="off" placeholder="socks5://user:pass@host:1080" onChange={event => setCommunityAccountProxies(event.target.value)} />
                )}
              </label>
            ) : null}
            </div>
            {communityAccountMode === "bulk" ? (
              <p className="community-account-bulk-summary">
                <span>{parseOnlinerBulkTokenLines(communityAccountToken).length} accounts{communityUseAuthProxies ? " · " + parseOnlinerBulkLines(communityAccountProxies).length + " proxies" : " ready"}</span>
                {communityAccountProgress.total ? <span>{communityAccountProgress.completed}/{communityAccountProgress.total} processed</span> : <span>Maximum 500 per batch</span>}
              </p>
            ) : null}
            {communityAccountBulkErrors.length ? (
              <div className="community-account-bulk-errors" role="alert">
                <div className="community-account-bulk-error-heading">
                  <span aria-hidden="true"><TriangleAlert className="h-4 w-4" /></span>
                  <div><strong>{communityAccountBulkErrors.length} account{communityAccountBulkErrors.length === 1 ? "" : "s"} need attention</strong><small>Failed accounts{communityUseAuthProxies ? " and matching proxies" : ""} remain.</small></div>
                </div>
                <ul>{communityAccountBulkErrors.slice(0, 12).map((failure) => {
                  const presentation = describeCommunityAccountError(failure.message);
                  return (
                    <li key={`${failure.lineNumber}-${failure.message}`}>
                      <span>Line {failure.lineNumber}</span>
                      <div><strong>{presentation.title}</strong><small>{presentation.detail}</small></div>
                    </li>
                  );
                })}</ul>
                {communityAccountBulkErrors.length > 12 ? <small>And {communityAccountBulkErrors.length - 12} more failed lines.</small> : null}
              </div>
            ) : null}
            <label className="onliner-enabled-card mt-4 text-left">
              <input type="checkbox" checked={communityGatewayBeforeAuth} disabled={addingCommunityAccount} onChange={(event) => setCommunityGatewayBeforeAuth(event.target.checked)} />
              <RadioTower className="h-4 w-4 text-[var(--app-accent)]" aria-hidden="true" />
              <span><strong>Connect Gateway before auth</strong><small>Connects before authorization.</small></span>
            </label>
            <label className="onliner-enabled-card mt-3 text-left">
              <input type="checkbox" checked={communityConnectToOnliner} disabled={addingCommunityAccount} onChange={(event) => setCommunityConnectToOnliner(event.target.checked)} />
              <RadioTower className="h-4 w-4 text-[var(--app-accent)]" aria-hidden="true" />
              <span><strong>Connect to Onliner</strong><small>Keeps accounts online after authorization.</small></span>
            </label>
            {communityConnectToOnliner ? (
              <label className="onliner-enabled-card mt-3 text-left">
                <input type="checkbox" checked={communityAccountRichPresence} disabled={addingCommunityAccount} onChange={(event) => setCommunityAccountRichPresence(event.target.checked)} />
                <Star className="h-4 w-4 text-[var(--app-accent)]" aria-hidden="true" />
                <span><strong>Use Rich Presence</strong><small>Shows activities while online.</small></span>
              </label>
            ) : null}
            <div className="confirm-modal-actions">
              <Button type="button" variant="secondary" disabled={addingCommunityAccount} onClick={closeCommunityAccountModal}>Cancel</Button>
              <Button type="submit" disabled={addingCommunityAccount || (communityUseAuthProxies && !communityAccountProxies.trim()) || (communityAccountMode === "single" ? communityAccountToken.trim().length < 20 : !parseOnlinerBulkTokenLines(communityAccountToken).length || parseOnlinerBulkTokenLines(communityAccountToken).length > 500)}>
                {addingCommunityAccount ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
                {addingCommunityAccount ? `${communityAccountProgress.completed}/${communityAccountProgress.total} authorizing...` : communityAccountMode === "bulk" ? "Authorize & add all" : "Authorize & add"}
              </Button>
            </div>
          </form>
        </div>
      ) : null}

      {communityCategoryModalOpen ? (
        <div className="confirm-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !savingCommunityCategory) resetCommunityCategoryDraft(); }}>
          <form className="confirm-modal community-category-modal" onSubmit={handleSaveCommunityCategory} role="dialog" aria-modal="true" aria-labelledby="community-category-title">
            <header className="community-category-modal-header">
              <span className="confirm-modal-icon is-success" aria-hidden="true"><Settings2 className="h-5 w-5" /></span>
              <div>
                <p className="app-kicker text-[var(--app-accent)]">Members Stock</p>
                <h2 id="community-category-title">{editingCommunityCategoryId ? "Edit category" : "Create category"}</h2>
                <p>Stock category and order settings.</p>
              </div>
            </header>
            <div className="community-category-modal-grid">
              <div className="community-category-modal-column">
                <label className="grid gap-2 text-left">
                  <span className={fieldLabelClass}>Category name</span>
                  <Input autoFocus value={communityCategoryDraft.name} maxLength={60} placeholder="Example: Premium members" onChange={(event) => setCommunityCategoryDraft((current) => ({ ...current, name: event.target.value }))} />
                </label>
                <div className="community-category-appearance" style={getCommunityCategoryAppearance(communityCategoryDraft.colorKey)}>
                  <div className="community-category-appearance-heading"><strong>Appearance</strong><small>Used when this category is selected.</small></div>
                  <fieldset className="community-category-icon-picker">
                    <legend className={fieldLabelClass}>Icon</legend>
                    <div className="community-category-icon-options">
                      {Object.entries(COMMUNITY_CATEGORY_ICONS).map(([iconName, Icon]) => (
                        <button key={iconName} type="button" title={iconName} aria-label={iconName} aria-pressed={communityCategoryDraft.iconName === iconName} className={communityCategoryDraft.iconName === iconName ? "is-selected" : ""} onClick={() => setCommunityCategoryDraft((current) => ({ ...current, iconName }))}>
                          <Icon className="h-4 w-4" />
                        </button>
                      ))}
                    </div>
                  </fieldset>
                  <fieldset className="community-category-color-picker">
                    <legend className={fieldLabelClass}>Color</legend>
                    <div className="community-category-color-options">
                      {COMMUNITY_CATEGORY_COLORS.map((color) => (
                        <button key={color.key} type="button" title={color.label} aria-label={color.label} aria-pressed={communityCategoryDraft.colorKey === color.key} className={communityCategoryDraft.colorKey === color.key ? "is-selected" : ""} style={{ "--category-tone": color.tone } as CSSProperties} onClick={() => setCommunityCategoryDraft((current) => ({ ...current, colorKey: color.key }))}>
                          <span />
                        </button>
                      ))}
                    </div>
                  </fieldset>
                </div>
              </div>
              <div className="community-category-modal-column community-category-rules">
                <div className="community-category-rule-heading"><strong>Join methods</strong><small>Available delivery methods.</small></div>
                <div className="community-join-method-options" role="group" aria-label="Enabled join methods">
                  {([
                    { key: "create_invite", label: "Create Invite", detail: "Bot creates and uses an invite", icon: Bot },
                    { key: "experimental_join", label: "Experimental Join", detail: "Apply to Join approval flow", icon: ListChecks },
                    { key: "directly", label: "Directly", detail: "Dcord or Salta7 without a bot", icon: UserPlus }
                  ] as const).map((option) => {
                    const enabled = communityCategoryDraft.joinMethods.includes(option.key);
                    const Icon = option.icon;
                    return (
                      <button
                        key={option.key}
                        type="button"
                        aria-pressed={enabled}
                        className={enabled ? "is-selected" : ""}
                        onClick={() => setCommunityCategoryDraft((current) => ({
                          ...current,
                          joinMethods: enabled ? current.joinMethods.filter((method) => method !== option.key) : [...current.joinMethods, option.key]
                        }))}
                      >
                        <Icon className="h-4 w-4" aria-hidden="true" />
                        <span><strong>{option.label}</strong><small>{option.detail}</small></span>
                        <span className="community-join-method-state status-badge">{enabled ? "Active" : "Off"}</span>
                      </button>
                    );
                  })}
                </div>
                <div className="community-category-rule-heading"><strong>Support period</strong><small>Order support duration.</small></div>
                <div className="community-category-period-options">
                  <label className={!communityCategoryDraft.isPeriodic ? "is-selected" : ""}>
                    <input className="sr-only" type="radio" name="categoryPeriod" checked={!communityCategoryDraft.isPeriodic} onChange={() => setCommunityCategoryDraft((current) => ({ ...current, isPeriodic: false }))} />
                    <Users className="h-4 w-4" /><span><strong>Standard</strong><small>No order support deadline</small></span>
                  </label>
                  <label className={communityCategoryDraft.isPeriodic ? "is-selected" : ""}>
                    <input className="sr-only" type="radio" name="categoryPeriod" checked={communityCategoryDraft.isPeriodic} onChange={() => setCommunityCategoryDraft((current) => ({ ...current, isPeriodic: true }))} />
                    <Timer className="h-4 w-4" /><span><strong>Period based</strong><small>Duration selected per order</small></span>
                  </label>
                </div>
                <div className="community-category-rule-heading"><strong>Check Members replacement</strong><small>Replacement eligibility for Not Live members.</small></div>
                <div className="community-category-period-options community-category-replacement-options">
                  <label className={communityCategoryDraft.checkReplacementEnabled ? "is-selected" : ""}>
                    <input className="sr-only" type="radio" name="categoryCheckReplacement" checked={communityCategoryDraft.checkReplacementEnabled} onChange={() => setCommunityCategoryDraft((current) => ({ ...current, checkReplacementEnabled: true }))} />
                    <RefreshCw className="h-4 w-4" /><span><strong>Enabled</strong><small>Not Live members may be replaced</small></span>
                  </label>
                  <label className={!communityCategoryDraft.checkReplacementEnabled ? "is-selected" : ""}>
                    <input className="sr-only" type="radio" name="categoryCheckReplacement" checked={!communityCategoryDraft.checkReplacementEnabled} onChange={() => setCommunityCategoryDraft((current) => ({ ...current, checkReplacementEnabled: false }))} />
                    <ShieldCheck className="h-4 w-4" /><span><strong>Disabled</strong><small>Check is informational only</small></span>
                  </label>
                </div>
                <div className="community-category-rule-heading"><strong>Monitor Leave all</strong><small>Available only when all order categories allow it.</small></div>
                <div className="community-category-period-options community-category-replacement-options">
                  <label className={communityCategoryDraft.publicLeaveAllEnabled ? "is-selected" : ""}>
                    <input className="sr-only" type="radio" name="categoryPublicLeaveAll" checked={communityCategoryDraft.publicLeaveAllEnabled} onChange={() => setCommunityCategoryDraft((current) => ({ ...current, publicLeaveAllEnabled: true }))} />
                    <LogOut className="h-4 w-4" /><span><strong>Enabled</strong><small>Customers can remove delivered members</small></span>
                  </label>
                  <label className={!communityCategoryDraft.publicLeaveAllEnabled ? "is-selected" : ""}>
                    <input className="sr-only" type="radio" name="categoryPublicLeaveAll" checked={!communityCategoryDraft.publicLeaveAllEnabled} onChange={() => setCommunityCategoryDraft((current) => ({ ...current, publicLeaveAllEnabled: false }))} />
                    <ShieldCheck className="h-4 w-4" /><span><strong>Disabled</strong><small>Leave all is hidden on the customer monitor</small></span>
                  </label>
                </div>
                <div className="community-category-rule-heading"><strong>Reaction workspace</strong><small>Reaction availability for this category.</small></div>
                <div className="community-category-period-options community-category-replacement-options">
                  <label className={communityCategoryDraft.reactionUseEnabled ? "is-selected" : ""}>
                    <input className="sr-only" type="radio" name="categoryReactionUse" checked={communityCategoryDraft.reactionUseEnabled} onChange={() => setCommunityCategoryDraft((current) => ({ ...current, reactionUseEnabled: true }))} />
                    <Sparkles className="h-4 w-4" /><span><strong>Enabled</strong><small>Included in Check members</small></span>
                  </label>
                  <label className={!communityCategoryDraft.reactionUseEnabled ? "is-selected" : ""}>
                    <input className="sr-only" type="radio" name="categoryReactionUse" checked={!communityCategoryDraft.reactionUseEnabled} onChange={() => setCommunityCategoryDraft((current) => ({ ...current, reactionUseEnabled: false }))} />
                    <ShieldCheck className="h-4 w-4" /><span><strong>Disabled</strong><small>Excluded from reactions</small></span>
                  </label>
                </div>
              </div>
            </div>
            <div className="confirm-modal-actions">
              <Button type="button" variant="secondary" disabled={savingCommunityCategory} onClick={resetCommunityCategoryDraft}>Cancel</Button>
              <Button type="submit" disabled={savingCommunityCategory || !communityCategoryDraft.name.trim() || !communityCategoryDraft.joinMethods.length}>{savingCommunityCategory ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}{savingCommunityCategory ? "Saving..." : editingCommunityCategoryId ? "Save changes" : "Create category"}</Button>
            </div>
          </form>
        </div>
      ) : null}

      {communityOrderTransferSource ? <OrderCategoryTransferDialog source={communityOrderTransferSource} categories={communityCategories} onClose={() => setCommunityOrderTransferSource(null)} onMoved={async () => { setOrders(await loadTrackedOrders()); }} /> : null}

      {communityCategoryPendingDeletion ? (
        <div className="confirm-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !savingCommunityCategory) setCommunityCategoryPendingDeletion(null); }}>
          <div className="confirm-modal" role="alertdialog" aria-modal="true" aria-labelledby="delete-category-title">
            <span className="confirm-modal-icon" aria-hidden="true"><TriangleAlert className="h-5 w-5" /></span>
            <p className="app-kicker text-[var(--app-danger)]">Delete category</p>
            <h2 id="delete-category-title">Delete “{communityCategoryPendingDeletion.name}”?</h2>
            <p>Permanently deletes this empty category.</p>
            <div className="confirm-modal-actions">
              <Button autoFocus type="button" variant="secondary" disabled={savingCommunityCategory} onClick={() => setCommunityCategoryPendingDeletion(null)}>Keep category</Button>
              <Button type="button" variant="destructive" disabled={savingCommunityCategory} onClick={() => void handleDeleteCommunityCategory()}>{savingCommunityCategory ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}{savingCommunityCategory ? "Deleting..." : "Delete category"}</Button>
            </div>
          </div>
        </div>
      ) : null}

      {orderPendingDeletion ? (
        <div
          className="confirm-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !deletingTrackedOrder) setOrderPendingDeletion(null);
          }}
        >
          <div className="confirm-modal" role="alertdialog" aria-modal="true" aria-labelledby="delete-order-title" aria-describedby="delete-order-description">
            <span className="confirm-modal-icon" aria-hidden="true"><TriangleAlert className="h-5 w-5" /></span>
            <p className="app-kicker text-[var(--app-danger)]">Remove order</p>
            <h2 id="delete-order-title">Stop tracking this order?</h2>
            <p id="delete-order-description">
              Removes <strong>{orderPendingDeletion.uniqid}</strong> from Orders. {orderPendingDeletion.provider === "community"
                ? "Waiting delivery is cancelled; reserved members return to stock."
                : orderPendingDeletion.provider === "dcord"
                  ? "Active delivery prevents removal."
                  : "The provider order stays active."}
            </p>
            <div className="confirm-modal-actions">
              <Button autoFocus type="button" variant="secondary" disabled={deletingTrackedOrder} onClick={() => setOrderPendingDeletion(null)}>Keep order</Button>
              <Button type="button" variant="destructive" disabled={deletingTrackedOrder} onClick={() => void confirmTrackedOrderDeletion()}>
                {deletingTrackedOrder ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Trash2 className="h-4 w-4" aria-hidden="true" />}
                {deletingTrackedOrder ? "Removing..." : "Remove order"}
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {orderPendingAutoLeave ? (
        <div
          className="confirm-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && autoLeavingOrderId === null) setOrderPendingAutoLeave(null);
          }}
        >
          <div className="confirm-modal" role="alertdialog" aria-modal="true" aria-labelledby="auto-leave-order-title" aria-describedby="auto-leave-order-description">
            <span className="confirm-modal-icon" aria-hidden="true"><LogOut className="h-5 w-5" /></span>
            <p className="app-kicker text-[var(--app-accent-bright)]">Expired support</p>
            <h2 id="auto-leave-order-title">Auto leave expired members?</h2>
            <p id="auto-leave-order-description">
              Delivered members in <strong>{orderPendingAutoLeave.uniqid}</strong> will leave {orderPendingAutoLeave.serverName || orderPendingAutoLeave.serverId || "the Discord server"} one every 5 minutes, starting in 5 minutes.
            </p>
            <div className="confirm-modal-actions">
              <Button autoFocus type="button" variant="secondary" disabled={autoLeavingOrderId !== null} onClick={() => setOrderPendingAutoLeave(null)}>Cancel</Button>
              <Button type="button" variant="destructive" disabled={autoLeavingOrderId !== null} onClick={() => void confirmExpiredOrderAutoLeave()}>
                {autoLeavingOrderId ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" /> : <LogOut className="h-4 w-4" aria-hidden="true" />}
                {autoLeavingOrderId ? "Scheduling..." : "Schedule auto leave"}
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {macBoosts.receiptOpen && !boostScreeningPendingPayload && !ageRestrictionPending ? <MacBoostsDeliveryDialog key={macBoosts.requestId}
        receipt={macBoosts.receipt} submittedTarget={macBoosts.submittedTarget} error={macBoosts.receiptError}
        onClose={() => macBoosts.setReceiptOpen(false)} onCheck={macBoosts.recheckReceipt} /> : null}

      {orderConfirmationPayload ? <OrderConfirmationDialog service={isCommunityService(orderConfirmationPayload.service)
                    ? orderConfirmationPayload.categoryAllocations?.map((allocation) => `${communityCategories.find((category) => category.id === allocation.categoryId)?.name ?? allocation.categoryId} × ${allocation.amount}`).join(" + ")
                      ?? communityCategories.find((category) => category.id === orderConfirmationPayload.categoryId)?.name
                      ?? "Members 2"
                    : (SERVICE_OPTIONS.find((option) => option.value === orderConfirmationPayload.service)?.title ?? orderConfirmationPayload.service)} amount={orderConfirmationPayload.amount} invite={orderConfirmationPayload.id} busy={creating} onClose={() => setOrderConfirmationPayload(null)} onConfirm={() => void confirmCreateOrder()}>
              {(orderConfirmationPayload.duration || orderConfirmationPayload.delay || orderConfirmationPayload.macBoostsProduct) ? (
                <div className="order-confirm-meta">
                  {orderConfirmationPayload.duration ? <span><History className="h-3.5 w-3.5" />{orderConfirmationPayload.boostStockPool === "rotating" ? `Rotating stock · ${getRotatingDurationDays(orderConfirmationPayload)} days` : `${orderConfirmationPayload.duration} month`}</span> : null}
                  {orderConfirmationPayload.duration ? <span><Bot className="h-3.5 w-3.5" />{getBoostProviderName(orderConfirmationPayload.boostProvider)}</span> : null}
                  {orderConfirmationPayload.macBoostsProduct ? <span><Bot className="h-3.5 w-3.5" />{MACBOOSTS_SERVICE.name} · {orderConfirmationPayload.macBoostsProduct.label}</span> : null}
                  {isCommunityService(orderConfirmationPayload.service) && orderConfirmationPayload.joinMethod !== "directly" ? <span><Bot className="h-3.5 w-3.5" />Automatic bot assignment</span> : null}
                  {orderConfirmationPayload.duration && orderConfirmationPayload.boostProvider === "dcord" && orderConfirmationPayload.boostStockPool !== "rotating" ? <span><ShieldCheck className="h-3.5 w-3.5" />{orderConfirmationPayload.amount / 2} proxies</span> : null}
                  {isCommunityService(orderConfirmationPayload.service) ? <span><ListChecks className="h-3.5 w-3.5" />{orderConfirmationPayload.joinMethod === "experimental_join" ? "Experimental Join" : orderConfirmationPayload.joinMethod === "directly" ? `Directly · ${orderConfirmationPayload.directJoinProvider === "dcord" ? "Dcord" : "Salta7"}` : "Create Invite"}</span> : null}
                  {orderConfirmationPayload.delay ? <span><Timer className="h-3.5 w-3.5" />{orderConfirmationPayload.speedProfile === "balanced2" ? `${getCommunitySpeedLabel(orderConfirmationPayload.speedProfile)} · ${getCommunitySpeedRange(orderConfirmationPayload.speedProfile)}` : `${orderConfirmationPayload.delay}s delay`}</span> : null}
                  {isCommunityService(orderConfirmationPayload.service) && (orderConfirmationPayload.categoryAllocations?.some((allocation) => communityCategories.find((category) => category.id === allocation.categoryId)?.isPeriodic) || communityCategories.find((category) => category.id === orderConfirmationPayload.categoryId)?.isPeriodic) && orderConfirmationPayload.durationMonths ? <span><History className="h-3.5 w-3.5" />{orderConfirmationPayload.durationMonths} month support</span> : null}
                  {orderConfirmationPayload.reactionLimit ? <span><Sparkles className="h-3.5 w-3.5" />{orderConfirmationPayload.amount} initial · {orderConfirmationPayload.reactionLimit} / 24h after</span> : null}
                </div>
              ) : null}
      </OrderConfirmationDialog> : null}

      {ageRestrictionPending ? <OrderAgeRestrictionWarning unknown={ageRestrictionPending.unknown}
        service={isBoostService(ageRestrictionPending.payload.service) ? "Server boosts" : "Members"}
        amount={ageRestrictionPending.payload.amount} invite={ageRestrictionPending.payload.id} busy={creating}
        onClose={() => setAgeRestrictionPending(null)} onConfirm={() => void continueOrderDespiteAgeRestriction()} /> : null}

      {communityMemberPendingDeletion ? (
        <div
          className="confirm-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && removingCommunityUserId === null) setCommunityMemberPendingDeletion(null);
          }}
        >
          <div className="confirm-modal" role="alertdialog" aria-modal="true" aria-labelledby="delete-member-title" aria-describedby="delete-member-description">
            <span className="confirm-modal-icon" aria-hidden="true"><TriangleAlert className="h-5 w-5" /></span>
            <p className="app-kicker text-[var(--app-danger)]">Remove member</p>
            <h2 id="delete-member-title">Remove this user?</h2>
            <p id="delete-member-description">Removes <strong>{communityMemberPendingDeletion.username}</strong> from stock. S2Tools authorization stays active.</p>
            <div className="confirm-modal-actions">
              <Button autoFocus type="button" variant="secondary" disabled={removingCommunityUserId !== null} onClick={() => setCommunityMemberPendingDeletion(null)}>Keep user</Button>
              <Button type="button" variant="destructive" disabled={removingCommunityUserId !== null} onClick={() => void removeConnectedCommunityUser(communityMemberPendingDeletion)}>
                {removingCommunityUserId === communityMemberPendingDeletion.id ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Trash2 className="h-4 w-4" aria-hidden="true" />}
                {removingCommunityUserId === communityMemberPendingDeletion.id ? "Removing..." : "Remove user"}
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {communityBulkDeleteOpen ? (
        <div
          className="confirm-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && communityBulkAction === null) setCommunityBulkDeleteOpen(false);
          }}
        >
          <div className="confirm-modal" role="alertdialog" aria-modal="true" aria-labelledby="bulk-delete-members-title" aria-describedby="bulk-delete-members-description">
            <span className="confirm-modal-icon" aria-hidden="true"><TriangleAlert className="h-5 w-5" /></span>
            <p className="app-kicker text-[var(--app-danger)]">Bulk remove</p>
            <h2 id="bulk-delete-members-title">Remove {selectedCommunityMemberIds.length} selected members?</h2>
            <p id="bulk-delete-members-description">Removes selected members from stock. Reserved members are kept.</p>
            <div className="confirm-modal-actions">
              <Button autoFocus type="button" variant="secondary" disabled={communityBulkAction !== null} onClick={() => setCommunityBulkDeleteOpen(false)}>Keep members</Button>
              <Button type="button" variant="destructive" disabled={communityBulkAction !== null} onClick={() => void removeSelectedCommunityMembers()}>
                {communityBulkAction === "delete" ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Trash2 className="h-4 w-4" aria-hidden="true" />}
                {communityBulkAction === "delete" ? "Removing..." : "Remove selected"}
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {boostScreeningPendingPayload ? (
        <div
          className="confirm-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !creating) setBoostScreeningPendingPayload(null);
          }}
        >
          <div className="confirm-modal boost-screening-modal" role="alertdialog" aria-modal="true" aria-labelledby="boost-screening-title" aria-describedby="boost-screening-description">
            <span className="confirm-modal-icon" aria-hidden="true"><TriangleAlert className="h-5 w-5" /></span>
            <p className="app-kicker text-[var(--app-danger)]">Boost warning</p>
            <h2 id="boost-screening-title">Registration form is enabled</h2>
            <p id="boost-screening-description">
              Delivery requires an invite with <strong>Bypass Join Application</strong> enabled.
            </p>
            <div className="confirm-modal-actions">
              <Button autoFocus type="button" variant="secondary" disabled={creating} onClick={() => setBoostScreeningPendingPayload(null)}>Cancel</Button>
              <Button type="button" variant="secondary" disabled={creating} onClick={() => void copyBoostBypassInviteMessage()}>
                <Copy className="h-4 w-4" aria-hidden="true" /> Copy
              </Button>
              <Button type="button" variant="destructive" disabled={creating} onClick={() => void continueBoostOrderDespiteScreening()}>
                {creating ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" /> : <TriangleAlert className="h-4 w-4" aria-hidden="true" />}
                {creating ? "Creating..." : "Continue anyway"}
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {editingOnlinerAccountId ? (
        <div
          className="confirm-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeOnlinerAccountEditor();
          }}
        >
          <div className="confirm-modal onliner-account-edit-modal w-[min(620px,calc(100vw-2rem))] max-w-none" role="dialog" aria-modal="true" aria-labelledby="onliner-account-edit-title">
            <span className="confirm-modal-icon is-success" aria-hidden="true"><Pencil className="h-5 w-5" /></span>
            <p className="app-kicker text-[var(--app-accent)]">Bot profile</p>
            <h2 id="onliner-account-edit-title">Edit token</h2>
            <p>Changing the token restarts this account's connection.</p>

            <form onSubmit={handleUpdateOnlinerAccount} className="mt-5 grid gap-4">
              <label className="grid gap-2">
                <span className={fieldLabelClass}>Bot token</span>
                <span className="onliner-secret-field">
                  <Input
                    type={showOnlinerEditToken ? "text" : "password"}
                    value={onlinerEditDraft.botToken}
                    onChange={(event) => setOnlinerEditDraft((current) => ({ ...current, botToken: event.target.value }))}
                    placeholder={loadingOnlinerCredentials ? "Loading encrypted token..." : "Discord bot token"}
                    autoComplete="new-password"
                    disabled={loadingOnlinerCredentials || savingOnlinerAccount}
                    autoFocus
                  />
                  <button type="button" aria-label={showOnlinerEditToken ? "Hide bot token" : "Show bot token"} title={showOnlinerEditToken ? "Hide token" : "Show token"} disabled={loadingOnlinerCredentials} onClick={() => setShowOnlinerEditToken((current) => !current)}>
                    {showOnlinerEditToken ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </span>
              </label>
              <label className="grid gap-2">
                <span className={fieldLabelClass}>Assigned proxy</span>
                <Input
                  type="text"
                  value={loadingOnlinerCredentials ? "Loading assigned proxy..." : onlinerEditDraft.proxyUrl || "No proxy assigned"}
                  readOnly
                  disabled={loadingOnlinerCredentials}
                  aria-busy={loadingOnlinerCredentials}
                  spellCheck={false}
                />
              </label>
              <label className="onliner-enabled-card">
                <input
                  type="checkbox"
                  checked={onlinerEditDraft.richPresenceEnabled}
                  onChange={(event) => setOnlinerEditDraft((current) => ({ ...current, richPresenceEnabled: event.target.checked }))}
                  disabled={loadingOnlinerCredentials || savingOnlinerAccount}
                />
                <span className="stat-icon" aria-hidden="true"><Star className="h-4 w-4" /></span>
                <span><strong>Use Rich Presence</strong><small>Shows account activities.</small></span>
              </label>
              <div className="onliner-edit-note">
                <KeyRound className="h-4 w-4" aria-hidden="true" />
                <span>The token is loaded only for this edit session and cleared when the modal closes.</span>
              </div>
              <div className="confirm-modal-actions">
                <Button type="button" variant="secondary" disabled={savingOnlinerAccount} onClick={closeOnlinerAccountEditor}>Cancel</Button>
                <Button type="submit" disabled={loadingOnlinerCredentials || savingOnlinerAccount || !onlinerEditDraft.botToken.trim()}>
                  {savingOnlinerAccount ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                  {savingOnlinerAccount ? "Saving..." : "Save profile"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {showOnlinerBulkModal ? (
        <div
          className="confirm-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !addingOnlinerBulk) setShowOnlinerBulkModal(false);
          }}
        >
          <div className="confirm-modal add-tokens-modal onliner-bulk-modal w-[min(760px,calc(100vw-2rem))] max-w-none" role="dialog" aria-modal="true" aria-labelledby="onliner-bulk-title">
            <span className="confirm-modal-icon is-success" aria-hidden="true"><Bot className="h-5 w-5" /></span>
            <p className="app-kicker text-[var(--app-accent)]">Onliner</p>
            <h2 id="onliner-bulk-title">Bulk add bot profiles</h2>
            <p>Connects accounts through automatically assigned proxies.</p>

            <form onSubmit={handleAddOnlinerAccountsBulk} className="mt-5 grid gap-4">
              <div className="grid gap-4">
                <label className="grid gap-2">
                  <span className={fieldLabelClass}>Bot tokens · one per line</span>
                  <textarea
                    className="ui-input min-h-80 resize-y rounded-xl px-3.5 py-3 font-mono text-xs leading-6"
                    value={onlinerBulkTokenDraft}
                    onChange={(event) => setOnlinerBulkTokenDraft(event.target.value)}
                    placeholder={"BOT_TOKEN_1\na:s:BOT_TOKEN_2\nBOT_TOKEN_3"}
                    autoFocus
                  />
                  <span className="text-xs text-[var(--app-muted)]">{parseOnlinerBulkTokenLines(onlinerBulkTokenDraft).length} token(s) · a:s:token supported</span>
                </label>
              </div>
              <div className="onliner-bulk-help">
                <span><strong>Proxy pool</strong><code>{onlinerProxyCount} saved</code></span>
                <span><strong>Assignment</strong><code>Least used</code></span>
                <span><strong>Remaining capacity</strong><code>{Math.max(0, DISCORD_ONLINER_ACCOUNT_LIMIT - (onlinerSnapshot?.accounts.length ?? 0))}</code></span>
              </div>
              <label className="onliner-enabled-card">
                <input
                  type="checkbox"
                  checked={onlinerBulkRichPresenceEnabled}
                  onChange={(event) => setOnlinerBulkRichPresenceEnabled(event.target.checked)}
                />
                <span className="stat-icon" aria-hidden="true"><Star className="h-4 w-4" /></span>
                <span><strong>Use Rich Presence for these profiles</strong><small>This choice applies to every bot in this bulk import.</small></span>
              </label>
              <div className="confirm-modal-actions">
                <Button type="button" variant="secondary" disabled={addingOnlinerBulk} onClick={() => setShowOnlinerBulkModal(false)}>Cancel</Button>
                <Button type="button" variant="secondary" disabled={addingOnlinerBulk || !onlinerBulkTokenDraft} onClick={() => setOnlinerBulkTokenDraft("")}>Clear input</Button>
                <Button type="submit" disabled={addingOnlinerBulk || !onlinerBulkTokenDraft.trim() || !onlinerProxyCount || (onlinerSnapshot?.accounts.length ?? 0) >= DISCORD_ONLINER_ACCOUNT_LIMIT}>
                  {addingOnlinerBulk ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                  {addingOnlinerBulk ? "Adding..." : "Add profiles"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {onlinerAccountsPendingRemoval.length ? (
        <div className="confirm-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !onlinerBulkAction) setOnlinerAccountsPendingRemoval([]); }}>
          <div className="confirm-modal" role="dialog" aria-modal="true" aria-labelledby="remove-onliner-bots-title" onKeyDown={(event) => { if (event.key === "Escape" && !onlinerBulkAction) setOnlinerAccountsPendingRemoval([]); }}>
            <span className="confirm-modal-icon" aria-hidden="true"><Trash2 className="h-5 w-5" /></span>
            <h2 id="remove-onliner-bots-title">Remove {onlinerAccountsPendingRemoval.length} bot profiles?</h2>
            <p>Removes selected accounts from Onliner and disconnects them.</p>
            <div className="mt-5 flex justify-end gap-3">
              <Button autoFocus type="button" variant="secondary" disabled={Boolean(onlinerBulkAction)} onClick={() => setOnlinerAccountsPendingRemoval([])}>Cancel</Button>
              <Button type="button" variant="destructive" disabled={Boolean(onlinerBulkAction)} onClick={() => void handleOnlinerBulkAction("remove", onlinerAccountsPendingRemoval)}>{onlinerBulkAction ? "Removing…" : `Remove ${onlinerAccountsPendingRemoval.length} bots`}</Button>
            </div>
          </div>
        </div>
      ) : null}

      {showAddOnlinerProxiesModal ? (
        <div className="confirm-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !addingOnlinerProxies) setShowAddOnlinerProxiesModal(false); }}>
          <div className="confirm-modal add-tokens-modal w-[min(620px,calc(100vw-2rem))] max-w-none" role="dialog" aria-modal="true" aria-labelledby="add-onliner-proxies-title">
            <span className="confirm-modal-icon is-success" aria-hidden="true"><Globe2 className="h-5 w-5" /></span>
            <p className="app-kicker text-[var(--app-accent)]">Gateway routing</p>
            <h2 id="add-onliner-proxies-title">Add proxies</h2>
            <p>Adds proxies without changing active connections.</p>
            <form className="mt-5 grid gap-4" onSubmit={handleAddOnlinerProxies}>
              <label className="grid gap-2">
                <span className={fieldLabelClass}>Proxies · one per line</span>
                <textarea className="ui-input min-h-56 resize-y rounded-xl px-3.5 py-3 font-mono text-xs leading-6" value={onlinerProxyAddDraft} onChange={(event) => setOnlinerProxyAddDraft(event.target.value)} onBlur={() => setOnlinerProxyAddDraft((value) => normalizeOnlinerProxyImportDraft(value))} placeholder={"host:port:user:pass:old_ip\nsocks5://user:pass@host:port\nhost:port:user:pass"} autoFocus />
                <span className="text-xs text-[var(--app-muted)]">host:port:user:pass[:old_ip] → SOCKS5. Duplicates are skipped.</span>
                <span className="text-xs text-[var(--app-muted)]">{parseProxyDraft(onlinerProxyAddDraft).length} new line(s) ready · duplicates will be skipped</span>
              </label>
              <div className="confirm-modal-actions">
                <Button type="button" variant="secondary" disabled={addingOnlinerProxies} onClick={() => setShowAddOnlinerProxiesModal(false)}>Cancel</Button>
                <Button type="submit" disabled={addingOnlinerProxies || !parseProxyDraft(onlinerProxyAddDraft).length}>
                  {addingOnlinerProxies ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                  {addingOnlinerProxies ? "Adding..." : "Add proxies"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {showAddTokensModal ? (
        <div
          className="confirm-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !savingBoostStock) setShowAddTokensModal(false);
          }}
        >
          <div className="confirm-modal add-tokens-modal w-[min(920px,calc(100vw-2rem))] max-w-none" role="dialog" aria-modal="true" aria-labelledby="add-tokens-title">
            <span className="confirm-modal-icon is-success" aria-hidden="true"><Plus className="h-5 w-5" /></span>
            <p className="app-kicker text-[var(--app-accent)]">Stock</p>
            <h2 id="add-tokens-title">Add boost tokens</h2>
            <p>Stores accounts for Boosts orders.</p>

            <form onSubmit={handleSaveBoostStock} className="mt-5 grid gap-5">
              <label className="boost-stock-format-toggle">
                <input
                  type="checkbox"
                  checked={removeBoostTokenTwoFactor}
                  onChange={(event) => setRemoveBoostTokenTwoFactor(event.target.checked)}
                />
                <span>
                  <strong>Remove 2FA field</strong>
                  <small>2FA fields are excluded from stored tokens.</small>
                </span>
              </label>
              <div className="grid gap-4 md:grid-cols-2">
                <label className="grid gap-2">
                  <span className={fieldLabelClass}>1 month tokens</span>
                  <textarea
                    className="ui-input min-h-72 resize-y rounded-xl px-3.5 py-3 font-mono text-xs"
                    value={boostTokenDrafts.oneMonthTokens}
                    onChange={(event) => setBoostTokenDrafts((current) => ({ ...current, oneMonthTokens: event.target.value }))}
                    placeholder="One token per line"
                    autoFocus
                  />
                  <span className="text-xs text-[var(--app-muted)]">Current capacity: {boostStock.oneMonth * 2} boosts</span>
                </label>

                <label className="grid gap-2">
                  <span className={fieldLabelClass}>3 month tokens</span>
                  <textarea
                    className="ui-input min-h-72 resize-y rounded-xl px-3.5 py-3 font-mono text-xs"
                    value={boostTokenDrafts.threeMonthTokens}
                    onChange={(event) => setBoostTokenDrafts((current) => ({ ...current, threeMonthTokens: event.target.value }))}
                    placeholder="One token per line"
                  />
                  <span className="text-xs text-[var(--app-muted)]">Current capacity: {boostStock.threeMonth * 2} boosts</span>
                </label>
              </div>

              <div className="confirm-modal-actions">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={savingBoostStock}
                  onClick={() => setShowAddTokensModal(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={savingBoostStock || (!boostTokenDrafts.oneMonthTokens && !boostTokenDrafts.threeMonthTokens)}
                  onClick={() => setBoostTokenDrafts(EMPTY_BOOST_TOKEN_DRAFTS)}
                >
                  Clear input
                </Button>
                <Button type="submit" disabled={savingBoostStock}>
                  {savingBoostStock ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Plus className="h-4 w-4" aria-hidden="true" />}
                  {savingBoostStock ? "Saving..." : "Add to stock"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
