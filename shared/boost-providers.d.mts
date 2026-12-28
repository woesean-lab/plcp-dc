export type BoostServiceId = "dcord" | "salta7";
export const BOOST_SERVICES: readonly Readonly<{ id: BoostServiceId; name: string }>[];
export const BOOSTS_PANEL_SERVICE: Readonly<{ id: "boostspanel"; name: "BoostsPanel" }>;
type BoostOrderProviderId = BoostServiceId | typeof BOOSTS_PANEL_SERVICE.id;
export const BOOST_ORDER_SERVICES: readonly Readonly<{ id: BoostOrderProviderId; name: string }>[];
export function getBoostProviderName(provider?: BoostOrderProviderId): string;
