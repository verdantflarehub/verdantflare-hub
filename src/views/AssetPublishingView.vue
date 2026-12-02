<script setup>
import { computed, onMounted, ref } from "vue";
import { controlApi } from "../api/control";
import MetricCard from "../components/MetricCard.vue";
import McpTokensModal from "../components/McpTokensModal.vue";
import { useModal } from "../composables/useModal";

const emit = defineEmits(["toast"]);
const list = ref({ items: [], total: 0, counts: {} });
const loading = ref(false), busy = ref(false), error = ref("");
const q = ref(""), status = ref(""), mediaType = ref(""), offset = ref(0);
const limit = 20;
const previewCover = ref(false);
const showTokens = ref(false), showEditor = ref(false), detail = ref(null), form = ref({});
const formRevision = ref(0), serverRevision = ref(0), editorError = ref("");
const { dialogRef, closeModal } = useModal(showEditor, busy);
const legacy = computed(() => detail.value?.publicationKind === "legacy_unclassified");
const statusName = (v) => ({ draft: "候选", active: "已发布", withdrawn: "已撤回" }[v] || v);
const kindName = (v) => ({ vf_original: "VF 自制", licensed_reference: "授权素材", legacy_unclassified: "来源未判定" }[v] || v);
const fields = [
  ["title", "作品标题", "text"], ["category", "业务分类", "category"], ["subjectCategory", "主题分类", "subject"],
  ["publicationKind", "作品来源", "kind"], ["audience", "发布范围", "audience"],
  ["rightsStatement", "版权／使用授权说明", "textarea"], ["rightsEvidenceUrl", "授权证据链接（选填）", "url"],
  ["prompt", "提示词（选填）", "textarea"], ["promptOrigin", "提示词说明", "origin"],
  ["sourceUrl", "原始来源链接（选填）", "url"], ["sourceAuthor", "原作者（选填）", "text"],
  ["postKind", "作品结构", "post"], ["engine", "生成渠道（选填）", "text"], ["modelName", "模型（选填）", "text"],
  ["aspectRatio", "画幅（选填）", "text"], ["resolution", "分辨率（选填）", "text"],
  ["verificationStatus", "来源核验", "verification"], ["mediaOrigin", "媒体来源", "mediaOrigin"],
  ["analysisSummary", "作品说明（选填）", "textarea"],
];
const options = {
 category: [["image", "图片"], ["video", "视频"], ["outfit", "服装"], ["pose", "姿势"], ["motion_transfer", "动作迁移"]],
 subject: [["beauty", "女性"], ["handsome", "男性"], ["animal", "动物"], ["white_model", "白模"], ["skill_oss", "开源技能"], ["director_craft", "导演技巧"], ["workflow_guide", "工作流"], ["industry_model", "行业模型"]],
 kind: [["", "请选择"], ["vf_original", "VF 自制"], ["licensed_reference", "授权素材"]],
 audience: [["vf_org", "VF 组织"], ["hub_members", "已登录 Hub 成员"]],
 origin: [["not_provided", "不提供提示词"], ["original", "原创提示词"], ["extracted", "提取提示词"]],
 post: [["single", "单项"], ["compare", "对比"], ["edit", "编辑步骤"]],
 verification: [["unverified", "未核验"], ["verified", "已核验"]],
 mediaOrigin: [["none", "未声明"], ["station_generated", "VF 生成"], ["author_original", "原作者素材"]],
};
const publishRequired = new Set(["title", "category", "subjectCategory", "publicationKind", "rightsStatement", "audience"]);
const ownershipFields = new Set(["publicationKind", "rightsStatement", "rightsEvidenceUrl", "audience"]);
const editableFields = computed(() => legacy.value ? fields.filter(([k]) => ownershipFields.has(k)) : fields);
// A failed intent keeps its requestId. A changed payload is a new intent;
// revisions are never silently rebased on a conflict.
const intents = new Map();
const mutate = async (operation, payload) => {
  const key = `${operation}:${JSON.stringify(payload)}`;
  if (!intents.has(key)) intents.set(key, crypto.randomUUID());
  const result = await controlApi.assetPublishing(operation, { ...payload, requestId: intents.get(key) });
  intents.delete(key);
  return result;
};
const load = async () => {
 loading.value = true; error.value = "";
 try { list.value = await controlApi.assetPublishing("list", { q: q.value.trim(), status: status.value, mediaType: mediaType.value, offset: offset.value, limit }); }
 catch (e) { error.value = e.message || "资产目录读取失败"; }
 finally { loading.value = false; }
};
const filter = () => { offset.value = 0; load(); };
const page = (delta) => { offset.value += delta * limit; load(); };
const openNew = () => {
 detail.value = null; uploadState.value = null; previewCover.value = false; formRevision.value = 0; serverRevision.value = 0; editorError.value = "";
 form.value = { mediaType: "image", title: "", category: "image", subjectCategory: "beauty", publicationKind: "vf_original", rightsStatement: "", rightsEvidenceUrl: "", audience: "vf_org", prompt: "", promptOrigin: "not_provided", postKind: "single", mediaOrigin: "station_generated", verificationStatus: "unverified" };
 showEditor.value = true;
};
const setDetail = (value) => { if (detail.value?.resourceId !== value.resourceId) { uploadState.value = null; previewCover.value = false; } detail.value = value; formRevision.value = value.revision; serverRevision.value = value.revision; form.value = Object.fromEntries(fields.map(([k]) => [k, value[k] || ""])); form.value.mediaType = value.mediaType; };
const openDetail = async (item) => {
 busy.value = true; error.value = "";
 try { const value = await controlApi.assetPublishing("get", { resourceId: item.resourceId }); setDetail(value); editorError.value = ""; showEditor.value = true; }
 catch (e) { error.value = e.message; } finally { busy.value = false; }
};
const reloadDetail = async () => {
 if (!detail.value) return;
 if (!window.confirm("重新载入会放弃当前未保存的编辑，读取服务器最新资料。继续？")) return;
 await openDetail(detail.value);
};
const dirty = computed(() => detail.value && editableFields.value.some(([k]) => (form.value[k] || "") !== (detail.value[k] || "")));
const base = () => ({ resourceId: detail.value.resourceId, expectedRevision: formRevision.value });
const run = async (action) => {
 if (busy.value) return; busy.value = true; editorError.value = "";
 try { await action(); await load(); }
 catch (e) {
  editorError.value = e.message || "操作失败";
  if (detail.value) {
   try { const current = await controlApi.assetPublishing("get", { resourceId: detail.value.resourceId }); serverRevision.value = current.revision; }
   catch { /* Retain original intent and editor revision for recovery. */ }
  }
 } finally { busy.value = false; }
};
const refreshDetail = async () => setDetail(await controlApi.assetPublishing("get", { resourceId: detail.value.resourceId }));
const save = () => run(async () => {
 if (!detail.value) {
  const payload = { mediaType: form.value.mediaType, ...Object.fromEntries(fields.map(([k]) => [k, form.value[k] || ""])) };
  const result = await mutate("draft.create", payload); detail.value = result.resource; await refreshDetail();
 } else {
  const patch = Object.fromEntries(editableFields.value.map(([k]) => [k, form.value[k] || ""]).filter(([k, v]) => v !== (detail.value[k] || "")));
  if (!Object.keys(patch).length) return;
  await mutate("update", { ...base(), patch }); await refreshDetail();
 }
 emit("toast", "候选资料已保存");
});
const publish = () => run(async () => {
 if (dirty.value) throw new Error("请先保存资料，再执行发布");
 const ready = await controlApi.assetPublishing("readiness", { resourceId: detail.value.resourceId });
 if (!ready.ready) { detail.value.readiness = ready; throw new Error("请先补齐发布检查中的缺项"); }
 if (!window.confirm("发布后将按所选范围展示给 Hub 用户。确认发布？")) return;
 const result = await mutate("publish", base()); await refreshDetail();
 if (result.projectionReadback === "failed") { editorError.value = result.projectionError?.message || "发布已提交，客户投影暂未回读，请刷新原作品"; emit("toast", "发布已提交，请回读客户投影"); } else emit("toast", "资产已发布");
});
const withdraw = () => {
 const reason = window.prompt("请填写撤回原因；媒体与历史将保留。"); if (reason === null) return;
 run(async () => { await mutate("withdraw", { ...base(), reason }); await refreshDetail(); emit("toast", "资产已撤回"); });
};
const uploadState = ref(null);
const fileMime = (file) => file.type || ({png:"image/png",jpg:"image/jpeg",jpeg:"image/jpeg",webp:"image/webp",mp4:"video/mp4",webm:"video/webm"}[file.name.split(".").pop().toLowerCase()] || "");
const attach = async (role, event) => {
 const file = event.target.files?.[0]; event.target.value = ""; if (!file) return;
 if (file.size > 32 * 1024 * 1024) { editorError.value = "单个文件不得超过 32 MiB"; return; }
 await run(async () => {
  if (dirty.value) throw new Error("请先保存资料，再上传媒体");
 const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", await file.arrayBuffer()))].map(v => v.toString(16).padStart(2, "0")).join("");
  const prepared = await mutate("upload.prepare", { ...base(), mediaRole: role, mime: fileMime(file), sizeBytes: file.size, sha256: hash });
  uploadState.value = {...prepared, label:file.name};
  try { await controlApi.uploadAsset(prepared.uploadUrl, file, fileMime(file)); }
  catch (e) { const current = await controlApi.assetPublishing("upload.status", { resourceId: detail.value.resourceId, uploadId: prepared.uploadId }); uploadState.value = {...current, label:file.name}; if (current.status !== "verified") throw e; }
  await mutate("item.add", { ...base(), uploadId: prepared.uploadId, label: file.name }); uploadState.value = null; await refreshDetail();
 });
};
const recoverUpload = () => run(async () => {
 const current = await controlApi.assetPublishing("upload.status", { resourceId: detail.value.resourceId, uploadId: uploadState.value.uploadId }); const label = uploadState.value.label; uploadState.value = {...current, label};
 if (current.status === "verified") { await mutate("item.add", { ...base(), uploadId: current.uploadId, label }); uploadState.value = null; await refreshDetail(); }
 else if (current.status === "consumed") { uploadState.value = null; await refreshDetail(); }
});
onMounted(load);
</script>

