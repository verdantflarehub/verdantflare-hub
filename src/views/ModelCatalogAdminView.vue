<script setup>
import { useUpdateSpecialist } from "../composables/useUpdateSpecialist";
import UpdateSpecialistStatus from "../components/UpdateSpecialistStatus.vue";
import { computed, onMounted, ref, watch } from "vue";
import { controlApi } from "../api/control";
import AppIcon from "../components/AppIcon.vue";
import McpTokensModal from "../components/McpTokensModal.vue";
import { navigate } from "../router";

const props = defineProps({ path: { type: String, required: true } });
const specialist = useUpdateSpecialist("model", async () => { await load(); if (gatewayConfig.value) await readGatewayConfig(); });
const emit = defineEmits(["toast"]);
const models = ref([]);
const gatewayModels = ref([]);
const gatewayError = ref("");
const loading = ref(false);
const gatewayLoading = ref(false);
const saving = ref(false);
const error = ref("");
const search = ref("");
const draft = ref(null);
const categoriesText = ref("");
const iconFile = ref(null);
const iconFileInput = ref(null);
const uploadingIcon = ref(false);
const iconPreviewFailed = ref(false);
const showMcpTokens = ref(false);
watch(() => draft.value?.providerIconUrl, () => { iconPreviewFailed.value = false; });

const routeId = computed(() => {
  if (props.path === "/ops/models") return null;
  const segment = props.path.slice("/ops/models/".length);
  if (segment === "new") return "";
  try { return decodeURIComponent(segment); } catch { return segment; }
});
const isDetail = computed(() => routeId.value !== null);
const isNew = computed(() => routeId.value === "");
const filteredModels = computed(() => {
  const query = search.value.trim().toLowerCase();
  return models.value.filter((model) => !query || [model.name, model.id, model.provider, ...(model.categories || [])]
    .some((value) => String(value || "").toLowerCase().includes(query)));
});
const canSave = computed(() => draft.value && draft.value.id.trim() && draft.value.name.trim()
  && draft.value.provider.trim() && draft.value.summary.trim() && categoriesText.value.trim());
const blank = () => ({ id: "", name: "", provider: "", providerIconUrl: "", summary: "", categories: [], context: "", maxInput: "", maxOutput: "", inputPrice: "", outputPrice: "", cachePrice: "", priceUnit: "", publicVisible: false, experienceMode: "" });
const select = (model) => {
  draft.value = model ? { ...model, experienceMode: model.experienceMode || "" } : blank();
  categoriesText.value = (model?.categories || []).join("、");
  iconFile.value = null;
};
const selectIconFile = (event) => {
  const file = event.target.files?.[0] || null;
  if (file && (!["image/png", "image/jpeg"].includes(file.type) || file.size > 1024 * 1024 || file.size === 0)) {
    iconFile.value = null;
    event.target.value = "";
    error.value = "请选择不超过 1 MiB 的 PNG 或 JPEG 图片";
    return;
  }
  iconFile.value = file;
  error.value = "";
};
const uploadIcon = async () => {
  if (!iconFile.value || uploadingIcon.value) return;
  uploadingIcon.value = true;
  error.value = "";
  try {
    const result = await controlApi.uploadModelProviderIcon(iconFile.value);
    draft.value.providerIconUrl = result.providerIconUrl;
    iconFile.value = null;
    if (iconFileInput.value) iconFileInput.value.value = "";
    emit("toast", "图标已上传；保存模型资料后才会替换市场头像");
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : "图标上传失败";
  } finally { uploadingIcon.value = false; }
};
const gatewayState = (model) => gatewayLoading.value ? "核验中" : gatewayError.value
  ? "待核验" : gatewayModels.value.includes(model.id) ? "已列出" : "未列出";

