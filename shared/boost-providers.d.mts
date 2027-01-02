export type BoostServiceId = "dcord" | "salta7";
export const BOOST_SERVICES: readonly Readonly<{ id: BoostServiceId; name: string }>[];
export const BOOSTS_PANEL_SERVICE: Readonly<{ id: "boostspanel"; name: "BoostsPanel" }>;
type BoostOrderProviderId = BoostServiceId | typeof BOOSTS_PANEL_SERVICE.id;
export const BOOST_ORDER_SERVICES: readonly Readonly<{ id: BoostOrderProviderId; name: string }>[];
export const SOLARIX_SERVICE: Readonly<{ id: "solarix"; name: "SolarixAIO" }>;
export const MACBOOSTS_SERVICE: Readonly<{ id: "macboosts"; name: "mBoosts" }>;
export function usesSalta7BoostHumanizer(provider?: BoostOrderProviderId | typeof SOLARIX_SERVICE.id | typeof MACBOOSTS_SERVICE.id): boolean;
export function getBoostProviderName(provider?: BoostOrderProviderId | typeof SOLARIX_SERVICE.id | typeof MACBOOSTS_SERVICE.id): string;
