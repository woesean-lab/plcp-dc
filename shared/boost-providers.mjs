// Dcord and Salta7 are available for both Boost orders and Directly joins.
export const BOOST_SERVICES = Object.freeze([
  Object.freeze({ id: "dcord", name: "Dcord" }),
  Object.freeze({ id: "salta7", name: "Salta7" }),
]);

export const BOOSTS_PANEL_SERVICE = Object.freeze({ id: "boostspanel", name: "BoostsPanel" });
export const BOOST_ORDER_SERVICES = Object.freeze([...BOOST_SERVICES, BOOSTS_PANEL_SERVICE]);
export const SOLARIX_SERVICE = Object.freeze({ id: "solarix", name: "SolarixAIO" });
export const MACBOOSTS_SERVICE = Object.freeze({ id: "macboosts", name: "mBoosts" });

export function usesSalta7BoostHumanizer(provider) {
  return provider === "salta7" || provider === BOOSTS_PANEL_SERVICE.id;
}

export function getBoostProviderName(provider) {
  if (provider === SOLARIX_SERVICE.id) return SOLARIX_SERVICE.name;
  if (provider === MACBOOSTS_SERVICE.id) return MACBOOSTS_SERVICE.name;
  return BOOST_ORDER_SERVICES.find(service => service.id === provider)?.name ?? "Dcord";
}
