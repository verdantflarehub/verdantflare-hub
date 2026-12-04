<script setup>
import { computed, nextTick, onMounted, ref, watch } from "vue";
import { controlApi } from "../api/control";
import CatalogCard from "../components/CatalogCard.vue";
import SkillVersionDownloads from "../components/SkillVersionDownloads.vue";
import { navigate } from "../router";
import { packagesFor, releaseDocuments, skillVersionLabel } from "../utils/skillOps";
import { buildSkillInstallPrompt, skillHosts } from "../utils/skillInstallGuide";

const props = defineProps({ path: { type: String, required: true } });
const items = ref([]);
const loading = ref(true);
const error = ref("");
const search = ref("");
const kind = ref("all");
const selectedId = computed(() => {
  if (!props.path.startsWith("/skills/")) return "";
  try { return decodeURIComponent(props.path.slice(8)); }
  catch { return ""; }
});
const selected = computed(() => items.value.find((item) => item.entryId === selectedId.value));
const filtered = computed(() => {
  const query = search.value.trim().toLowerCase();
  return items.value.filter((item) => (kind.value === "all" || item.kind === kind.value)
    && (!query || [item.name, item.summary, item.category, item.entryId].some((value) => String(value || "").toLowerCase().includes(query))));
});
const release = ref(null);
const releaseNote = ref("");
const versioningState = ref("loading");
const versionPointers = ref([]);
let distributionGeneration = 0;
let versionContractSeen = false;
const documents = computed(() => releaseDocuments(release.value));
const fileUrl = (name) => controlApi.skillReleaseFileUrl(release.value.releaseId, name);
const sizeLabel = (bytes) => bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
const downloadsFor = (item) => ["legacy", "prepared"].includes(versioningState.value) ? packagesFor(release.value, item) : [];
const statusFor = (item) => versioningState.value === "active"
  ? (versionPointers.value.some((ptr) => ptr.skillId === item.entryId && ptr.current) ? "已发布 · 查看固定版本" : item.kind === "bundle" ? "查看固定基线" : "尚不可下载")
  : downloadsFor(item).length ? "可下载" : "尚不可下载";
const cardVersion = (item) => versioningState.value === "active" && item.kind === "skill" ? skillVersionLabel(versionPointers.value.find((ptr) => ptr.skillId === item.entryId)?.current) : "";
const selectedFiles = computed(() => downloadsFor(selected.value));
const selectedPackage = computed(() => selected.value?.kind === "skill"
  ? selectedFiles.value.find((file) => file.skillId === selected.value.entryId) : null);
const packageVersion = (file) => file?.version === release.value?.releaseId ? "" : file?.version;
const hostId = ref(skillHosts[0].id);
const host = computed(() => skillHosts.find((item) => item.id === hostId.value));
const installGuide = computed(() => documents.value.find((file) => file.name === "Install.md"));
const prompt = computed(() => buildSkillInstallPrompt(host.value, release.value?.releaseId, selectedFiles.value));
const copyStatus = ref("");
const showPrompt = ref(false);
const promptField = ref(null);
const downloadList = ref(null);
watch([hostId, selectedId], () => {
  copyStatus.value = "";
  showPrompt.value = false;
});
const copyInstallPrompt = async () => {
  const value = prompt.value;
  if (!value) return;
  try {
    await navigator.clipboard.writeText(value);
    if (value === prompt.value) copyStatus.value = "提示词已复制";
  } catch {
    if (value !== prompt.value) return;
    showPrompt.value = true;
    await nextTick();
    promptField.value?.focus();
    promptField.value?.select();
    copyStatus.value = "提示词已选中，请用系统复制";
  }
};
const showDownloads = () => {
  downloadList.value?.focus();
  downloadList.value?.scrollIntoView({ block: "nearest" });
};
const loadRelease = async () => {
  try {
    const result = await controlApi.getSkillRelease();
    release.value = result?.available ? result.release : null;
    releaseNote.value = result?.available ? "" : "当前没有已发布的技能版本。";
  } catch (cause) {
    release.value = null;
    releaseNote.value = cause?.status === 403 ? "加入组织后才能下载技能包。" : "技能下载信息暂时无法读取。";
  }
};
const loadDistribution = async () => {
  const generation = ++distributionGeneration;
  versioningState.value = "loading"; release.value = null; releaseNote.value = ""; versionPointers.value = [];
  try {
    let result;
    try { result = await controlApi.getSkillVersionSummaries(); }
    catch (cause) { if (cause.status === 404 && !versionContractSeen) result = { versioningState: "legacy", items: [] }; else throw cause; }
    if (generation !== distributionGeneration) return;
    if (!["legacy", "prepared", "active"].includes(result?.versioningState) || !Array.isArray(result.items)) throw new Error("技能版本状态响应无效");
    versioningState.value = result.versioningState; versionPointers.value = result.items;
    if (result.versioningState === "active") versionContractSeen = true;
    if (result.versioningState !== "active") await loadRelease();
  } catch (cause) {
    if (generation !== distributionGeneration) return;
    versioningState.value = "error"; release.value = null;
    releaseNote.value = cause.status === 403 ? "加入组织后才能下载技能包。" : "技能版本信息暂时无法读取；不会改用其他发行。";
  }
};
const load = async () => {
  loading.value = true;
  error.value = "";
  loadDistribution();
  try {
    const result = await controlApi.listSkills();
    if (!Array.isArray(result?.items)) throw new Error("技能目录响应格式不正确");
    items.value = result.items;
  } catch (cause) {
    items.value = [];
    error.value = cause instanceof Error ? cause.message : "技能目录加载失败";
  } finally { loading.value = false; }
};
onMounted(load);
</script>

