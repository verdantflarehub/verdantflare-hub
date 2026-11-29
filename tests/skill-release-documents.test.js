import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { releaseDocuments } from "../src/utils/skillOps.js";

test("same-release guides and manifest have fixed labels and deterministic order", () => {
  const files = Object.freeze([
    Object.freeze({ name: "release-manifest.json", kind: "manifest", sha256: "a".repeat(64) }),
    Object.freeze({ name: "USER-SKILLS.md", kind: "guide" }),
    Object.freeze({ name: "Install.md", kind: "guide" }),
  ]);
  assert.deepEqual(releaseDocuments({ files }).map(({ name, label }) => [name, label]), [
    ["Install.md", "安装指南"], ["USER-SKILLS.md", "技能清单"], ["release-manifest.json", "发行清单"],
  ]);
  assert.equal(releaseDocuments({ files })[2].sha256, "a".repeat(64));
  assert.equal(files[0].label, undefined);
});

test("missing files and wrong kinds cannot produce invented document links", () => {
  assert.deepEqual(releaseDocuments(null), []);
  assert.deepEqual(releaseDocuments({ files: [] }), []);
  assert.deepEqual(releaseDocuments({ files: [
    { name: "release-manifest.json", kind: "guide" },
    { name: "https://outside.invalid/manifest.json", kind: "manifest" },
    { name: "unknown.md", kind: "guide" },
  ] }), []);
  assert.deepEqual(releaseDocuments({ files: [{ name: "Install.md", kind: "guide" }] }).map(({ name }) => name), ["Install.md"]);
});

test("market uses full digest text and fixed same-origin document downloads", () => {
  const view = readFileSync(new URL("../src/views/SkillMarketView.vue", import.meta.url), "utf8");
  assert.match(view, /releaseDocuments\(release\.value\)/);
  assert.match(view, /SHA-256 \{\{ file\.sha256 \}\}/);
  assert.doesNotMatch(view, /file\.sha256\.slice/);
  assert.match(view, /overflow-wrap: anywhere; user-select: text/);
  assert.match(view, /:href="fileUrl\(file\.name\)"/);
});
