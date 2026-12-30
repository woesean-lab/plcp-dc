import type { CommunityInviteRestriction } from "../shared/community-invite-restriction.mjs";

export type CommunityServiceType = "COMMUNITY-OFFLINE" | "COMMUNITY-ONLINE";
export type BoostServiceType = "DCORD-BOOSTS";
export type ServiceType = CommunityServiceType | BoostServiceType;
export type OrderProvider = "community" | "dcord";
export type BoostDuration = 1 | 3;
export type BoostStockPool = "regular" | "rotating";
export type BoostProvider = "dcord" | "salta7" | "boostspanel";
export type ExternalBoostDelivery = { provider: "solarix" | "macboosts"; packageLabel: string };
export type CommunityJoinMethod = "create_invite" | "experimental_join" | "directly";
export type CommunityDirectProvider = "salta7" | "dcord";

export type CommunityMemberResult = {
  index: number;
  username: string;
  avatarUrl: string | null;
  categoryId?: string;
  allocationId?: string;
  state: string;
  details: string;
  completedAt?: string;
  authorizationStatus?: string;
  authorizationDetails?: string;
  authorizationCheckedAt?: string;
  membershipStatus?: string;
  membershipDetails?: string;
  membershipLeaveSource?: string;
  leaveAllStatus?: string;
  onlinerLive?: boolean;
  onlinerConnectionState?: string;
  onlinerDetails?: string;
  onlinerCheckedAt?: string;
  reactionState?: string;
  reactionEmoji?: string;
  reactionDetails?: string;
  reactionEligible?: boolean;
  reactionRequestId?: string;
  autoLeaveStatus?: string;
  autoLeaveDetails?: string;
  autoLeaveScheduledAt?: string;
  autoLeaveAttemptedAt?: string;
  autoLeaveCompletedAt?: string;
};

export interface CommunityCategoryAllocation {
  allocationId?: string;
  categoryId: string;
  categoryName?: string;
  colorKey?: string;
  amount: number;
  added?: number;
  isPeriodic?: boolean;
  checkReplacementEnabled?: boolean;
  reactionUseEnabled?: boolean;
  durationMonths?: number | null;
  expiredAt?: string | null;
}

export interface CustomerOrderReactions {
  enabled: boolean;
  disabled: boolean;
  settingsRevision: number;
  canConfigure: boolean;
  ready: boolean;
  dailyLimit: number;
  todayLimit: number;
  firstDay: boolean;
  firstDayLimit: number;
  enabledAt: string | number | null;
  totalUsed: number;
  used: number;
  remaining: number;
  completed: number;
  failed: number;
  eligibleMembers: number;
  expiresAt: string | null;
  quotaDay: string;
  resetsAt: string | null;
  requests: Array<{
    id: string;
    messageLink: string;
    requestedCount: number;
    assignedCount: number;
    emojiCount?: number;
    emojis?: string[];
    createdAt: string;
    completedCount: number;
    failedCount: number;
    cancelledCount: number;
    pendingMessage?: string;
    pendingWarning?: boolean;
    lastProgressAt?: string;
    failureMessages?: string[];
  }>;
}

export type OrderReactionOverview = Omit<CustomerOrderReactions, "requests">;

export interface CommunityAutoLeaveJob {
  id: string;
  status: "running" | "completed" | "completed_with_errors" | string;
  total: number;
  processed: number;
  left: number;
  alreadyLeft: number;
  failed: number;
  intervalSeconds: number;
  startedAt: string;
  nextRunAt?: string | null;
  completedAt?: string | null;
}

export interface CommunityLeaveProgress {
  status: string;
  total: number;
  processed: number;
  failed: number;
  startedAt?: string;
  updatedAt?: string;
}

export type OrderStatus =
  | "NEW"
  | "PROCESS"
  | "COMPLETED"
  | "TERMINATED"
  | "INVALID"
  | "ERROR"
  | string;