<template>
  <div class="skills-page">
    <header class="page-header">
      <div>
        <h1>技能市场</h1>
        <p>按创作目标发现能力组合，也可查看单项技能。下载技能包后，按同版安装指南在桌面智能体中加载。</p>
      </div>
    </header>
    <details v-if="release && !selectedId" class="skill-release">
      <summary>发行清单与安装指南</summary>
      <p>发行批次 {{ release.releaseId }}<template v-if="release.authentication === 'unsigned'"> · 未签名</template></p>
      <div class="skill-release-links"><a v-for="file in documents" :key="file.name" class="button secondary" :href="fileUrl(file.name)" :download="file.name">{{ file.label }}</a></div>
    </details>
    <p v-else-if="releaseNote && !loading" class="skill-release-note">{{ releaseNote }}</p>
    <div v-if="loading" class="skills-feedback" role="status">正在读取技能目录…</div>
    <div v-else-if="error" class="skills-feedback" role="alert"><strong>目录暂时无法加载</strong><p>{{ error }}</p><button class="button secondary" type="button" @click="load">重新加载</button></div>
    <template v-else-if="selectedId">
      <button class="skill-back" type="button" @click="navigate('/skills')">← 返回技能目录</button>
      <article v-if="selected" class="skill-detail">
        <span class="skill-kicker">{{ selected.kind === "bundle" ? "能力组合" : "单技能" }} · {{ selected.category }}<template v-if="selected.sample"> · 演示资料</template></span>
        <h2>{{ selected.name }}</h2>
        <p>{{ selected.description || selected.summary }}</p>
        <div v-if="selected.kind === 'bundle' && selected.previewSkillIds?.length" class="skill-preview"><h3>包含的技能</h3><p>下载时会连同各技能的依赖一起列出。</p><div class="skill-preview-ids"><span v-for="id in selected.previewSkillIds" :key="id">{{ id }}</span></div></div>
        <dl>
          <div><dt>目录 ID</dt><dd>{{ selected.entryId }}</dd></div>
          <div v-if="packageVersion(selectedPackage)"><dt>技能版本</dt><dd>{{ packageVersion(selectedPackage) }}</dd></div>
          <div v-else-if="selectedFiles.length"><dt>发行批次</dt><dd>{{ release.releaseId }}</dd></div>
          <div><dt>分发状态</dt><dd>{{ statusFor(selected) }}</dd></div>
        </dl>
        <SkillVersionDownloads v-if="versioningState === 'active'" :key="selected.entryId" :entry="selected" />
        <template v-else>
        <template v-if="selectedFiles.length">
          <a v-if="selectedFiles.length === 1" class="button primary" :href="fileUrl(selectedFiles[0].name)" :download="selectedFiles[0].name">下载技能包</a>
          <button v-else class="button primary" type="button" @click="showDownloads">查看技能与依赖下载</button>
          <section class="skill-local" aria-labelledby="skill-local-title">
            <h3 id="skill-local-title">安装或更新到本地</h3>
            <div class="skill-tabs" role="group" aria-label="选择智能体">
              <button v-for="item in skillHosts" :key="item.id" type="button" :aria-pressed="hostId === item.id" @click="hostId = item.id">{{ item.label }}</button>
            </div>
            <p>把每个技能文件夹解压到 <code>{{ host.root }}</code>。每个文件夹内应直接包含 <code>SKILL.md</code>。如果你设置过自定义目录，以客户端实际配置为准。</p>
            <p>安装后在新对话中检查技能是否可见。已有可用的 MCP 连接可以继续使用，需要首次配置时查看安装与配置指南。</p>
            <p>也可以把提示词粘贴到 {{ host.label }} 的本地对话，并提供下面下载的 ZIP，由智能体帮你校验、备份和替换。</p>
            <div class="skill-release-links">
              <button v-if="prompt" class="button secondary" type="button" @click="copyInstallPrompt">复制安装／更新提示词</button>
              <a v-if="installGuide" class="button secondary" :href="fileUrl(installGuide.name)" :download="installGuide.name">下载安装与配置指南</a>
            </div>
            <p v-if="copyStatus" class="skill-copy-status" role="status">{{ copyStatus }}</p>
            <textarea v-if="showPrompt" ref="promptField" class="skill-prompt" :value="prompt" aria-label="安装更新提示词" rows="7" readonly />
          </section>
        </template>
        <div v-if="selectedFiles.length" ref="downloadList" class="skill-downloads" tabindex="-1">
          <h3>下载技能包</h3>
          <p v-if="selectedFiles.length > 1">请一并下载所列依赖。</p>
          <ul><li v-for="file in selectedFiles" :key="file.name"><a class="button secondary" :href="fileUrl(file.name)" :download="file.name">下载 {{ file.name }}</a><small class="skill-file-digest">{{ packageVersion(file) ? `${packageVersion(file)} · ` : "" }}{{ sizeLabel(file.size) }} · SHA-256 {{ file.sha256 }}</small></li></ul>
          <div class="skill-release-links"><a v-for="file in documents.filter((item) => item !== installGuide)" :key="file.name" class="button secondary" :href="fileUrl(file.name)" :download="file.name">{{ file.label }}</a></div>
        </div>
        <div v-else class="skill-notice">{{ releaseNote || "当前版本没有包含这个条目的技能包。" }}</div>
        </template>
      </article>
      <div v-else class="skills-feedback">该条目未公开或已从目录移除。<button class="button secondary" type="button" @click="navigate('/skills')">返回目录</button></div>
    </template>
    <template v-else>
      <div class="skill-controls">
        <input v-model="search" type="search" aria-label="搜索技能" placeholder="搜索组合、技能或场景" />
        <div class="skill-tabs" aria-label="技能类型">
          <button v-for="option in [{ value: 'all', label: '全部' }, { value: 'bundle', label: '能力组合' }, { value: 'skill', label: '单技能' }]" :key="option.value" type="button" :aria-pressed="kind === option.value" @click="kind = option.value">{{ option.label }}</button>
        </div>
      </div>
      <div v-if="!items.length" class="skills-feedback">暂无已公开的技能资料。运营人员列出目录条目后，这里会自动显示。</div>
      <div v-else-if="!filtered.length" class="skills-feedback">没有匹配的目录条目，请调整搜索条件。</div>
      <div v-else class="catalog-card-grid">
        <CatalogCard v-for="item in filtered" :key="item.entryId" :title="item.name" :meta="`${item.kind === 'bundle' ? '能力组合' : '单技能'} · ${item.entryId}`" :description="item.summary" icon="playground" :tags="[item.category, cardVersion(item) || (item.sample ? '演示资料' : '目录资料')]" :status="statusFor(item)" :actions="[{ label: '查看资料', to: `/skills/${encodeURIComponent(item.entryId)}` }]" />
      </div>
    </template>
  </div>
