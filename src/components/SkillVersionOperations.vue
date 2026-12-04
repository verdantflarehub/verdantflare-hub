<script setup>
import { computed, ref, watch } from "vue";
import { controlApi } from "../api/control";
import { skillVersionKey, skillVersionLabel, releaseStatusLabel } from "../utils/skillOps.js";

const props = defineProps({ entryId: { type: String, required: true } });
const emit = defineEmits(["loaded"]);
const data = ref(null);
const failure = ref("");
const busy = ref(false);
const action = ref("publish");
const targetKey = ref("");
const fallbackKey = ref("");
const reason = ref("");
const copyStatus = ref("");
let generation = 0;
const target = computed(() => data.value?.items?.find((item) => skillVersionKey(item.ref) === targetKey.value));
const isCurrent = computed(() => target.value && skillVersionKey(data.value?.pointer?.current) === skillVersionKey(target.value.ref));
const fallbacks = computed(() => (data.value?.items || []).filter((item) => item.status === "published" && item.publishedAt && skillVersionKey(item.ref) !== targetKey.value));
const choices = computed(() => (data.value?.items || []).filter((item) => action.value === "publish" ? item.ref.packageVersion && item.status === "candidate"
  : action.value === "rollback" ? item.status === "published" && item.publishedAt : item.ref.packageVersion && item.status !== "withdrawn"));
const preview = computed(() => {
  if (!target.value || !data.value || busy.value || failure.value || !choices.value.includes(target.value)) return "";
  const version = target.value;
  const candidate = { expectedRevision: data.value.pointer.revision, contentSha256: version.contentSha256,
    ...(version.ref.packageVersion ? { packageVersion: version.ref.packageVersion } : { legacyReleaseId: version.ref.legacyReleaseId }) };
  if (action.value === "publish") Object.assign(candidate, { releaseId: version.releaseId, archiveSha256: version.archiveSha256 });
  if (action.value === "withdraw") {
    if (!reason.value.trim()) return "";
    candidate.reason = reason.value.trim();
    if (isCurrent.value) {
      if (fallbackKey.value === "stop") candidate.stopPublishing = true;
      else {
        const fallback = fallbacks.value.find((item) => skillVersionKey(item.ref) === fallbackKey.value);
        if (!fallback) return "";
        if (fallback.ref.packageVersion) candidate.fallbackVersion = fallback.ref.packageVersion;
        else candidate.fallbackLegacyReleaseId = fallback.ref.legacyReleaseId;
      }
    }
  }
  return JSON.stringify({ tool: "update_specialist.run", arguments: { requestId: "<首次执行生成唯一请求ID，恢复沿用原值>", objectId: props.entryId,
    operation: `skill.version.${action.value}`, candidate } }, null, 2);
});
async function load() {
  const current = ++generation;
  busy.value = true; failure.value = ""; data.value = null; targetKey.value = ""; fallbackKey.value = ""; copyStatus.value = "";
  try {
    const result = await controlApi.getSkillVersions(props.entryId, true);
    if (current !== generation) return;
    if (result?.versioningState !== "active" || !Array.isArray(result.items) || !result.pointer) throw new Error("独立版本契约尚未就绪");
    data.value = result; emit("loaded", result);
    targetKey.value = skillVersionKey(choices.value[0]?.ref);
  } catch (cause) { if (current === generation) failure.value = cause.message || "版本资料暂时无法加载"; }
  finally { if (current === generation) busy.value = false; }
}
watch(() => props.entryId, load, { immediate: true });
watch(action, () => { targetKey.value = skillVersionKey(choices.value[0]?.ref); fallbackKey.value = ""; copyStatus.value = ""; });
watch(targetKey, () => { fallbackKey.value = ""; copyStatus.value = ""; });
watch([reason, fallbackKey], () => { copyStatus.value = ""; });
async function copy() {
  if (!preview.value) return;
  try { await navigator.clipboard.writeText(preview.value); copyStatus.value = "更新单已复制，请交给统一更新专员核对并执行"; }
  catch { copyStatus.value = "请从下方文本框手动复制更新单"; }
}
</script>

