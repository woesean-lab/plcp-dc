export const COMMUNITY_DIRECT_PROVIDERS = Object.freeze([
  Object.freeze({ id: "pulcip", name: "Pulcip" }),
  Object.freeze({ id: "salta7", name: "Salta7" })
]);

// New orders use our transport; older saved orders retain their Salta route.
export function parseCommunityDirectProvider(value) {
  return value === undefined ? "pulcip" : ["pulcip", "salta7"].includes(value) ? value : null;
}

export function communityDirectProvider(order) {
  return order?.directJoinProvider === "pulcip" ? "pulcip" : "salta7";
}

export function communityDirectProviderName(order) {
  return communityDirectProvider(order) === "pulcip" ? "Pulcip" : "Salta7";
}