</template>

<style scoped>
.skills-page { min-width: 0; }
.skill-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 14px; margin-bottom: 22px; }
.skill-controls input { min-width: min(100%, 280px); min-height: 40px; padding: 0 13px; border: 1px solid var(--line); border-radius: 8px; background: var(--surface, #111b15); color: var(--paper); }
.skill-tabs { display: flex; flex-wrap: wrap; gap: 6px; }
.skill-tabs button { min-height: 37px; padding: 0 12px; border: 1px solid var(--line); border-radius: 8px; background: transparent; color: var(--muted); cursor: pointer; }
.skill-tabs button[aria-pressed="true"] { border-color: var(--green); color: var(--green); background: rgba(76, 227, 154, .08); }
.skills-feedback { min-height: 150px; padding: 28px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; border: 1px solid var(--line); border-radius: 10px; color: var(--muted); text-align: center; }
.skills-feedback p { margin: 0; }
.skill-back { margin-bottom: 18px; padding: 0; border: 0; background: transparent; color: var(--green); cursor: pointer; }
.skill-detail { max-width: 900px; padding: clamp(22px, 4vw, 42px); border: 1px solid var(--line); border-radius: 12px; background: var(--panel); }
.skill-kicker { color: var(--green); font-size: 12px; }
.skill-detail h2 { margin: 12px 0; font-size: clamp(26px, 4vw, 38px); }
.skill-detail p { color: var(--muted-strong); white-space: pre-wrap; line-height: 1.8; }
.skill-preview { margin: 20px 0; }.skill-preview h3 { margin: 0; font-size: 14px; }.skill-preview p { margin: 5px 0 10px; font-size: 12px; }.skill-preview-ids { display: flex; flex-wrap: wrap; gap: 7px; }.skill-preview-ids span { padding: 5px 8px; border: 1px solid var(--line); border-radius: 6px; font-size: 11px; overflow-wrap: anywhere; }
.skill-detail dl { display: flex; flex-wrap: wrap; gap: 12px; margin: 26px 0; }
.skill-detail dl > div { min-width: 150px; padding: 12px; border: 1px solid var(--line); border-radius: 8px; }
.skill-detail dt { color: var(--muted); font-size: 11px; }
.skill-detail dd { margin: 5px 0 0; overflow-wrap: anywhere; }
.skill-release { margin-bottom: 22px; padding: 16px 18px; border: 1px solid var(--line); border-radius: 10px; background: var(--panel); }
.skill-release summary { color: var(--muted-strong); cursor: pointer; }
.skill-release p { margin: 10px 0; color: var(--muted); font-size: 12px; }
.skill-release-links { display: flex; flex-wrap: wrap; gap: 8px; }
.skill-release-note { margin: 0 0 18px; color: var(--muted); font-size: 12px; }
.skill-local { margin: 24px 0; padding: 18px 0; border-top: 1px solid var(--line); border-bottom: 1px solid var(--line); }
.skill-local h3 { margin: 0 0 12px; font-size: 16px; }
.skill-local p { margin: 10px 0; font-size: 13px; overflow-wrap: anywhere; }
.skill-prompt { width: 100%; resize: vertical; margin-top: 10px; padding: 10px; color: var(--paper); background: var(--surface, #111b15); border: 1px solid var(--line); border-radius: 8px; }
.skill-downloads { margin-top: 8px; }.skill-downloads h3 { margin: 0; font-size: 15px; }.skill-downloads > p { font-size: 12px; }
.skill-downloads ul { margin: 12px 0 16px; padding: 0; list-style: none; display: grid; gap: 8px; }
.skill-downloads li { display: flex; flex-wrap: wrap; align-items: baseline; gap: 10px; padding: 10px 12px; border: 1px solid var(--line); border-radius: 8px; }
.skill-downloads li a { color: var(--green); overflow-wrap: anywhere; }.skill-downloads li small { color: var(--muted); font-size: 11px; }
.skill-file-digest { min-width: 0; max-width: 100%; overflow-wrap: anywhere; user-select: text; }
.skill-notice { padding: 15px; border: 1px solid var(--line); border-radius: 8px; color: var(--muted); font-size: 12px; }
</style>
