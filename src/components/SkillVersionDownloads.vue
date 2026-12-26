<script setup>
import { computed, nextTick, ref, watch } from "vue";
import { controlApi } from "../api/control";
import { checkedSkillPlan, matchesSkillVersion, skillPlanFiles, skillVersionKey, skillVersionLabel, releaseStatusLabel, formatSize } from "../utils/skillOps.js";
import { buildSkillPlanPrompt, skillHosts } from "../utils/skillInstallGuide.js";

const props = defineProps({ entry: { type: Object, required: true } });
const versions = ref(null);
const choice = ref("current");
const plan = ref(null);
const busy = ref(false);
const failure = ref("");
const hostId = ref(skillHosts[0].id);
const host = computed(() => skillHosts.find((item) => item.id === hostId.value));
const files = computed(() => skillPlanFiles(plan.value));
const packages = computed(() => files.value.filter((file) => file.kind === "package"));
const prompt = computed(() => !busy.value && !failure.value ? buildSkillPlanPrompt(host.value, plan.value) : "");
const copyStatus = ref("");
const showPrompt = ref(false);
const promptField = ref(null);
let generation = 0;
const errorLabel = (cause) => ({
  403: "没有下载此技能或其固定依赖的权限。",
  404: "未找到选定的固定版本；不会改用其他发行。",
  409: "固定依赖尚未发布或发生冲突，请重新回读。",
  410: "此版本或固定依赖已撤回，不能继续下载。",
})[cause?.status] || "技能版本服务暂时不可用，请重新回读。";

async function load() {
  const current = ++generation;
  const id = props.entry.entryId;
  const kind = props.entry.kind;
  plan.value = null; failure.value = ""; busy.value = true; copyStatus.value = ""; showPrompt.value = false;
  const ref = choice.value.startsWith("version:") ? { packageVersion: choice.value.slice(8) }
    : choice.value.startsWith("legacy:") ? { legacyReleaseId: choice.value.slice(7) } : {};
  try {
    const [listResult, planResult] = await Promise.allSettled([
      kind === "skill" ? controlApi.getSkillVersions(id) : Promise.resolve(null),
      controlApi.getSkillInstallPlan(id, ref).then((value) => checkedSkillPlan(value, id, kind, ref)),
    ]);
    if (current !== generation || id !== props.entry.entryId) return;
    if(listResult.status==="fulfilled") versions.value=listResult.value;
    else throw listResult.reason;
    if(planResult.status!=="fulfilled") throw planResult.reason;
    const result=planResult.value;
    if (result.available && kind === "skill" && !matchesSkillVersion(result, versions.value, ref)) {
      throw Object.assign(new Error("skill version changed"), { status: 409 });
    }
    plan.value = result;
    if (!result.available) failure.value = result.reason === "skill_bundle_baseline_missing" ? "这个能力组合尚无固定历史基线。" : "当前没有可下载的固定版本。";
  } catch (cause) {
    if (current !== generation) return;
    plan.value = null;
    failure.value = errorLabel(cause);
  } finally { if (current === generation) busy.value = false; }
}
watch(() => props.entry.entryId, () => { versions.value = null; choice.value = "current"; load(); }, { immediate: true });
watch(choice, load);
watch(hostId, () => { copyStatus.value = ""; showPrompt.value = false; });
async function copy() {
  const value = prompt.value;
  if (!value) return;
  try { await navigator.clipboard.writeText(value); if (value === prompt.value) copyStatus.value = "提示词已复制"; }
  catch {
    if (value !== prompt.value) return;
    showPrompt.value = true; await nextTick(); promptField.value?.focus(); promptField.value?.select(); copyStatus.value = "提示词已选中，请用系统复制";
  }
}
</script>