const loadGateway = async () => {
  gatewayLoading.value = true;
  gatewayError.value = "";
  try {
    gatewayModels.value = await controlApi.listGatewayModels();
  } catch (cause) {
    gatewayModels.value = [];
    gatewayError.value = cause instanceof Error ? cause.message : "模型网关目录核验失败";
  } finally { gatewayLoading.value = false; }
};
const load = async () => {
  loading.value = true;
  error.value = "";
  try {
    models.value = await controlApi.listManagedModels();
    if (isDetail.value) {
      const model = isNew.value ? null : models.value.find((item) => item.id === routeId.value);
      if (!isNew.value && !model) {
        draft.value = null;
        error.value = "模型记录不存在或已被移除";
      } else select(model);
    }
  } catch (cause) {
    draft.value = null;
    error.value = cause instanceof Error ? cause.message : "模型目录加载失败";
  } finally { loading.value = false; }
  await loadGateway();
};
const save = async () => {
  if (!canSave.value || saving.value) return;
  saving.value = true;
  error.value = "";
  try {
    const payload = {
      ...draft.value,
      experienceMode: draft.value.publicVisible ? draft.value.experienceMode : "",
      categories: categoriesText.value.split(/[、,，]/).map((item) => item.trim()).filter(Boolean),
    };
    const current = models.value.find((model) => model.id === routeId.value);
    const result = isNew.value
      ? await controlApi.createManagedModel(payload)
      : current.publicVisible && !payload.publicVisible
        ? await specialist.run("model.unpublish", routeId.value, { expectedRevision: current.revision },
          () => controlApi.updateManagedModel(routeId.value, payload))
        : await specialist.run("model.editorial", routeId.value, { expectedRevision: current.revision, model: payload },
          () => controlApi.updateManagedModel(routeId.value, payload));
    emit("toast", result.experienceMode === "chat" ? "模型已上架并开放文本体验"
      : result.publicVisible ? "模型已上架，在线体验关闭" : "模型草稿已保存，WWW 不会展示");
    if (isNew.value) navigate(`/ops/models/${encodeURIComponent(result.id)}`);
    else await load();
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : "模型保存失败";
  } finally { saving.value = false; }
};
const gatewayConfig = ref(null);
const routeChannelId = ref("");
const routeForm = ref(null);
const billingMode = ref("tiered_expr");
const billingExpr = ref("");
const priceUsd = ref("");
const gatewayConfigLoading = ref(false);

const readGatewayConfig = async () => {
  const id = routeId.value;
  if (!id || gatewayConfigLoading.value) return;
  gatewayConfigLoading.value = true;
  error.value = "";
  try {
    const data = await controlApi.modelGatewaySnapshot(id);
    if (routeId.value !== id) return;
    gatewayConfig.value = data;
    const pricing = data.pricing || {};
    billingMode.value = pricing.billingMode === "tiered_expr" ? "tiered_expr" : "per_call";
    billingExpr.value = pricing.billingExpr || "";
    priceUsd.value = pricing.modelPrice ?? "";
    routeChannelId.value = (data.channels || []).find((channel) => channel.id === routeChannelId.value)?.id || "";
    loadRouteForm();
  } catch (cause) {
    if (routeId.value === id) error.value = cause.message;
  } finally {
    gatewayConfigLoading.value = false;
  }
};

function loadRouteForm() {
  const channel = gatewayConfig.value?.channels.find((item) => item.id === routeChannelId.value);
  routeForm.value = channel ? {
    channelId: channel.id, name: channel.name, upstreamModelId: channel.upstreamModel,
    priority: channel.priority, weight: channel.weight,
  } : null;
}

const runGatewayUpdate = async (operation, candidate) => {
  if (!gatewayConfig.value || specialist.busy.value) return;
  error.value = "";
  try {
    await specialist.run(operation, routeId.value, { ...candidate, expectedGatewayRevision: gatewayConfig.value.revision });
    emit("toast", "已核对网关实际配置");
    await readGatewayConfig();
  } catch (cause) {
    error.value = cause.message;
  }
};

const saveBilling = () => runGatewayUpdate("model.billing", billingMode.value === "tiered_expr"
  ? { mode: "tiered_expr", billingExpr: billingExpr.value }
  : { mode: "per_call", priceUsd: Number(priceUsd.value) });

