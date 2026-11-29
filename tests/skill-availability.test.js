import test from "node:test";
import assert from "node:assert/strict";
import { packagesFor } from "../src/utils/skillOps.js";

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