export interface CreateOrderPayload {
  useBotPool?: boolean;
  newBot?: { botToken: string; clientSecret: string };
  autoReplace?: boolean;
  boostProvider?: BoostProvider;
  removeTwoFactor?: boolean;
  service: ServiceType;
  id: string;
  amount: number;
  delay?: number;
  duration?: BoostDuration;
  boostStockPool?: "regular" | "rotating";
  rotatingDurationDays?: number;
  useProxy?: boolean;
  concurrency?: number;
  allowMembershipScreening?: boolean;
  allowAgeRestricted?: boolean;
  categoryId?: string;
  categoryAllocations?: CommunityCategoryAllocation[];
  durationMonths?: number;
  speedProfile?: "safe" | "balanced" | "balanced2" | "fast" | "custom";
  joinMethod?: CommunityJoinMethod;
  directJoinProvider?: CommunityDirectProvider;
  isEldoradoSale?: boolean;
  reactionLimit?: number;
  humanizerPackageId?: string;
  resolvedGuildId?: string;
  resolvedGuildName?: string;
  resolvedMemberCount?: number;
  resolvedBypassesJoinApplication?: boolean;
}

export interface CreateOrderResponse {
  status?: OrderStatus;
  details?: string;
  waitingCode?: string | null;
  rotatingDurationDays?: number;
  concurrency?: number;
  automaticBot?: boolean;
  botApplicationId?: string;
  botName?: string;
  poolBotId?: string;
  customBot?: boolean;
  uniqid: string;
  bot_invite?: string;
  serverId?: string;
  serverName?: string;
  serverMemberCount?: number;
  cost?: number;
  categoryId?: string;
  categoryName?: string;
  categoryAllocations?: CommunityCategoryAllocation[];
  categoryIsPeriodic?: boolean;
  categoryCheckReplacementEnabled?: boolean;
  reactionMessageLink?: string;
  reactionCapacity?: number;
  durationMonths?: number | null;
  joinMethod?: CommunityJoinMethod;
  directJoinProvider?: CommunityDirectProvider;
  createdAt?: string;
  expiredAt?: string | null;
}

export interface CommunityDeliveryTransferPreview {
  amount: number;
  serverId: string;
  serverName: string;
  serverIconUrl: string | null;
  serverMemberCount: number | null;
  waitingForBot: boolean;
}

export interface OrderTransferRecord {
  orderId: string;
  transferredAt: string;
  amount?: number;
  serverName?: string;
  requestedVia?: "admin" | "monitor";
}

export interface CommunityJoinFailureDiagnostics {
  consecutiveFailures: number;
  inviteCheck: "valid" | "invalid" | "rate_limited" | "unknown" | null;
  checkedAt: string | null;
}

