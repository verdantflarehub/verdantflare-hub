<script setup>
defineProps({ task: Object, busy: Boolean, failure: String, retryable: Boolean });
defineEmits(["resume"]);
const stages = { baseline: "已登记基线", candidate: "候选已固定", ready: "准入已通过", applied: "已执行，等待回读", verified: "已验证", aborted: "原技能任务已作废" };
</script>

<template>
  <div v-if="busy || task || failure" class="ops-note" :role="failure ? 'alert' : 'status'">
    <div>
      <strong>{{ busy ? "更新专员正在校验并执行" : stages[task?.stage] || "更新专员" }}</strong>
      <p v-if="task?.taskId">任务 <code>{{ task.taskId }}</code></p>
      <p v-if="failure">{{ failure }}</p>
    </div>
    <button v-if="retryable && !busy" class="button secondary" type="button" @click="$emit('resume')">恢复原任务</button>
  </div>
</template>
