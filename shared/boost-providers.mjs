// Shared by the console selector and integration catalog. The panel displays
// these names directly instead of maintaining its own provider-name aliases.
export const BOOST_SERVICES = Object.freeze([
  Object.freeze({ id: "dcord", name: "Dcord" }),
  Object.freeze({ id: "salta7", name: "Salta7" }),
]);

export const BOOSTS_PANEL_SERVICE = Object.freeze({ id: "boostspanel", name: "BoostsPanel" });

export function getBoostProviderName(provider) {
  if (provider === BOOSTS_PANEL_SERVICE.id) return BOOSTS_PANEL_SERVICE.name;
  return BOOST_SERVICES.find(service => service.id === provider)?.name ?? "Dcord";
}
