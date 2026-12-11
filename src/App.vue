<script setup>
import { computed, provide, ref, watch } from "vue";
import { updateSpecialistScope } from "./composables/useUpdateSpecialist";
import { controlApi, getCenterContext } from "./api/control";
import { canPublish } from "./utils/publishingPermissions";
import AppIcon from "./components/AppIcon.vue";
import SideNav from "./components/SideNav.vue";
import { currentPath, currentSearch, navigate, replace } from "./router";
import ApiView from "./views/ApiView.vue";
import ExperienceView from "./views/ExperienceView.vue";
import GuestHubView from "./views/GuestHubView.vue";
import MarketView from "./views/MarketView.vue";
import SkillMarketView from "./views/SkillMarketView.vue";
import AssetPublishingView from "./views/AssetPublishingView.vue";
import McpManagementView from "./views/McpManagementView.vue";
import SkillCatalogAdminView from "./views/SkillCatalogAdminView.vue";
import SkillDetailView from "./views/SkillDetailView.vue";
import StylesView from "./views/StylesView.vue";
import CreativeResourcesView from "./views/CreativeResourcesView.vue";
import NotFoundView from "./views/NotFoundView.vue";
import OrganizationDetailView from "./views/OrganizationDetailView.vue";
import OperationsView from "./views/OperationsView.vue";
import ModelCatalogAdminView from "./views/ModelCatalogAdminView.vue";
import OverviewView from "./views/OverviewView.vue";
import ReleaseDetailView from "./views/ReleaseDetailView.vue";
import SessionDetailView from "./views/SessionDetailView.vue";
import SettingsView from "./views/SettingsView.vue";
import SurveyView from "./views/SurveyView.vue";
import SurveyAdminView from "./views/SurveyAdminView.vue";
import SurveyListView from "./views/SurveyListView.vue";
import { surveyListPath } from "./api/survey";
import { theme, toggleTheme } from "./theme";
import { loginUrl } from "./config/site";
import AgentHandoffView from "./views/AgentHandoffView.vue";

const logoutUrl = new URL("/logout", loginUrl).toString();

const context = ref(null);
const loading = ref(true);
const error = ref("");
const guestMode = ref(false);
const toast = ref("");
let toastTimer;

const activeOrganization = computed(() => {
  if (!context.value) return null;
  return context.value.organizations.find((org) => org.organizationId === context.value.activeOrganizationId) || context.value.organizations[0];
});
provide(updateSpecialistScope, computed(() => {
  const user = context.value?.loginSubject || context.value?.centerUserId;
  const organization = activeOrganization.value?.organizationId;
  return user && organization ? [user, organization, currentPath.value] : null;
}));

const canManageApps = computed(() => canPublish(activeOrganization.value, "app_publish"));
const canManageModels = computed(() => canPublish(activeOrganization.value, "model_publish"));
const canManageOrganizations = computed(() => activeOrganization.value?.roles?.includes("customer_success_admin") || false);
const canManageAssets = computed(() => canPublish(activeOrganization.value, "asset_publish"));
const canManageSkills = computed(() => canPublish(activeOrganization.value, "skill_publish"));
watch([currentPath, canManageApps, canManageModels, canManageSkills, canManageAssets], ([path, ...grants]) => {
  if (path === "/settings/mcp-tokens" && grants.some(Boolean)) replace("/ops/mcp");
}, { immediate: true });
const publicSurveyId = computed(() => /^\/surveys\/(yunnan-202610|survey-[0-9a-f]{32})$/.exec(currentPath.value)?.[1] || "");
const publicSurvey = computed(() => Boolean(publicSurveyId.value));
const agentHandoffPage = computed(() => currentPath.value === "/agent-handoff");

const route = computed(() => {
  const path = currentPath.value;
  if (canManageOrganizations.value && activeOrganization.value?.organizationId === "org_verdantflare") {
    if (path === surveyListPath) return { component: SurveyListView, area: "operations" };
    if (/^\/ops\/surveys\/(yunnan-202610|survey-[0-9a-f]{32})$/.test(path)) return { component: SurveyAdminView, area: "operations" };
  }
  if (path === "/") return { component: OverviewView, area: "overview" };
  if (path === "/market" || path.startsWith("/market/apps/")) return { component: MarketView, area: "market" };
  if (path === "/skills" || path.startsWith("/skills/")) return { component: SkillMarketView, area: "market" };
  if (path === "/prompts/styles" || path.startsWith("/prompts/styles/")) return { component: StylesView, area: "resources" };
  if (
    path === "/prompts/images" ||
    path.startsWith("/prompts/images/") ||
    path === "/prompts/videos" ||
    path.startsWith("/prompts/videos/") ||
    path === "/prompts/knowledge" ||
    path.startsWith("/prompts/knowledge/") ||
    path === "/resources" ||
    path.startsWith("/resources/")
  ) {
    return { component: CreativeResourcesView, area: "resources" };
  }
  if (path.startsWith("/experience/sessions/")) return { component: SessionDetailView, area: "experience" };
  if (path === "/experience") return { component: ExperienceView, area: "experience" };
  if ((path === "/ops/models" || path.startsWith("/ops/models/")) && canManageModels.value) return { component: ModelCatalogAdminView, area: "operations" };
  if (path === "/ops/assets" && canManageAssets.value) return { component: AssetPublishingView, area: "operations" };
  if (path === "/ops/mcp" && (canManageApps.value || canManageModels.value || canManageSkills.value || canManageAssets.value)) return { component: McpManagementView, area: "operations" };
  if (path === "/ops/skills" && canManageSkills.value) return { component: SkillCatalogAdminView, area: "operations" };
  if (path.startsWith("/ops/skills/") && canManageSkills.value) return { component: SkillDetailView, area: "operations" };
  if (path.startsWith("/api/")) return { component: ApiView, area: "api" };
  if (path.startsWith("/settings/")) return { component: SettingsView, area: "settings" };
  if (path.startsWith("/ops/apps/") && path.endsWith("/releases") && canManageApps.value) return { component: ReleaseDetailView, area: "operations" };
  if (path.startsWith("/ops/organizations/") && canManageOrganizations.value) return { component: OrganizationDetailView, area: "operations" };
  if (path === "/ops/apps" && canManageApps.value) return { component: OperationsView, area: "operations" };
  if (path === "/ops/organizations" && canManageOrganizations.value) return { component: OperationsView, area: "operations" };
  return { component: NotFoundView, area: "not-found" };
});