<template>
  <section class="content-panel version-operations" aria-label="技能版本与专员操作">
    <div class="section-heading"><div><h2>技能版本与专员操作</h2><p>单技能独立发行；资料修订与当前版本指针修订分开。这里只准备更新单，实际写入由统一更新专员调用 MCP。</p></div><button class="button secondary" :disabled="busy" @click="load">重新回读</button></div>
    <p v-if="busy" role="status">正在回读固定版本…</p>
    <p v-if="failure" role="alert">{{ failure }}</p>
    <template v-if="data && !failure">
      <p>当前：{{ skillVersionLabel(data.pointer.current) }} · 指针修订 {{ data.pointer.revision }}</p>
      <ul class="version-list"><li v-for="item in data.items" :key="skillVersionKey(item.ref)"><strong>{{ skillVersionLabel(item.ref) }}</strong><span>{{ releaseStatusLabel(item.status) }}</span><code>内容 SHA-256 {{ item.contentSha256 }}</code><small>来源 {{ item.releaseId }} · 闭包 {{ item.closureSha256 }}</small></li></ul>
      <div class="version-form">
        <label class="form-field">操作<select v-model="action" aria-label="技能版本操作"><option value="publish">发布候选</option><option value="rollback">回退</option><option value="withdraw">撤回</option></select></label>
        <label class="form-field">固定目标<select v-model="targetKey" aria-label="技能版本目标"><option value="">请选择固定版本</option><option v-for="item in choices" :key="skillVersionKey(item.ref)" :value="skillVersionKey(item.ref)">{{ skillVersionLabel(item.ref) }} · {{ releaseStatusLabel(item.status) }}</option></select></label>
        <label v-if="action === 'withdraw' && isCurrent" class="form-field">撤回当前的处置<select v-model="fallbackKey" aria-label="撤回当前的处置"><option value="">请选择明确处置</option><option v-for="item in fallbacks" :key="skillVersionKey(item.ref)" :value="skillVersionKey(item.ref)">回退至 {{ skillVersionLabel(item.ref) }}</option><option value="stop">明确停发</option></select></label>
        <label v-if="action === 'withdraw'" class="form-field">撤回原因<input v-model="reason" maxlength="200" aria-label="技能版本撤回原因" /></label>
      </div>
      <p v-if="action === 'withdraw' && target && !isCurrent">非当前版本撤回不修改当前指针，不携带回退或停发字段。</p>
      <p v-if="!data.items.length">还没有登记固定版本。通过 <code>skill_publish.register</code> 登记可信的 v4 单目标发行。</p>
      <textarea v-if="preview" :value="preview" aria-label="候选更新单 JSON" rows="12" readonly />
      <button class="button secondary" type="button" :disabled="!preview" @click="copy">复制更新单给专员</button>
      <p v-if="copyStatus" role="status">{{ copyStatus }}</p>
    </template>
  </section>
</template>

<style scoped>
.version-operations { margin-top: 20px; min-width: 0; overflow-wrap: anywhere; }
.version-list { list-style: none; margin: 16px 0; padding: 0; display: grid; gap: 10px; }
.version-list li { padding: 14px; border: 1px solid var(--line); border-radius: 8px; display: flex; gap: 8px 14px; flex-wrap: wrap; }
.version-list span { color: var(--green); }
.version-list code, .version-list small { width: 100%; min-width: 0; color: var(--muted); font-size: 11px; }
.version-form { display: flex; gap: 14px; flex-wrap: wrap; margin: 18px 0; }
.version-form label { display: grid; gap: 6px; min-width: 0; max-width: 100%; color: var(--muted); font-size: 12px; }
.version-form select, .version-form input { max-width: 100%; min-height: 42px; }
textarea { display: block; width: 100%; margin-bottom: 12px; padding: 12px; border: 1px solid var(--line); border-radius: 8px; background: var(--panel); color: var(--paper); font-size: 12px; }
</style>
