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
    "只替换列出的技能。同名目录如有本地修改，先保留并说明差异。更新前把原目录备份到技能发现范围外，验证失败时恢复。请勿运行包内脚本或修改现有 MCP、密钥和其他技能。",
    "完成后报告实际安装路径及版本，指导我在新对话里确认技能已加载。",
  ].join("\n");
}