const loadContext = async () => {
  context.value = null;
  loading.value = true;
  error.value = "";
  guestMode.value = false;
  try {
    context.value = await getCenterContext();
  } catch (cause) {
    if (cause?.status === 403 && cause?.code === "center_user_not_found") {
      guestMode.value = true;
    } else {
      error.value = cause instanceof Error ? cause.message : "Center Context 加载失败";
    }
  } finally {
    loading.value = context.value === null && !error.value && !guestMode.value;
  }
};

const refreshContext = async () => {
  try {
    context.value = await getCenterContext();
  } catch (cause) {
    showToast(cause instanceof Error ? cause.message : "组织上下文刷新失败");
  }
};

const changeOrganization = async (organizationId, stayOnPage = false) => {
  try {
    context.value = await controlApi.setActiveOrganization(organizationId);
    showToast("组织已切换，目录与权限已刷新");
    if (!stayOnPage) navigate("/");
  } catch {
    showToast("组织切换失败，请稍后重试");
  }
};

const showToast = (message) => {
  toast.value = message;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (toast.value = ""), 2600);
};

watch([publicSurvey, agentHandoffPage], ([isPublic, isHandoff]) => { if (!isPublic && !isHandoff) loadContext(); }, { immediate: true });
</script>

<template>
  <button
    class="hub-theme-toggle"
    type="button"
    :aria-label="theme === 'dark' ? '切换到浅色模式' : '切换到深色模式'"
    :title="theme === 'dark' ? '浅色模式' : '深色模式'"
    :aria-pressed="theme === 'light'"
    @click="toggleTheme"
  >
    <svg v-if="theme === 'dark'" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42" /></svg>
    <svg v-else aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20.98 13.1A9 9 0 0 1 10.9 3.02 9 9 0 1 0 20.98 13.1Z" /></svg>
    <span>{{ theme === 'dark' ? '浅色' : '深色' }}</span>
  </button>
  <SurveyView v-if="publicSurvey" :key="publicSurveyId" :survey-id="publicSurveyId" />
  <AgentHandoffView v-else-if="agentHandoffPage" />
  <div v-else-if="loading" class="context-state loading-state">
    <img src="/brand/verdantflare-logo.png" alt="VerdantFlare" />
    <div class="loading-ring" />
    <strong>正在建立安全会话</strong>
    <span>验证登录状态并加载组织权益…</span>
  </div>

  <div v-else-if="error" class="context-state error-state">
    <div class="state-icon"><AppIcon name="warning" :size="28" /></div>
    <h1>暂时无法进入 Hub</h1>
    <p>我们没有取得最新的 Center Context，因此不会使用旧权限开放业务操作。</p>
    <div class="state-detail"><span>服务状态</span><strong>{{ error }}</strong></div>
    <div class="state-actions">
      <button class="button primary" @click="loadContext">重新尝试</button>
      <a class="button secondary" :href="logoutUrl">退出登录</a>
    </div>
  </div>

  <GuestHubView v-else-if="guestMode || !activeOrganization" :path="currentPath" :logout-url="logoutUrl" @retry-context="loadContext" />

  <div v-else class="hub-shell">
    <SideNav
      :can-manage-apps="canManageApps"
      :can-manage-models="canManageModels"
      :can-manage-skills="canManageSkills"
      :can-manage-assets="canManageAssets"
      :can-manage-organizations="canManageOrganizations"
      :context="context"
      :active-organization="activeOrganization"
      @organization-change="changeOrganization"
    />
    <main class="hub-main">
      <Transition name="view" mode="out-in">
        <component
          :is="route.component"
          :key="`${activeOrganization.organizationId}:${currentPath}${currentSearch}`"
          :path="currentPath"
          :query="currentSearch"
          :organization="activeOrganization"
          :organizations="context.organizations"
          :internal="canManageApps || canManageOrganizations || canManageSkills || canManageAssets"
          @toast="showToast"
          @context-change="refreshContext"
          @switch-organization="(id) => changeOrganization(id, true)"
        />
      </Transition>
    </main>
  </div>

  <Transition name="toast">
    <div v-if="toast" class="toast-message" role="status" aria-live="polite" aria-atomic="true">{{ toast }}</div>
  </Transition>
</template>
