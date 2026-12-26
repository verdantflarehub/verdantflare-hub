import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { checkedSkillPlan, matchesSkillVersion, skillPlanFiles, skillVersionLabel } from "../src/utils/skillOps.js";
import { buildSkillPlanPrompt, skillHosts } from "../src/utils/skillInstallGuide.js";

const digest = "a".repeat(64);
function pkg(id, version = "1.0.0+Build", legacy = "") {
  const ref = { skillId: id, sha256: digest, ...(legacy ? { legacyReleaseId: legacy } : { packageVersion: version }) };
  const files = [{ name: `${id}.zip`, kind: "package", skillId: id, sha256: digest, size: 100 },
    { name: "Install.md", kind: "guide", sha256: digest, size: 100 }, { name: "USER-SKILLS.md", kind: "guide", sha256: digest, size: 100 }];
  const base = legacy ? `/api/control/market/skill-releases/${legacy}/files/` : `/api/control/market/skills/${id}/versions/${encodeURIComponent(version)}/files/`;
  return { ref, files, fileUrls: Object.fromEntries(files.map((file) => [file.name, base + file.name])) };
}
const plan = () => { const dep = pkg("vf-child", "", "legacy-batch"); const root = pkg("vf-root"); return { available: true, versioningState: "active", closureSha256: digest, root: root.ref, packages: [dep, root] }; };

test("Control reference order and selected version are verified before accepting an install plan", async () => {
  const value = plan();
  value.packages[1].files[0].requires = ["vf-child"];
  const refs = [
    { skillId: "vf-child", legacyReleaseId: "legacy-batch", sha256: digest },
    { skillId: "vf-root", packageVersion: "1.0.0+Build", sha256: digest },
  ];
  value.closureSha256 = createHash("sha256").update(JSON.stringify(refs)).digest("hex");
  const verify = (p, ref) => checkedSkillPlan(p, "vf-root", "skill", ref);
  assert.equal(await verify(value, { packageVersion: "1.0.0+Build" }), value);
  await assert.rejects(verify(value, { packageVersion: "1.0.1" }));
  await assert.rejects(checkedSkillPlan(value, "vf-other", "skill"));
  for (const alter of [
    (p) => p.packages.shift(),
    (p) => p.packages.reverse(),
    (p) => p.packages[1].files[0].requires.push("vf-child"),
    (p) => p.packages[0].files[0].requires = ["vf-child"],
    (p) => p.closureSha256 = digest,
    (p) => p.packages[0].ref.sha256 = p.packages[0].files[0].sha256 = "b".repeat(64),
  ]) {
    const invalid = structuredClone(value);
    alter(invalid);
    await assert.rejects(verify(invalid));
  }
  delete value.root;
  await assert.rejects(verify(value));
  assert.equal(await checkedSkillPlan(value, "vf-bundle", "bundle"), value);
  value.packages.reverse();
  await assert.rejects(checkedSkillPlan(value, "vf-bundle", "bundle"));
});

test("a current pointer cannot drift, while an explicit published version stays selectable", () => {
  const value = { ...plan(), revision: 3 };
  const ref = value.root;
  const list = { versioningState: "active", pointer: { skillId: ref.skillId, revision: 3, current: ref },
    items: [{ ref, status: "published", closureSha256: value.closureSha256 }] };
  assert.equal(matchesSkillVersion(value, list, {}), true);
  list.pointer.revision++;
  assert.equal(matchesSkillVersion(value, list, {}), false);
  list.pointer.current = null;
  assert.equal(matchesSkillVersion(value, list, ref), true);
  list.items[0].closureSha256 = "b".repeat(64);
  assert.equal(matchesSkillVersion(value, list, ref), false);
  list.items[0].closureSha256 = value.closureSha256;
  list.items[0].status = "withdrawn";
  assert.equal(matchesSkillVersion(value, list, ref), false);
});

test("fixed plans retain exact independent and legacy identities and all same-package guides", () => {
  const value = plan();
  assert.equal(skillPlanFiles(value).length, 6);
  assert.equal(skillVersionLabel(value.packages[0].ref), "发行批次 legacy-batch");
  assert.equal(skillVersionLabel(value.root), "1.0.0+Build");
  // Go's PathEscape leaves plus signs literal in path segments.
  value.packages[1].fileUrls["vf-root.zip"] = value.packages[1].fileUrls["vf-root.zip"].replace("%2B", "+");
  assert.equal(skillPlanFiles(value).length, 6);
});

test("unavailable, incomplete, conflicting or forged fixed plans fail closed", () => {
  for (const alter of [
    (value) => value.available = false,
    (value) => value.closureSha256 = "",
    (value) => value.packages[0].files.pop(),
    (value) => value.packages[0].ref.packageVersion = "1.0.0",
    (value) => value.packages[0].files[0].sha256 = "b".repeat(64),
    (value) => value.packages.push(value.packages[0]),
    (value) => value.packages[1].fileUrls["vf-root.zip"] = "/api/control/market/skills/vf-root/versions/2.0.0/files/vf-root.zip",
    (value) => value.packages[1].fileUrls["vf-root.zip"] = "https://untrusted.example/file.zip",
    (value) => value.packages[1].fileUrls["vf-root.zip"] += "?latest=true",
    (value) => value.root = { ...value.root, packageVersion: "2.0.0" },
  ]) {
    const value = plan(); alter(value);
    assert.deepEqual(skillPlanFiles(value), []);
    assert.equal(buildSkillPlanPrompt(skillHosts[0], value), "");
  }
});

test("every host's prompt pins topological packages, distinct guides, safe backups and recovery", () => {
  for (const host of skillHosts) {
    const prompt = buildSkillPlanPrompt(host, plan());
    assert.ok(prompt.includes("本机将保留的技能") && prompt.includes("冲突或无法核实时停止"));
    assert.ok(prompt.indexOf("替换任何目录前") < prompt.indexOf("只替换计划中的精确技能 ID"));
    assert.ok(prompt.indexOf("vf-child ·") < prompt.indexOf("vf-root ·"));
    assert.ok(prompt.includes(host.root) && prompt.includes(`~/.vf-skill-backups/${host.id}/`));
    assert.ok(prompt.includes("legacy-batch") && prompt.includes("1.0.0+Build"));
    assert.ok(prompt.includes("/api/control/market/skill-releases/legacy-batch/files/Install.md"));
    assert.ok(prompt.includes("/api/control/market/skills/vf-root/versions/1.0.0%2BBuild/files/Install.md"));
    assert.match(prompt, /恢复本次备份/);
    assert.match(prompt, /不要执行包内脚本/);
    assert.match(prompt, /未实测加载时不报告已加载/);
  }
});