export interface OrderStatusResponse {
  externalBoost?: Pick<ExternalBoostDelivery, "packageLabel">;
  waitingCode?: string | null;
  joinFailureDiagnostics?: CommunityJoinFailureDiagnostics | null;
  queuedBehindOrderId?: string | null;
  deliveryCancelled?: boolean;
  humanizer?: import("./lib/public-humanizer").PublicHumanizerState;
  deliveryTransferStatuses?: string[];
  remainingTransfer?: OrderTransferRecord & { amount: number; serverName: string };
  transferredFrom?: OrderTransferRecord;
  automaticBot?: boolean;
  poolBotId?: string;
  customBot?: boolean;
  botName?: string;
  botApplicationId?: string;
  inviteRestriction?: CommunityInviteRestriction;
  autoReplace?: boolean;
  autoReplaceRounds?: number;
  autoReplaceStopped?: string;
  boostProvider?: BoostProvider;
  removeTwoFactor?: boolean;
  customerReactions?: CustomerOrderReactions;
  boostStockPool?: BoostStockPool;
  rotatingDurationDays?: number;
  uniqid: string;
  status?: OrderStatus;
  details?: string;
  added?: number;
  amount?: number;
  quantity?: number;
  delay?: string | number;
  createdAt?: string | number;
  created_at?: string | number;
  expiredAt?: string | number | null;
  expired_at?: string | number | null;
  type?: string;
  serverId?: string;
  serverName?: string;
  serverInvite?: string;
  serverMemberCount?: number;
  categoryId?: string;
  categoryName?: string;
  categoryAllocations?: CommunityCategoryAllocation[];
  categoryIsPeriodic?: boolean;
  categoryCheckReplacementEnabled?: boolean;
  reactionMessageLink?: string;
  reactionCapacity?: number;
  reactionRequests?: Array<{
    id: string;
    messageLink: string;
    requestedCount: number;
    assignedCount: number;
    emojiCount?: number;
    emojis?: string[];
    createdAt: string;
    autoStopReason?: string;
    autoStoppedAt?: string;
    assignments?: Array<{
      discordUserId: string;
      reactionState?: string;
      reactionEmoji?: string;
      reactionDetails?: string;
      reactionCompletedAt?: string;
    }>;
  }>;
  durationMonths?: number | null;
  error?: string;
  canManageDcordTokens?: boolean;
  dcordRejoinJob?: {
    status: "running" | "completed" | "partial" | "failed" | string;
    total: number;
    completed: number;
    succeeded: number;
    failed: number;
    startedAt?: string;
    completedAt?: string;
    error?: string;
    results?: Array<{
      index: number;
      token: string;
      state: "waiting" | "running" | "success" | "failed" | string;
      joinStatus?: string;
      message?: string;
      dcordTaskId?: string;
    }>;
  };
  canManageCommunityMembers?: boolean;
  canPublicLeaveAll?: boolean;
  publicLeaveAllEnabled?: boolean;
  publicLeaveAllUsed?: boolean;
  memberLeaveProgress?: CommunityLeaveProgress | null;
  membersLeaveJob?: CommunityLeaveProgress | null;
  delayUpdateCooldownSeconds?: number;
  restartCooldownSeconds?: number;
  speedProfile?: "safe" | "balanced" | "balanced2" | "fast" | "custom";
  joinMethod?: CommunityJoinMethod;
  directJoinProvider?: CommunityDirectProvider;
  activeDelay?: number | null;
  nextMemberAt?: string | null;
  autoLeaveJob?: CommunityAutoLeaveJob | null;
  membersLeftAt?: string | null;
  isEldoradoSale?: boolean;
  liveBoostStock?: {
    oneMonth: number;
    threeMonth: number;
  };
  [key: string]: unknown;
}

export interface TrackedOrder {
  waitingCode?: string | null;
  queuedBehindOrderId?: string | null;
  automaticBot?: boolean;
  poolBotId?: string;
  customBot?: boolean;
  botName?: string;
  botApplicationId?: string;
  inviteRestriction?: CommunityInviteRestriction;
  autoReplace?: boolean;
  autoReplaceRounds?: number;
  autoReplaceStopped?: string;
  boostProvider?: BoostProvider;
  removeTwoFactor?: boolean;
  customerReactions?: OrderReactionOverview;
  boostStockPool?: BoostStockPool;
  rotatingDurationDays?: number;
  uniqid: string;
  provider?: OrderProvider;
  service?: ServiceType;
  serverId?: string;
  serverName?: string;
  serverInvite?: string;
  serverMemberCount?: number;
  amount?: number;
  added?: number;
  delay?: number;
  speedProfile?: "safe" | "balanced" | "balanced2" | "fast" | "custom";
  joinMethod?: CommunityJoinMethod;
  directJoinProvider?: CommunityDirectProvider;
  activeDelay?: number | null;
  nextMemberAt?: string | null;
  statusDelay?: number;
  duration?: BoostDuration;
  useProxy?: boolean;
  concurrency?: number;
  cost?: number;
  botInvite?: string;
  createdAt: string;
  status?: string;
  details?: string;
  categoryId?: string;
  categoryName?: string;
  categoryAllocations?: CommunityCategoryAllocation[];
  categoryIsPeriodic?: boolean;
  durationMonths?: number | null;
  expiredAt?: string | null;
  membersLeftAt?: string | null;
  autoLeaveJob?: CommunityAutoLeaveJob | null;
  autoLeaveCandidateCount?: number;
  isEldoradoSale?: boolean;
  reactionMessageLink?: string;
  reactionCapacity?: number;
  reactionRequests?: OrderStatusResponse["reactionRequests"];
  communityResults?: Array<Record<string, unknown>>;
}

