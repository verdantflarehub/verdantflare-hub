import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { permissions } from "../src/utils/publishingPermissions.js";
import { listMcpToolNames } from "../src/api/mcpTools.js";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("publishing tokens share the Hub MCP address and scope selector", () => {
  const page = read("../src/views/McpManagementView.vue");
  assert.match(page, /window.location.origin \+ "\/mcp"/);
  assert.deepEqual(permissions.map(([scope]) => scope), ["app_publish", "model_publish", "skill_publish", "asset_publish"]);
});

test("the skill release page opens unified token management", () => {
  const view = read("../src/views/SkillCatalogAdminView.vue");
  const api = read("../src/api/control.js");
  assert.doesNotMatch(view, /type="file"|uploadSkillRelease|上传发行包/);
  assert.doesNotMatch(api, /uploadSkillRelease/);
  assert.ok(view.includes("navigate('/ops/mcp')"));
  assert.match(view, /specialist\.run\("skill\.publish", release\.releaseId, \{\s*archiveSha256: release\.archiveSha256,\s*currentReleaseId: currentReleaseId\.value/);
});

test("skill tool check keeps only skill publishing tools", async () => {
  const names = await listMcpToolNames("https://hub.example.test/mcp", "secret-test", async () => ({
    ok: true,
    json: async () => ({ result: { tools: [{ name: "skill_publish.register" }, { name: "model_publish.get" }, { name: "skill_publish.publish" }] } }),
  }), "skill_publish.");
  assert.deepEqual(names, ["skill_publish.register", "skill_publish.publish"]);
});

test("skill publishing pages follow the app publishing layout", () => {
  const list = read("../src/views/SkillCatalogAdminView.vue");
  const detail = read("../src/views/SkillDetailView.vue");
  const app = read("../src/App.vue");
  const api = read("../src/api/control.js");
  assert.match(list, /新建技能资料/);
  assert.match(list, /NEW SKILL RECORD/);
  assert.match(list, /controlApi\.createManagedSkill\(/);
  assert.match(list, /navigate\(`\/ops\/skills\/\$\{encodeURIComponent\(entry\.entryId\)\}`\)/);
  assert.match(api, /createManagedSkill: \(payload\) => request\("\/ops\/v2\/skills", \{ method: "POST"/);
  assert.match(app, /path\.startsWith\("\/ops\/skills\/"\) && canManageSkills\.value\) return \{ component: SkillDetailView/);
  assert.match(detail, /第一步 · 技能目录资料/);
  assert.match(detail, /第二步 · 技能发行/);
  assert.match(detail, /specialist\.run\("skill\.editorial", id, \{ expectedRevision: revision,/);
  assert.doesNotMatch(detail, /type="file"|publishSkillRelease/);
});
