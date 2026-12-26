import { skillPlanFiles, skillVersionLabel } from "./skillOps.js";

export const skillHosts = [
  { id: "workbuddy", label: "WorkBuddy", root: "~/.workbuddy/skills/" },
  { id: "codex", label: "Codex", root: "~/.agents/skills/" },
  { id: "claude", label: "Claude Code", root: "~/.claude/skills/" },
  { id: "antigravity", label: "Antigravity", root: "~/.gemini/config/skills/" },
];

export function buildSkillInstallPrompt(host, releaseId, files) {
  if (!releaseId || !files.length
    || files.some((file) => !file.skillId || !file.name || !/^[a-f0-9]{64}$/.test(file.sha256 || ""))) return "";

  const packages = files.map((file) => {
    const version = file.version && file.version !== releaseId ? ` @ ${file.version}` : "";
    return `- ${file.skillId}${version}：${file.name}，SHA-256 ${file.sha256}`;
  });
  return [
    `请在这台电脑为 ${host.label} 安装或更新以下 VerdantFlare 技能。发行批次：${releaseId}。`,
    ...packages,
    "",
    `使用我已从 Hub 下载的 ZIP。缺包或 SHA-256 不一致时停下来并告知具体文件。确认 ${host.label} 实际使用的个人技能目录，默认是 ${host.root}（~ 是我的用户主目录）。`,
    "先在临时目录安全解压并核对技能 ID、依赖和目录结构。拒绝越界路径、符号链接和缺失的 SKILL.md。确认每个技能文件夹内直接包含 SKILL.md，并保留包内相对路径。",
    `只替换列出的技能。同名目录如有本地修改，先保留并说明差异。每次更新创建唯一备份目录 ~/.vf-skill-backups/${host.id}/<技能 ID>/<UTC 时间戳>-<唯一后缀>/，确认它在客户端所有技能发现根之外，并记录原目录与备份路径；验证失败时恢复本次备份。请勿运行包内脚本或修改现有 MCP、密钥和其他技能。`,
    "完成后报告实际安装路径及版本，指导我在新对话里确认技能已加载。",
  ].join("\n");
}

export function buildSkillPlanPrompt(host, plan) {
  const files = skillPlanFiles(plan);
  if (!host?.id || !files.length) return "";
  const lines = [
    `请在本机为 ${host.label} 安装或更新以下 VerdantFlare 固定技能，按依赖先于使用者的顺序执行。`,
    `安装计划闭包 SHA-256：${plan.closureSha256}。版本引用不使用 latest 或当前指针替代。`,
  ];
  for (const pkg of plan.packages) {
    lines.push(`\n${pkg.ref.skillId} · ${skillVersionLabel(pkg.ref)} · 包 SHA-256 ${pkg.ref.sha256}`);
    for (const file of files.filter((item) => item.ref.skillId === pkg.ref.skillId)) {
      lines.push(`- ${file.name} · SHA-256 ${file.sha256} · Hub 固定地址 ${file.fixedUrl}`);
    }
  }
  lines.push("", `使用我已从 Hub 下载的 ZIP 和每包同版指南；缺包、无权、撤回或摘要不符立即停止，不换版本或绕过会话下载。确认 ${host.label} 实际的个人技能目录，默认 ${host.root}。`,
    "先在临时目录校验 SHA-256，再安全解压；拒绝路径越界、符号链接、特殊文件以及缺少直接 SKILL.md 的目录。保留相对引用和固定依赖。",
    "替换任何目录前，核对本次全部安装计划和本机将保留的技能对共享依赖的要求。同一技能 ID 的固定版本及包 SHA-256 必须一致。冲突或无法核实时停止，列出受影响的技能和各自要求，不自动升级或降级共享依赖。",
    `只替换计划中的精确技能 ID，不使用通配符删除。备份位置 ~/.vf-skill-backups/${host.id}/<技能 ID>/<UTC 时间戳>-<唯一后缀>/；执行前确认该位置在所有技能发现根之外，记录目标和本次唯一备份。已有本地修改先保留并报告差异。替换或验证失败时恢复本次备份。`,
    "不要执行包内脚本，不改 MCP、密钥或其他技能。完成后报告实际路径和固定版本，在客户端新对话中检查发现；未实测加载时不报告已加载。");
  return lines.join("\n");
}
