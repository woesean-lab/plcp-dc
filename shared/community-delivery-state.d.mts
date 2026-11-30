export function isCommunityDeliverySettled(order: { status?: unknown; communityResults?: unknown } | null | undefined): boolean;
export function getCommunityRemainingAmount(order: { communityResults?: unknown; remainingTransfer?: unknown } | null | undefined, total: number | undefined, added: number | undefined): number | undefined;