<template>
  <section class="skill-version-downloads" aria-label="固定版本下载">
    <div class="version-controls">
      <label v-if="entry.kind === 'skill'" class="form-field">选择版本<select v-model="choice" aria-label="选择技能版本"><option value="current">当前 · {{ skillVersionLabel(versions?.pointer?.current) }}</option><option v-for="item in versions?.items || []" :key="skillVersionKey(item.ref)" :value="skillVersionKey(item.ref)">{{ skillVersionLabel(item.ref) }} · {{ releaseStatusLabel(item.status) }}</option></select></label>
      <span v-if="versions">当前指针修订 {{ versions.pointer.revision }}</span>
      <span v-if="entry.kind === 'bundle'">固定历史组合，不随单技能当前版本变化。</span>
    </div>
    <p v-if="busy" role="status">正在核对固定版本及依赖…</p>
    <div v-else-if="failure" class="version-notice" role="alert"><p>{{ failure }}</p><button class="button secondary" type="button" @click="load">重新回读</button></div>
    <template v-if="!busy && !failure && packages.length">
      <p>安装计划：{{ plan.root ? skillVersionLabel(plan.root) : '固定组合基线' }} · 依赖先于使用者；SHA-256 <code>{{ plan.closureSha256 }}</code></p>
      <section class="fixed-packages" aria-label="固定包与同版指南">
        <article v-for="pkg in packages" :key="pkg.key">
          <strong>{{ pkg.ref.skillId }} · {{ skillVersionLabel(pkg.ref) }}</strong>
          <ul><li v-for="file in files.filter((item) => item.ref.skillId === pkg.ref.skillId)" :key="file.key"><a class="button secondary" :href="controlApi.skillPlanFileUrl(file.fixedUrl)" :download="file.name">{{ file.kind === 'package' ? '下载技能包' : file.name }}</a><small>{{ formatSize(file.size) }} · SHA-256 <code>{{ file.sha256 }}</code></small></li></ul>
        </article>
      </section>
      <h3>安装或更新到本地</h3>
      <div class="host-tabs" role="group" aria-label="选择智能体"><button v-for="item in skillHosts" :key="item.id" type="button" :aria-pressed="hostId === item.id" @click="hostId = item.id">{{ item.label }}</button></div>
      <p>默认目录 <code>{{ host.root }}</code>，以客户端实际配置为准。每包文件夹内直接包含 <code>SKILL.md</code>，在新对话中核验加载；网页不读取本机状态。</p>
      <button class="button primary" type="button" :disabled="!prompt" @click="copy">复制安装／更新提示词</button>
      <p v-if="copyStatus" role="status">{{ copyStatus }}</p>
      <textarea v-if="showPrompt && prompt" ref="promptField" :value="prompt" rows="9" aria-label="安装更新提示词" readonly />
    </template>
  </section>
</template>

<style scoped>
.skill-version-downloads { min-width: 0; margin-top: 22px; overflow-wrap: anywhere; }
.version-controls { display: flex; gap: 14px; flex-wrap: wrap; align-items: end; margin: 16px 0; }
.version-controls label { display: grid; gap: 6px; min-width: 0; max-width: 100%; color: var(--muted); font-size: 12px; }
.version-controls select { max-width: 100%; min-height: 42px; }
.version-controls span, small { color: var(--muted); font-size: 12px; }
.version-notice, .fixed-packages article { border: 1px solid var(--line); border-radius: 10px; padding: 16px; margin: 12px 0; }
.fixed-packages ul { display: grid; gap: 10px; margin: 14px 0 0; padding: 0; list-style: none; }
.fixed-packages li { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; min-width: 0; }
.fixed-packages small { min-width: 0; max-width: 100%; }
code { font-size: 11px; overflow-wrap: anywhere; }
.host-tabs { display: flex; gap: 6px; flex-wrap: wrap; }
.host-tabs button { padding: 8px 12px; border: 1px solid var(--line); border-radius: 8px; background: transparent; color: var(--muted); cursor: pointer; }
.host-tabs button[aria-pressed=true] { border-color: var(--green); color: var(--green); }
textarea { width: 100%; margin-top: 12px; padding: 12px; background: var(--panel); color: var(--paper); border: 1px solid var(--line); border-radius: 8px; }
</style>
