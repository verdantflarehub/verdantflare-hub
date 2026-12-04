import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Execute the actual composable with deterministic Vue lifecycle/API adapters;
// this tests recovery state, not a live Control or browser login.
const source = readFileSync(new URL("../src/composables/useUpdateSpecialist.js", import.meta.url), "utf8")
  .replace(/^import .*;\n/gm, "").replace(/^export /gm, "");
const taskId = "cupt_" + "a".repeat(32);
const error = (fields) => Object.assign(new Error("fixture failure"), fields);
function harness(api) {
  const mounted = [], storage = new Map();
  let request = 0;
  const factory = new Function("inject", "onMounted", "ref", "controlApi", "controlBase", "sessionStorage", "crypto", source + "\nreturn useUpdateSpecialist;");
  const use = factory(() => ({ value: ["subject", "org"] }), callback => mounted.push(callback), value => ({ value }), api, "/api/control", {
    setItem: (key, value) => storage.set(key, value),
    removeItem: key => storage.delete(key),
    getItem: key => storage.get(key) || null,
  }, { randomUUID: () => `00000000-0000-4000-8000-${String(++request).padStart(12, "0")}` });
  return { use, storage, mounted };
}

for (const failure of [
  { status: 409, code: "update_task_aborted" },
  { status: 409, code: "fixture", taskId, stage: "aborted" },
]) {
  test(`aborted resume clears in-page and stored request (${failure.code})`, async () => {
    let calls = 0, resumed = 0;
    const h = harness({
      updateSpecialistStatus: async () => ({ enforced: true }),
      runUpdateSpecialist: async () => {
        if (++calls === 1) throw error({ status: 503, taskId, stage: "baseline" });
        return { taskId, stage: "verified", result: { ok: true } };
      },
      resumeUpdateSpecialist: async () => { resumed++; throw error(failure); },
    });
    const state = h.use("skill", async () => {});
    await assert.rejects(state.run("skill.editorial", "first", {}));
    assert.equal(state.retryable.value, true);
    assert.equal(h.storage.size, 1);
    await state.resume();
    assert.equal(state.retryable.value, false);
    assert.equal(state.task.value.stage, "aborted");
    assert.equal(h.storage.size, 0);
    assert.deepEqual(await state.run("skill.editorial", "second", {}), { ok: true });
    assert.equal(calls, 2);
    assert.equal(resumed, 1);
  });
}

test("lookup of an aborted task never sends a resume write", async () => {
  let resumed = 0, lookups = 0;
  const h = harness({
    updateSpecialistStatus: async () => ({ enforced: true }),
    runUpdateSpecialist: async () => { throw error({ status: 503 }); },
    findUpdateSpecialist: async () => { lookups++; return { taskId, stage: "aborted" }; },
    resumeUpdateSpecialist: async () => { resumed++; },
  });
  const state = h.use("skill", async () => {});
  await assert.rejects(state.run("skill.editorial", "first", {}));
  await state.resume();
  assert.equal(lookups, 1);
  assert.equal(resumed, 0);
  assert.equal(state.retryable.value, false);
  assert.equal(h.storage.size, 0);
});