watch(routeId, () => {
  gatewayConfig.value = null;
  routeChannelId.value = "";
  routeForm.value = null;
});
onMounted(load);
</script>

<template>
  <div class="page ops-page">
    <button v-if="isDetail" class="back-button" type="button" @click="navigate('/ops/models')"><AppIcon name="arrow" :size="16" />返回模型列表</button>
    <header class="page-header">
      <div>
        <span class="page-overline internal-overline">MODEL PUBLICATION</span>
        <h1>{{ isDetail ? (isNew ? "新建模型草稿" : draft?.name || "模型配置") : "模型上架" }}</h1>
        <p v-if="isDetail">模型 ID 必须与 new-api 一致；这里维护公开资料。新模型须经模型上架 MCP 的渠道、计费和真实扣费验证后公开。</p>
        <p v-else>管理列表包含草稿与未列出记录；<span class="keep-phrase">WWW 与 Hub</span> 仅公开已上架且网关列出的模型。公开报价不代表最终结算价格。</p>
      </div>
      <button v-if="isDetail && draft" class="button primary" type="button" :disabled="saving || uploadingIcon || !canSave" @click="save">{{ saving ? "正在保存…" : "保存模型资料" }}</button>
      <div v-else-if="!isDetail" class="detail-command-actions"><button class="button secondary" type="button" @click="showMcpTokens = true"><AppIcon name="key" :size="16" />MCP 访问令牌</button><button class="button primary" type="button" @click="navigate('/ops/models/new')"><AppIcon name="plus" :size="17" />新建草稿</button></div>
    </header>

    <UpdateSpecialistStatus :task="specialist.task.value" :busy="specialist.busy.value" :failure="specialist.failure.value" :retryable="specialist.retryable.value" @resume="specialist.resume" />
    <section v-if="error" class="ops-note" role="alert"><AppIcon name="warning" :size="19" /><div><strong>操作未完成</strong><p>{{ error }}</p></div><button class="button secondary" type="button" @click="load">重新加载</button></section>
    <section v-if="gatewayError" class="ops-note" role="alert"><AppIcon name="warning" :size="19" /><div><strong>网关目录不可用</strong><p>{{ gatewayError }}。可编辑草稿，暂不能上架；请检查 Control 的网关凭据。</p></div><button class="button secondary" type="button" @click="loadGateway">重新核验</button></section>

    <template v-if="!isDetail">
      <div class="model-admin-toolbar">
        <div><h2>目录记录</h2><p>{{ models.length }} 条落库记录；点击模型进入详情配置。</p></div>
        <label class="search-field"><AppIcon name="search" :size="17" /><input v-model="search" type="search" aria-label="搜索模型" placeholder="搜索名称、ID 或提供方" /></label>
      </div>
      <p v-if="loading">正在读取模型目录…</p>
      <div v-else-if="filteredModels.length" class="data-table model-admin-list">
        <div class="table-head"><span>模型</span><span>提供方</span><span>网关</span><span>WWW / Hub</span><span>在线体验</span><span>操作</span></div>
        <button v-for="model in filteredModels" :key="model.id" class="table-row" type="button" :aria-label="`配置模型 ${model.name}`" @click="navigate(`/ops/models/${encodeURIComponent(model.id)}`)">
          <span class="model-admin-name"><strong>{{ model.name }}</strong><small>{{ model.id }}</small></span>
          <span class="model-admin-provider">{{ model.provider }}</span>
          <span class="model-admin-state model-admin-gateway" :class="{ positive: gatewayState(model) === '已列出' }">{{ gatewayState(model) }}</span>
          <span class="model-admin-state model-admin-visibility" :class="{ positive: model.publicVisible }">{{ model.publicVisible ? "已公开" : "草稿" }}</span>
          <span class="model-admin-state model-admin-experience" :class="{ positive: model.publicVisible && model.experienceMode === 'chat' }">{{ model.publicVisible && model.experienceMode === "chat" ? "可体验" : "关闭" }}</span>
          <span class="model-admin-open">配置<AppIcon name="arrow" :size="15" /></span>
        </button>
      </div>
      <div v-else-if="!error" class="empty-state"><AppIcon :name="search ? 'search' : 'models'" :size="28" /><strong>{{ search ? "没有匹配的模型" : "暂无模型记录" }}</strong><span>{{ search ? "试试其他名称、ID 或提供方。" : "新建草稿并填写经审核的资料后再公开。" }}</span></div>
    </template>

    <form v-else-if="draft" class="model-detail-form" @submit.prevent="save">
      <section class="content-panel">
        <div class="section-heading"><div><h2>基本资料</h2><p>目录中展示的名称、提供方、分类和简介。</p></div></div>
        <div class="two-column-form">
          <label class="form-field"><span>模型 ID</span><input v-model.trim="draft.id" :disabled="!isNew" list="gateway-model-options" required /><datalist id="gateway-model-options"><option v-for="id in gatewayModels" :key="id" :value="id" /></datalist></label>
          <label class="form-field"><span>名称</span><input v-model.trim="draft.name" required /></label>
          <label class="form-field"><span>提供方</span><input v-model.trim="draft.provider" required /></label>
          <label class="form-field"><span>提供方图标地址（可选）</span><input v-model.trim="draft.providerIconUrl" type="text" inputmode="url" placeholder="https://example.com/logo.png" /></label>
          <label class="form-field"><span>类别（用顿号分隔）</span><input v-model="categoriesText" required /></label>
        </div>
        <div class="model-icon-upload">
          <span class="model-icon-preview" aria-hidden="true"><img v-if="draft.providerIconUrl && !iconPreviewFailed" :src="draft.providerIconUrl" alt="" @error="iconPreviewFailed = true" /><AppIcon v-else name="models" :size="24" /></span>
          <div class="model-icon-upload-fields"><label class="form-field"><span>或上传图片</span><input ref="iconFileInput" type="file" accept="image/png,image/jpeg" aria-label="选择供应商图标" @change="selectIconFile" /></label><button class="button secondary" type="button" :disabled="!iconFile || uploadingIcon" @click="uploadIcon">{{ uploadingIcon ? "正在上传…" : "上传图标" }}</button></div>
        </div>
        <p class="model-admin-help">支持 PNG、JPEG，不超过 1 MiB；上传图片会公开展示。也可以直接填入官方 HTTPS 图片地址。上传后请保存模型资料。</p>
        <label class="form-field"><span>公开简介</span><textarea v-model.trim="draft.summary" rows="3" required /></label>
      </section>

      <section class="content-panel">
        <div class="section-heading"><div><h2>规格与公开报价</h2><p>未核实的价格或规格留空；展示报价不代表最终结算价格。</p></div></div>
        <div class="two-column-form">
          <label class="form-field"><span>上下文</span><input v-model.trim="draft.context" /></label>
          <label class="form-field"><span>最大输入</span><input v-model.trim="draft.maxInput" /></label>
          <label class="form-field"><span>最大输出</span><input v-model.trim="draft.maxOutput" /></label>
          <label class="form-field"><span>报价单位（如 点/百万 tokens）</span><input v-model.trim="draft.priceUnit" /></label>
          <label class="form-field"><span>输入报价</span><input v-model.trim="draft.inputPrice" /></label>
          <label class="form-field"><span>输出报价</span><input v-model.trim="draft.outputPrice" /></label>
          <label class="form-field"><span>缓存报价</span><input v-model.trim="draft.cachePrice" /></label>
        </div>
      </section>

      <section class="content-panel">
        <div class="section-heading"><div><h2>发布与体验</h2><p>上架与体验分别控制；草稿不向 WWW 和 Hub 公开。</p></div></div>
        <div class="two-column-form">
          <label class="form-field"><span>WWW / Hub 状态</span><select v-model="draft.publicVisible" :disabled="isNew"><option :value="false">草稿，不公开</option><option :value="true" :disabled="!draft.publicVisible || gatewayLoading || !!gatewayError || !gatewayModels.includes(draft.id)">已公开（新上架请使用 MCP）</option></select></label>
          <label class="form-field"><span>Hub 在线体验</span><select v-model="draft.experienceMode" :disabled="isNew || !draft.publicVisible || gatewayLoading || !!gatewayError || !gatewayModels.includes(draft.id)"><option value="">关闭体验</option><option value="chat">开放文本对话体验（真实计费）</option></select></label>
        </div>
        <p class="model-admin-help">这里可保存草稿或将已公开模型下架；由模型更新专员处理公开和撤回。仅为支持 OpenAI Chat Completions 的已公开文本模型开启在线体验；每次调用使用组织真实 API 额度。</p>
        <p v-if="draft.id && !gatewayLoading && !gatewayError && !gatewayModels.includes(draft.id)" class="ops-note">该模型未出现在当前网关 Token 的模型列表；上架前请确认渠道、分组与计费配置。</p>
      </section>
      <div class="model-detail-actions"><button class="button secondary" type="button" @click="navigate('/ops/models')">返回列表</button><button class="button primary" type="submit" :disabled="saving || uploadingIcon || !canSave">{{ saving ? "正在保存…" : "保存模型资料" }}</button></div>
    </form>
    <p v-else-if="isDetail && loading">正在读取模型资料…</p>
    <section v-if="isDetail && !isNew && draft" class="content-panel model-gateway-panel">
      <div class="section-heading">
        <div><h2>网关路由与计费</h2><p>更新专员将校验当前网关修订，并在写入后回读实际配置。</p></div>
        <button class="button secondary" type="button" :disabled="gatewayConfigLoading || specialist.busy.value" @click="readGatewayConfig()">读取网关配置</button>
      </div>
      <template v-if="gatewayConfig">
        <div class="two-column-form">
          <label class="form-field"><span>专用内部渠道</span><select v-model="routeChannelId" @change="loadRouteForm">
            <option value="">选择渠道</option>
            <option v-for="channel in gatewayConfig.channels.filter(item => item.groups?.length === 1 && item.groups[0] === 'center-internal')" :key="channel.id" :value="channel.id">{{ channel.name }}</option>
          </select></label>
          <template v-if="routeForm">
            <label class="form-field"><span>渠道名称</span><input v-model.trim="routeForm.name" /></label>
            <label class="form-field"><span>上游模型 ID</span><input v-model.trim="routeForm.upstreamModelId" /></label>
            <label class="form-field"><span>权重</span><input v-model.number="routeForm.weight" type="number" min="1" max="100" /></label>
            <label class="form-field"><span>优先级</span><input v-model.number="routeForm.priority" type="number" min="0" max="100" /></label>
          </template>
        </div>
        <div v-if="routeForm" class="detail-command-actions">
          <button class="button secondary" type="button" :disabled="specialist.busy.value" @click="runGatewayUpdate('model.disable', { channelId: routeForm.channelId })">停用渠道</button>
          <button class="button primary" type="button" :disabled="specialist.busy.value" @click="runGatewayUpdate('model.channel', routeForm)">保存路由</button>
        </div>
        <div class="two-column-form">
          <label class="form-field"><span>计费模式</span><select v-model="billingMode"><option value="tiered_expr">阶梯表达式</option><option value="per_call">按次收费</option></select></label>
          <label v-if="billingMode === 'tiered_expr'" class="form-field"><span>计费表达式</span><input v-model.trim="billingExpr" /></label>
          <label v-else class="form-field"><span>每次费用（美元）</span><input v-model.number="priceUsd" type="number" min="0" step="any" /></label>
        </div>
        <div class="detail-command-actions"><button class="button primary" type="button" :disabled="specialist.busy.value || (billingMode === 'tiered_expr' ? !billingExpr : !(priceUsd > 0))" @click="saveBilling">保存计费</button></div>
      </template>
    </section>
    <McpTokensModal v-model="showMcpTokens" purpose="model_publish" @toast="(message) => emit('toast', message)" />
  </div>
</template>
