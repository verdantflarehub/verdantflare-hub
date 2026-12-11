export const permissions = [
  ["app_publish", "应用发布"],
  ["model_publish", "模型发布"],
  ["skill_publish", "技能发布"],
  ["asset_publish", "资产发布"],
];

// Member records from before migration 024 use these names.
const previousRole = {
  app_publish: "app_ops_admin",
  model_publish: "api_ops_admin",
  skill_publish: "skill_ops_admin",
  asset_publish: "asset_ops_admin",
};

export function canPublish(org, scope) {
  if (!org || !Object.hasOwn(previousRole, scope)) return false;
  if (scope === "asset_publish" && org.organizationId !== "org_verdantflare") return false;
  if ((scope === "skill_publish" || scope === "asset_publish") && org.status === "冻结") return false;
  return org.roles?.some(role => role === scope || role === previousRole[scope]) ?? false;
}