export interface ExternalBoostOrder extends TrackedOrder {
  externalBoost: ExternalBoostDelivery & { externalId?: string };
}

export interface ReactionWorkspaceAssignment {
  discordUserId: string;
  reactionState?: string;
  reactionEmoji?: string;
  reactionDetails?: string;
  reactionCompletedAt?: string;
  reactionUpdatedAt?: string;
}

export interface ReactionWorkspaceRequest {
  id: string;
  orderId?: string;
  messageLink: string;
  requestedCount: number;
  assignedCount: number;
  emojiCount?: number;
  emojis?: string[];
  createdAt: string;
  autoStopReason?: string;
  autoStoppedAt?: string;
  assignments?: ReactionWorkspaceAssignment[];
}

export interface ReactionWorkspaceSummary {
  messageLink: string;
  guildId: string;
  channelId: string;
  messageId: string;
  serverName?: string | null;
  orderCount: number;
  totalOrdered: number;
  deliveredMembers: number;
  eligibleMembers: number;
  unavailableMembers: number;
  availableForMessage: number;
  reactionEmojiLimit: number;
  usedReactionCounts: Record<string, number>;
  membersCheckRequired: boolean;
  membersCheckedAt?: string | null;
  onlineDeliveredMembers: number;
  checkedMembers: number;
  remainingUncheckedMembers: number;
  lastBatchChecked: number;
  memberCheckComplete: boolean;
  requests: ReactionWorkspaceRequest[];
}

export interface ReactionMemberCheckProgress {
  active: boolean;
  total: number;
  checked: number;
  remaining: number;
  stage: string;
}

export interface BoostStock {
  oneMonth: number;
  threeMonth: number;
}

export interface BoostTokenCheck {
  status: "submitting" | "running" | "valid" | "locked" | "invalid" | "error" | "unknown";
  startedAt: string;
  checkedAt?: string;
  submittedTokenPreview?: string;
  message?: string | null;
  nitro?: boolean | null;
  premiumType?: number | null;
  nitroDays?: number | null;
  boostFree?: number | null;
  lockType?: string | null;
}

export interface RegularBoostTokenCheck {
  duration: 1 | 3;
  token: string;
  check: BoostTokenCheck;
}

export interface RotatingBoostAccount {
  subscriptionMonths?: 1 | 3;
  tokenCheck?: BoostTokenCheck;
  token?: string;
  id: string;
  redactedToken: string;
  subscriptionStartedAt?: string | null;
  expiresAt: string | null;
  status: "available" | "reserved" | "in_use" | "review" | "expired";
  orderId?: string | null;
  serverName?: string | null;
  serverId?: string | null;
  startedAt?: string | null;
  customerEndsAt?: string | null;
  rotatingDurationDays?: number | null;
  history: { orderId?: string; serverName?: string; startedAt?: string; customerEndsAt?: string; rotatingDurationDays?: number; releasedAt: string }[];
}

export interface BoostTokenStockInput {
  oneMonthTokens: string;
  threeMonthTokens: string;
  removeTwoFactor?: boolean;
}

export interface BoostTokenStockSnapshot {
  stock: BoostStock;
  oneMonthTokens: string[];
  threeMonthTokens: string[];
  usedTokens: BoostUsedToken[];
}

export interface BoostUsedToken {
  boostStockPool?: "regular" | "rotating";
  rotatingDurationDays?: number;
  id: string;
  token: string;
  redactedToken?: string;
  duration: BoostDuration;
  orderId?: string;
  serverId?: string;
  serverName?: string;
  usedAt: string;
  resultAt?: string;
  status?: string;
  success?: boolean;
  boosted?: boolean;
  boostCount?: number;
  boostMessage?: string;
  replacementFor?: string;
}
