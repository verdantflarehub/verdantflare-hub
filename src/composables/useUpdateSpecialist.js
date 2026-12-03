import { ref } from "vue";
import { controlApi } from "../api/control";

export function useUpdateSpecialist(kind) {
  const task = ref(null);
  const busy = ref(false);
  const failure = ref("");
  const retryable = ref(false);
  let pending;

  async function send(input, taskId = "") {
    busy.value = true;
    failure.value = "";
    retryable.value = false;
    try {
      const result = taskId
        ? await controlApi.resumeUpdateSpecialist(kind, taskId)
        : await controlApi.runUpdateSpecialist(kind, input);
      if (!result || result.stage !== "verified") throw new Error("更新尚未完成验证，请回读任务");
      task.value = result;
      pending = undefined;
      return result.result;
    } catch (error) {
      failure.value = error.message;
      retryable.value = !error.status || [429, 502, 503, 504].includes(error.status);
      if (error.taskId) task.value = { taskId: error.taskId, stage: error.stage };
      if (!retryable.value) pending = undefined;
      throw error;
    } finally {
      busy.value = false;
    }
  }

  // Discover rollout state before the first write. An action response is never
  // used to choose the old writer, including a timeout or a policy rejection.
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
    const key = JSON.stringify({ operation, objectId, candidate });
    if (pending?.key === key) return send(pending.input, task.value?.taskId);
    if (!(await isEnforced())) {
      if (legacy) return legacy();
      throw new Error("当前环境尚未启用更新专员");
    }
    const input = { requestId: crypto.randomUUID(), operation, objectId, candidate };
    pending = { key, input };
    task.value = null;
    return send(input);
  };

  const resume = async (refresh) => {
    if (!pending || busy.value) return;
    try {
      await send(pending.input, task.value?.taskId);
      await refresh();
    } catch {
      // The original task information and error remain available.
    }
  };

  return { run, resume, isEnforced, task, busy, failure, retryable };
}
