export type BoostServiceId = "dcord" | "salta7";
export const BOOST_SERVICES: readonly Readonly<{ id: BoostServiceId; name: string }>[];
export const BOOSTS_PANEL_SERVICE: Readonly<{ id: "boostspanel"; name: "BoostsPanel" }>;
export function getBoostProviderName(provider?: BoostServiceId | typeof BOOSTS_PANEL_SERVICE.id): string;