<template>
 <section class="asset-ops">
  <header class="page-heading"><div><p class="eyebrow">内部运营</p><h1>资产发布</h1><p class="muted">管理官方图片与视频，保存候选、检查并发布。</p></div><div class="actions"><button class="button secondary" @click="showTokens = true">MCP 访问令牌</button><button class="button secondary" :disabled="loading" @click="load">刷新状态</button><button class="button primary" @click="openNew">＋ 新增资产</button></div></header>
  <div class="asset-metrics"><MetricCard label="当前筛选" :value="String(list.total)" /><MetricCard label="候选" :value="String(list.counts.draft || 0)" /><MetricCard label="已发布" :value="String(list.counts.active || 0)" /><MetricCard label="已撤回" :value="String(list.counts.withdrawn || 0)" /></div>
  <form class="panel filters" @submit.prevent="filter"><input v-model="q" aria-label="搜索资产" placeholder="搜索标题或资产 ID" /><select v-model="mediaType" aria-label="媒体类型"><option value="">全部类型</option><option value="image">图片</option><option value="video">视频</option></select><select v-model="status" aria-label="发布状态"><option value="">全部状态</option><option value="draft">候选</option><option value="active">已发布</option><option value="withdrawn">已撤回</option></select><button class="button secondary" type="submit">搜索</button></form>
  <p v-if="error" role="alert" class="error-message">{{ error }}</p>
  <section class="panel asset-table"><table><thead><tr><th>作品</th><th>来源</th><th>状态</th><th>修订</th><th>更新于</th><th>操作</th></tr></thead><tbody><tr v-for="item in list.items" :key="item.resourceId"><td><strong>{{ item.title || "未命名候选" }}</strong><small>{{ item.resourceId }} · {{ item.mediaType === "video" ? "视频" : "图片" }}</small></td><td>{{ kindName(item.publicationKind) }}</td><td>{{ statusName(item.status) }}</td><td>{{ item.revision }}</td><td>{{ new Date(item.updatedAt).toLocaleString("zh-CN") }}</td><td><button class="button secondary small" :disabled="busy" @click="openDetail(item)">查看详情</button></td></tr><tr v-if="!list.items.length"><td colspan="6">{{ loading ? "正在加载…" : "没有符合条件的资产" }}</td></tr></tbody></table></section>
  <footer class="pagination"><span>共 {{ list.total }} 项 · 第 {{ Math.floor(offset / limit) + 1 }} 页</span><div class="actions"><button class="button secondary" :disabled="offset === 0 || loading" @click="page(-1)">上一页</button><button class="button secondary" :disabled="offset + limit >= list.total || loading" @click="page(1)">下一页</button></div></footer>
  <dialog v-if="showEditor" ref="dialogRef" class="modal-backdrop" @cancel.prevent="closeModal" @click.self="closeModal"><section class="modal-card asset-dialog" role="document" aria-modal="true" aria-labelledby="asset-editor-title" tabindex="-1"><header class="modal-heading"><div><h2 id="asset-editor-title">{{ detail ? "资产详情" : "新增资产" }}</h2><p v-if="detail" class="muted">{{ detail.resourceId }} · {{ statusName(detail.status) }} · 修订 {{ formRevision }}</p></div><button class="button secondary" :disabled="busy" @click="closeModal">关闭</button></header>
   <p v-if="editorError" role="alert" class="error-message">{{ editorError }}</p><p v-if="serverRevision !== formRevision" class="error-message">服务器已更新到修订 {{ serverRevision }}，当前编辑仍基于 {{ formRevision }}。请先核对最新内容，编辑不会自动覆盖。</p><button v-if="detail" class="button secondary small" :disabled="busy" @click="reloadDetail">重新载入最新资料</button>
   <p v-if="legacy" class="notice">存量来源尚未判定。请先逐件确认来源、授权和发布范围，再编辑展示资料或媒体。</p>
   <p class="muted">可先保存缺项候选。标有 * 的资料及真实媒体／封面须在发布前补齐。</p><form class="asset-form" @submit.prevent="save"><label v-if="!detail">媒体类型<select v-model="form.mediaType" @change="form.category = form.mediaType"><option value="image">图片</option><option value="video">视频</option></select></label><label v-for="[key, label, type] in editableFields" :key="key">{{ label }}{{ publishRequired.has(key) ? " *" : "" }}<textarea v-if="type === 'textarea'" v-model="form[key]" :disabled="busy" rows="3" maxlength="16000" /><select v-else-if="options[type]" v-model="form[key]" :disabled="busy"><option v-for="[value, text] in options[type]" :key="value" :value="value">{{ text }}</option></select><input v-else v-model="form[key]" :type="type" :disabled="busy" maxlength="16000" /></label><div class="form-actions"><button class="button primary" type="submit" :disabled="busy || serverRevision !== formRevision">{{ detail ? "保存资料" : "保存候选" }}</button></div></form>
   <section v-if="detail && !legacy" class="asset-section"><h3>媒体文件</h3><p class="muted">支持 JPEG、PNG、WebP 和 MP4、WebM；单文件不超过 32 MiB。</p><div class="actions"><label class="button secondary">上传封面<input type="file" accept="image/jpeg,image/png,image/webp" :disabled="busy" @change="attach('cover', $event)" /></label><label v-if="detail.mediaType === 'image'" class="button secondary">追加图片<input type="file" accept="image/jpeg,image/png,image/webp" :disabled="busy" @change="attach('image_item', $event)" /></label><label v-else class="button secondary">上传视频<input type="file" accept="video/mp4,video/webm" :disabled="busy" @change="attach('video', $event)" /></label></div><p>封面：{{ detail.imageSha256 ? '已保存' : '未上传' }} · 视频：{{ detail.videoSha256 ? '已保存' : '未上传' }}</p><p v-if="uploadState">上传状态：{{ uploadState.status }} <button class="button secondary small" :disabled="busy" @click="recoverUpload">回读并恢复</button></p><details v-if="detail.imageSha256" @toggle="previewCover = $event.target.open"><summary>预览封面</summary><img v-if="previewCover" class="asset-preview" :src="controlApi.assetPreviewUrl(detail.resourceId, 'cover')" alt="资产封面" /></details><details v-if="detail.videoSha256"><summary>预览视频</summary><video class="asset-preview" controls preload="none" :src="controlApi.assetPreviewUrl(detail.resourceId, 'video')" /></details></section>
   <section v-if="detail" class="asset-section"><h3>发布检查</h3><ul v-if="detail.readiness?.issues?.length"><li v-for="issue in detail.readiness.issues" :key="issue.field">{{ issue.message }}</li></ul><p v-else>已具备发布条件</p><div class="actions"><button class="button primary" :disabled="busy || legacy || !detail.readiness?.ready || serverRevision !== formRevision" @click="publish">{{ detail.status === 'active' ? '重新发布' : '发布资产' }}</button><button v-if="detail.status === 'active'" class="button secondary" :disabled="busy" @click="withdraw">撤回资产</button></div></section>
   <section v-if="detail" class="asset-section"><h3>发布与操作记录</h3><p class="muted">发布快照 {{ detail.publications?.length || 0 }} 个，媒体与历史保留。</p><ul><li v-for="(item, index) in detail.audit" :key="index">{{ new Date(item.createdAt).toLocaleString('zh-CN') }} · {{ item.operation }} · 修订 {{ item.revision }} {{ item.reason || '' }}</li></ul></section>
  </section></dialog>
  <McpTokensModal v-model="showTokens" purpose="asset_publish" @toast="emit('toast', $event)" />
 </section>
