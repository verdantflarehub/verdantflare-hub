import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { canPublish, permissions } from "../src/utils/publishingPermissions.js";

test("MCP management offers model publishing at the common endpoint", () => {
  const page = readFileSync(new URL("../src/views/McpManagementView.vue", import.meta.url), "utf8");
  assert.match(page, /window\.location\.origin \+ "\/mcp"/);
  assert.ok(permissions.some(([id, label]) => id === "model_publish" && label === "模型发布"));
});

test("publishing grants reflect current membership, freeze and official organization", () => {
  const org = { organizationId: "org_verdantflare", roles: ["skill_ops_admin", "asset_publish", "model_publish"] };
  assert.equal(canPublish(org, "skill_publish"), true);
  assert.equal(canPublish(org, "app_publish"), false);
  assert.equal(canPublish(org, "asset_publish"), true);
  assert.equal(canPublish({ ...org, organizationId: "customer" }, "asset_publish"), false);
  assert.equal(canPublish({ ...org, status: "冻结" }, "skill_publish"), false);
  assert.equal(canPublish({ ...org, status: "冻结" }, "asset_publish"), false);
  assert.equal(canPublish({ ...org, status: "冻结" }, "model_publish"), true);
  assert.equal(canPublish({ ...org, roles: [] }, "model_publish"), false);
});
