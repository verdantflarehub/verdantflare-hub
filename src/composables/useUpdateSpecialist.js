import { inject, onMounted, ref } from "vue";
import { controlApi, controlBase } from "../api/control";

export const updateSpecialistScope = Symbol("updateSpecialistScope");
const requestIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const taskIdPattern = /^cupt_[a-f0-9]{32}$/;
const taskStages = new Set(["baseline", "candidate", "ready", "applied", "verified", "aborted"]);

export function useUpdateSpecialist(kind, refresh) {
  const scope = inject(updateSpecialistScope, null)?.value;
  const storageKey = scope ? `vf.update-specialist:${JSON.stringify([controlBase, ...scope, kind])}` : null;
  const task = ref(null);
  const busy = ref(false);
  const failure = ref("");
  const retryable = ref(false);
  let pending;
  let firstInput;
  let missing = false;

  function remember(request) {
    pending = request;
    if (!storageKey) return;
    try {
      if (request) sessionStorage.setItem(storageKey, JSON.stringify(request));
      else sessionStorage.removeItem(storageKey);
    } catch {
      // The in-page recovery still works if session storage is unavailable.
    }
  }

  function clear() {
    remember(undefined);
    firstInput = undefined;
    missing = false;
  }

  function markFailure(error) {
    failure.value = error.message;
    if (error.code === "update_task_aborted" || error.stage === "aborted") {
      task.value = { ...task.value, ...(taskIdPattern.test(error.taskId) ? { taskId: error.taskId } : {}), stage: "aborted" };
      clear();
      retryable.value = false;
      return;
    }
    const reportedTask = taskIdPattern.test(error.taskId);
    if (reportedTask) task.value = { taskId: error.taskId, stage: error.stage };
    retryable.value = !error.status || error.status >= 500 || [408, 429].includes(error.status)
      || error.code === "update_request_conflict" || reportedTask;
  }

  async function lookup() {
    const result = await controlApi.findUpdateSpecialist(kind, pending.requestId).catch(error => {
      if (error.code === "update_task_not_found") return undefined;
      throw error;
    });
    if (result === null) throw new Error("请重新登录后回读原任务");
    if (result !== undefined && (!taskIdPattern.test(result?.taskId) || !taskStages.has(result?.stage))) {
      throw new Error("无法核对 Control 更新任务");
    }
    missing = result === undefined;
    if (missing) {
      failure.value = "尚未查到原任务。可以再次回读，或在本页重填原操作并沿用请求 ID。";
      retryable.value = true;
    } else {
      task.value = result;
      if (result.stage === "aborted") {
        clear(); failure.value = "原技能任务已由运维作废，不再执行。请重新回读资料后发起新请求。"; retryable.value = false;
        return result;
      }
      failure.value = "";
      retryable.value = result.stage !== "verified";
      if (!retryable.value) clear();
    }
    return result;
  }

  onMounted(async () => {
    if (!storageKey) return;
    let stored;
    try {
      stored = JSON.parse(sessionStorage.getItem(storageKey));
    } catch {
      return;
    }
    if (!requestIdPattern.test(stored?.requestId) || typeof stored.operation !== "string" || typeof stored.objectId !== "string") return;
    pending = stored;
    busy.value = true;
    try {
      if ((await lookup())?.stage === "verified") await refresh();
    } catch (error) {
      markFailure(error);
    } finally {
      busy.value = false;
    }
  });

  async function send(input, taskId) {
    failure.value = "";
    retryable.value = false;
    try {
      const result = taskId
        ? await controlApi.resumeUpdateSpecialist(kind, taskId)
        : await controlApi.runUpdateSpecialist(kind, input);
      if (!result || result.stage !== "verified") throw new Error("更新尚未完成验证，请回读任务");
      task.value = result;
      clear();
      return result.result;
    } catch (error) {
      markFailure(error);
      if (error.code === "update_request_conflict") {
        try {
          await lookup();
        } catch (lookupError) {
          markFailure(lookupError);
        }
        failure.value = error.message;
      } else if (!retryable.value && [400, 403, 404, 422].includes(error.status) && !task.value?.taskId) {
        clear();
      }
      throw error;
    }
  }

  // Select legacy mode only from an explicit pre-cutover status, never after a failed write.
  const isEnforced = async () => {
    try {
      const state = await controlApi.updateSpecialistStatus();
      if (typeof state?.enforced !== "boolean") throw new Error("无法核对 Control 更新模式");
      return state.enforced;
    } catch (error) {
      if (error.status === 404) return false;
      throw error;
    }
  };

  const run = async (operation, objectId, candidate, legacy) => {
    if (busy.value) throw new Error("请等待原任务回读完成");
    busy.value = true;
    try {
      if (pending) {
        if (pending.operation !== operation || pending.objectId !== objectId) throw new Error("请先恢复本页原任务");
        if (firstInput && JSON.stringify(firstInput.candidate) !== JSON.stringify(candidate)) throw new Error("请先恢复本页原任务");
        if (!firstInput && task.value?.taskId) throw new Error("请使用恢复原任务继续更新");
        if (task.value?.taskId) return await send(undefined, task.value.taskId);
        if (!missing && !firstInput) {
          const original = await lookup();
          if (original?.stage === "verified") throw new Error("原任务已验证，请回读页面资料");
          if (original?.taskId) throw new Error("请使用恢复原任务继续更新");
        }
      } else {
        if (!(await isEnforced())) {
          if (legacy) return await legacy();
          throw new Error("当前环境尚未启用更新专员");
        }
        task.value = null;
        remember({ requestId: crypto.randomUUID(), operation, objectId });
      }
      firstInput ||= { ...pending, candidate };
      return await send(firstInput);
    } finally {
      busy.value = false;
    }
  };

  const resume = async () => {
    if (!pending || busy.value) return;
    busy.value = true;
    try {
      const original = task.value?.taskId ? task.value : await lookup();
      if (original?.stage === "aborted") return;
      if (original?.stage === "verified") await refresh();
      else if (original?.taskId || firstInput) {
        await send(firstInput, original?.taskId);
        await refresh();
      }
    } catch (error) {
      markFailure(error);
    } finally {
      busy.value = false;
    }
  };

  return { run, resume, isEnforced, task, busy, failure, retryable };
}
