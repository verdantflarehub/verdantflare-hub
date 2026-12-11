<script setup>
import { computed, onMounted, ref } from "vue";
import { controlApi } from "../api/control";
import { canPublish, permissions } from "../utils/publishingPermissions";
import AppIcon from "../components/AppIcon.vue";
import { useModal } from "../composables/useModal";

const props = defineProps({ organization: { type: Object, required: true } });
const emit = defineEmits(["toast"]);
const endpoint = window.location.origin + "/mcp";
const available = computed(() => permissions.filter(([scope]) => canPublish(props.organization, scope)));
const tokens = ref([]);
const error = ref("");
const formError = ref("");
const loading = ref(true);
const busy = ref(false);
const open = ref(false);
const editing = ref(null);
const draft = ref({ scopes: [] });
const issued = ref("");
const { dialogRef, closeModal } = useModal(open, busy);
function localDate(value) {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
async function load() {
  loading.value = true;
  error.value = "";
  try { tokens.value = await controlApi.listMcpTokens("all"); }
  catch (cause) { error.value = cause.message; }
  finally { loading.value = false; }
}
function edit(token = null) {
  editing.value = token;
  const allowed = available.value.map(([scope]) => scope);
  draft.value = {
    name: token?.name || "",
    assetUploadLimitMiB: token?.assetUploadLimitMiB || 32,
    scopes: (token?.scopes || []).filter(scope => allowed.includes(scope)),
    expires: token ? (token.expiresAt ? localDate(token.expiresAt) : "") : localDate(Date.now() + 30 * 86400000),
  };
  formError.value = "";
  issued.value = "";
  open.value = true;
}
async function save() {
  if (busy.value) return;
  busy.value = true;
  formError.value = "";
  try {
    const payload = { name: draft.value.name.trim(), scopes: draft.value.scopes };
    if (payload.scopes.includes("asset_publish")) payload.assetUploadLimitMiB = draft.value.assetUploadLimitMiB;
    const originalExpiry = editing.value?.expiresAt ? localDate(editing.value.expiresAt) : "";
    if (draft.value.expires !== originalExpiry) {
      payload.expiresAt = new Date(draft.value.expires).toISOString();
    }
    if (editing.value) {
      await controlApi.updateMcpToken(editing.value.id, { ...payload, expectedRevision: editing.value.revision });
      open.value = false;
    } else {
      const created = await controlApi.createMcpToken(payload);
      issued.value = created.secret;
    }
    await load();
  } catch (cause) {
    formError.value = cause.message;
    await load();
  } finally { busy.value = false; }
}
async function copy(value) {
  try { await navigator.clipboard.writeText(value); emit("toast", "已复制"); }
  catch { emit("toast", "浏览器未允许复制"); }
}
async function rowAction(token, action) {
  if (busy.value) return;
  if (action === "revoke" && !window.confirm("确认吊销「" + token.name + "」？")) return;
  busy.value = true;
  error.value = "";
  try {
    if (action === "copy") await copy((await controlApi.revealMcpToken(token.id)).secret);
    else { await controlApi.revokeMcpToken(token.id); await load(); }
  } catch (cause) { error.value = cause.message; }
  finally { busy.value = false; }
}
onMounted(load);
</script>

<template>
  <div class="mcp-page">
    <header class="page-heading"><div><p class="eyebrow">内部运营</p><h1>MCP 管理</h1></div></header>
    <section class="content-panel">
      <h2>MCP 服务地址</h2><p>在 MCP 客户端填写此地址，使用个人 Token 进行 Bearer 认证。</p>
      <code>{{ endpoint }}</code> <button class="button secondary" @click="copy(endpoint)">复制地址</button>
    </section>
    <section class="content-panel">
      <div class="section-heading"><h2>Token 列表</h2><button class="button primary" :disabled="busy || !available.length" @click="edit()">新建 Token</button></div>
      <p v-if="error" role="alert">{{ error }} <button @click="load">刷新列表</button></p>
      <div class="table-scroll"><table><thead><tr><th>名称</th><th>密钥</th><th>授权权限</th><th>到期时间</th><th>状态</th><th>操作</th></tr></thead>
        <tbody><tr v-for="token in tokens" :key="token.id">
          <td>{{ token.name }}</td><td><code>{{ token.prefix }}</code><button class="icon-button" aria-label="复制密钥" :title="token.canCopy ? '复制密钥' : '密钥不可复制'" :disabled="busy || !token.canCopy" @click="rowAction(token, 'copy')"><AppIcon name="copy" /></button></td>
          <td>{{ permissions.filter(([id]) => token.scopes.includes(id)).map(([,label]) => label).join('、') }}<small v-if="token.scopes.includes('asset_publish')"> · {{ token.assetUploadLimitMiB || 32 }} MiB/文件</small></td>
          <td>{{ token.expiresAt ? new Date(token.expiresAt).toLocaleString() : '永久有效' }}</td><td>{{ token.status }}</td>
          <td><button class="icon-button" title="编辑" aria-label="编辑 Token" :disabled="busy || token.status === '已吊销'" @click="edit(token)"><AppIcon name="editToken" /></button><button class="icon-button" title="吊销" aria-label="吊销 Token" :disabled="busy || token.status === '已吊销'" @click="rowAction(token, 'revoke')"><AppIcon name="revokeToken" /></button></td>
        </tr></tbody></table></div><p v-if="loading">正在加载…</p><p v-else-if="!tokens.length && !error">暂无 Token</p>
    </section>
    <dialog ref="dialogRef" aria-labelledby="mcp-dialog-title" @cancel.prevent="closeModal" @close="issued = ''">
      <h2 id="mcp-dialog-title">{{ issued ? 'Token 已创建' : editing ? '编辑 Token' : '新建 Token' }}</h2>
      <div v-if="issued"><code>{{ issued }}</code><footer><button class="button secondary" @click="copy(issued)">复制</button><button class="button primary" :disabled="busy" @click="closeModal">完成</button></footer></div>
      <form v-else @submit.prevent="save"><label>名称<input v-model.trim="draft.name" required minlength="2" maxlength="50" /></label>
        <fieldset><legend>授权权限（可多选）</legend><label v-for="[id,label] in available" :key="id"><input v-model="draft.scopes" type="checkbox" :value="id" /> {{ label }} <code>{{ id }}</code></label></fieldset>
        <label v-if="draft.scopes.includes('asset_publish')">单文件上传上限（MiB）<input v-model.number="draft.assetUploadLimitMiB" type="number" min="1" max="32" step="1" required /><small>系统上限 32 MiB</small></label>
        <label>到期时间<input v-model="draft.expires" type="datetime-local" :required="!editing || Boolean(editing.expiresAt)" /><small v-if="editing && !editing.expiresAt">留空保留永久有效</small></label><p v-if="formError" role="alert">{{ formError }}</p>
        <footer><button type="button" class="button secondary" :disabled="busy" @click="closeModal">取消</button><button class="button primary" :disabled="busy || !draft.scopes?.length">保存</button></footer>
      </form>
    </dialog>
  </div>
</template>

<style scoped>
.mcp-page{display:grid;gap:1rem}.table-scroll{overflow-x:auto}table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:.7rem;white-space:nowrap;border-bottom:1px solid var(--border,#dde4e0)}dialog{width:min(30rem,94vw);border:1px solid var(--border,#ccd7d1);border-radius:.75rem;padding:1.5rem}dialog::backdrop{background:#102b2366}dialog code{overflow-wrap:anywhere}form,fieldset{display:grid;gap:.75rem}form>label{display:grid;gap:.25rem}footer{display:flex;justify-content:flex-end;gap:.5rem;margin-top:1rem}
</style>
