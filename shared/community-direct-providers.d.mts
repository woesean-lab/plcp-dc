export type CommunityDirectProvider = "pulcip" | "salta7";
export const COMMUNITY_DIRECT_PROVIDERS: readonly { readonly id: CommunityDirectProvider; readonly name: string }[];
export function parseCommunityDirectProvider(value: unknown): CommunityDirectProvider | null;
export function communityDirectProvider(order?: { directJoinProvider?: unknown }): CommunityDirectProvider;
export function communityDirectProviderName(order?: { directJoinProvider?: unknown }): string;
