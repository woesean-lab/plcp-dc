// Dcord and Salta7 are available for both Boost orders and Directly joins.
export const BOOST_SERVICES = Object.freeze([
  Object.freeze({ id: "dcord", name: "Dcord" }),
  Object.freeze({ id: "salta7", name: "Salta7" }),
]);

export const BOOSTS_PANEL_SERVICE = Object.freeze({ id: "boostspanel", name: "BoostsPanel" });
export const BOOST_ORDER_SERVICES = Object.freeze([...BOOST_SERVICES, BOOSTS_PANEL_SERVICE]);

export function getBoostProviderName(provider) {
  return BOOST_ORDER_SERVICES.find(service => service.id === provider)?.name ?? "Dcord";
}