</template>

<style scoped>
.asset-ops{display:grid;gap:24px}.page-heading,.pagination,.modal-heading{display:flex;align-items:center;justify-content:space-between;gap:16px}.page-heading h1{margin:6px 0}.muted,small{color:var(--text-muted,#8d968e)}.actions{display:flex;gap:10px;flex-wrap:wrap}.asset-metrics{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:16px}.filters{display:flex;gap:12px;padding:18px}.filters input{flex:1}.asset-table{overflow:auto}table{width:100%;border-collapse:collapse;text-align:left}th,td{padding:16px;border-bottom:1px solid var(--border,#30362f)}td small{display:block;margin-top:6px}input,textarea,select{font:inherit;background:var(--surface,#171c17);color:inherit;border:1px solid var(--border,#394137);border-radius:8px;padding:10px}.asset-dialog{width:min(960px,94vw);max-height:90vh;overflow:auto;padding:28px;display:grid;gap:20px}.asset-form{display:grid;grid-template-columns:1fr 1fr;gap:16px}.asset-form label{display:grid;gap:8px}.form-actions{grid-column:1/-1}.asset-section{border-top:1px solid var(--border,#30362f);padding-top:18px}.asset-preview{max-width:100%;max-height:380px}.notice{padding:14px;background:var(--surface,#20251d);border-radius:8px}.button input[type=file]{display:block;width:170px;font-size:12px}.error-message{color:var(--danger,#d86c62)}@media(max-width:760px){.page-heading,.pagination{align-items:flex-start;flex-direction:column}.asset-metrics{grid-template-columns:1fr 1fr}.filters{flex-wrap:wrap}.asset-form{grid-template-columns:1fr}}
</style>
