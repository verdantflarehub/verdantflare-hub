import test from "node:test";
import assert from "node:assert/strict";
import { packagesFor } from "../src/utils/skillOps.js";
import { buildSkillInstallPrompt, skillHosts } from "../src/utils/skillInstallGuide.js";

const pkg = (id, requires = []) => ({ kind: "package", skillId: id, name: `${id}.zip`, requires });
const bundle = (...ids) => ({ kind: "bundle", previewSkillIds: ids });
const names = (files) => files.map((file) => file.skillId);

test("partial bundles cannot advertise downloads", () => {
  assert.deepEqual(packagesFor({ files: [pkg("artifact")] }, bundle("image", "project", "artifact")), []);
  assert.deepEqual(packagesFor({ files: [pkg("image", ["artifact"])] }, bundle("image")), []);
  assert.deepEqual(packagesFor({ files: [pkg("artifact")] }, bundle()), []);
  assert.deepEqual(packagesFor(null, bundle("artifact")), []);
});

test("a complete closure is dependency-first and deduplicated", () => {
  const release = { files: [pkg("image", ["artifact"]), pkg("project", ["artifact"]), pkg("artifact")] };
  assert.deepEqual(names(packagesFor(release, bundle("image", "project", "image"))), ["artifact", "image", "project"]);
  assert.deepEqual(names(packagesFor(release, { kind: "skill", entryId: "image" })), ["artifact", "image"]);
});

test("duplicate identities and dependency cycles fail closed", () => {
  for (const files of [
    [pkg("image"), pkg("image")],
    [pkg("image", ["image"])],
    [pkg("image", ["project"]), pkg("project", ["image"])],
  ]) assert.deepEqual(packagesFor({ files }, bundle("image")), []);
});

test("install prompt pins downloaded files, the selected host, and any real package version", () => {
  const release = "0.1.1-public.20261203.1";
  const artifact = { ...pkg("artifact"), sha256: "a".repeat(64), version: release };
  const image = { ...pkg("image", ["artifact"]), sha256: "b".repeat(64), version: "1.2.0" };
  const claude = skillHosts.find((host) => host.id === "claude");
  const guide = buildSkillInstallPrompt(claude, release, [artifact, image]);
  assert.match(guide, /Claude Code/);
  assert.match(guide, /~\/\.claude\/skills\//);
  assert.match(guide, /image @ 1\.2\.0/);
  assert.match(guide, /artifact：artifact\.zip/);
  assert.doesNotMatch(guide, /artifact @/);
  assert.ok(guide.includes(artifact.sha256) && guide.includes(image.sha256));
  assert.equal(buildSkillInstallPrompt(claude, release, [pkg("image")]), "");
  assert.equal(buildSkillInstallPrompt(claude, release, []), "");
});
