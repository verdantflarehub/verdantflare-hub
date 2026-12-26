// Shared labels for the skill publishing pages (/ops/skills and /ops/skills/<id>).

export const visibilityLabel = (value) => ({ draft: "草稿", listed: "已列出", hidden: "隐藏", paused: "已暂停" })[value] || value;

export const releaseStatusLabel = (value) => ({ candidate: "待发布", published: "已发布", withdrawn: "已撤回" })[value] || value;

export const kindLabel = (kind) => kind === "bundle" ? "能力组合" : "单技能";

export const skillVersionLabel = (ref) => ref?.packageVersion || (ref?.legacyReleaseId ? `发行批次 ${ref.legacyReleaseId}` : "未发布");
export const skillVersionKey = (ref) => ref?.packageVersion ? `version:${ref.packageVersion}` : ref?.legacyReleaseId ? `legacy:${ref.legacyReleaseId}` : "";

// A failed selected-version request must never fall back to an old successful
// release. Check complete server plans and use only the fixed per-package URLs.
export function skillPlanFiles(plan) {
  if (plan?.available !== true || !/^[a-f0-9]{64}$/.test(plan.closureSha256 || "") || !Array.isArray(plan.packages) || !plan.packages.length || plan.packages.length > 32) return [];
  const ids = new Set();
  const files = [];
  for (const pkg of plan.packages) {
    const ref = pkg.ref;
    if (!ref?.skillId || ids.has(ref.skillId) || Boolean(ref.packageVersion) === Boolean(ref.legacyReleaseId) || !/^[a-f0-9]{64}$/.test(ref.sha256 || "") || !Array.isArray(pkg.files)) return [];
    const names = new Set();
    let hasPackage = false;
    for (const file of pkg.files) {
      if (!file.name || names.has(file.name) || !/^[a-f0-9]{64}$/.test(file.sha256 || "") || !(file.size > 0)) return [];
      names.add(file.name);
      const path = pkg.fileUrls?.[file.name];
      if (typeof path !== "string" || !path.startsWith("/api/control/market/") || /[?#\\]/.test(path)) return [];
      let segments;
      try { segments = path.split("/").map(decodeURIComponent); } catch { return []; }
      const expected = ref.packageVersion
        ? ["", "api", "control", "market", "skills", ref.skillId, "versions", ref.packageVersion, "files", file.name]
        : ["", "api", "control", "market", "skill-releases", ref.legacyReleaseId, "files", file.name];
      if (JSON.stringify(segments) !== JSON.stringify(expected)) return [];
      if (file.kind === "package") {
        if (hasPackage || file.skillId !== ref.skillId || file.sha256 !== ref.sha256) return [];
        const requires = file.requires === undefined ? [] : file.requires;
        if (!Array.isArray(requires) || new Set(requires).size !== requires.length || requires.some((id) => !ids.has(id))) return [];
        hasPackage = true;
      }
      files.push({ ...file, ref, fixedUrl: path, key: `${ref.skillId}:${skillVersionKey(ref)}:${file.name}` });
    }
    if (!hasPackage || !names.has("Install.md") || !names.has("USER-SKILLS.md")) return [];
    ids.add(ref.skillId);
  }
  const last = plan.packages.at(-1).ref;
  if (plan.root && (last.skillId !== plan.root.skillId || last.packageVersion !== plan.root.packageVersion || last.legacyReleaseId !== plan.root.legacyReleaseId || last.sha256 !== plan.root.sha256)) return [];
  return files;
}

// Versions and plans are separate reads. Do not present a stale pointer or a
// withdrawn selection if publication changed between the two responses.
export function matchesSkillVersion(plan, list, selection) {
  const root = plan.root;
  if (!root || list?.versioningState !== "active" || list.pointer?.skillId !== root.skillId) return false;
  const matches = (ref) => ref?.skillId === root.skillId && skillVersionKey(ref) === skillVersionKey(root) && ref.sha256 === root.sha256;
  if (!skillVersionKey(selection) && (list.pointer.revision !== plan.revision || !matches(list.pointer.current))) return false;
  return list.items.some((item) => matches(item.ref) && item.status === "published"
    && (root.legacyReleaseId || item.closureSha256 === plan.closureSha256));
}

// Control hashes the ordered Go []SkillVersionRef, omitting unused version fields.
export async function checkedSkillPlan(plan, id, kind, selection = {}) {
  if (plan?.versioningState !== "active" || typeof plan.available !== "boolean") throw new Error("invalid version contract");
  if (!plan.available) return plan;
  if (!skillPlanFiles(plan).length) throw new Error("invalid fixed plan");
  const selected = skillVersionKey(selection);
  if (kind === "bundle") {
    if (plan.root || selected) throw new Error("invalid bundle selection");
  } else if (kind !== "skill" || plan.root?.skillId !== id || (selected && skillVersionKey(plan.root) !== selected)) {
    throw new Error("wrong skill version");
  }
  const refs = plan.packages.map(({ ref }) => ({
    skillId: ref.skillId,
    ...(ref.packageVersion ? { packageVersion: ref.packageVersion } : { legacyReleaseId: ref.legacyReleaseId }),
    sha256: ref.sha256,
  }));
  const bytes = new TextEncoder().encode(JSON.stringify(refs));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  if (Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("") !== plan.closureSha256) {
    throw new Error("skill dependency digest mismatch");
  }
  return plan;
}

export const sourceLabel = (release) => release?.source
  ? `技能仓库 · ${release.source.commit.slice(0, 7)}${release.authentication === "unsigned" ? " · 未签名" : ""}`
  : "无来源回执";

const pad = (value) => String(value).padStart(2, "0");
export const formatTime = (value) => {
  if (!value) return "—";
  const date = new Date(value);
  // Seeded records carry Go's zero time (year 1); treat it as unknown.
  if (Number.isNaN(date.getTime()) || date.getFullYear() < 2000) return "—";
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

export const formatSize = (bytes) => {
  if (!bytes) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MiB`;
};

// A partial closure must never advertise an entry as downloadable. Both the
// market and operator view use this dependency-first, fail-closed projection.
export const packagesFor = (release, entry) => {
  if (!release || !entry) return [];
  const ids = entry.kind === "bundle" ? (entry.previewSkillIds || []) : [entry.entryId];
  if (!ids.length) return [];
  const packages = new Map();
  for (const file of release.files || []) {
    if (file.kind !== "package") continue;
    if (!file.skillId || packages.has(file.skillId)) return [];
    packages.set(file.skillId, file);
  }
  const visiting = new Set();
  const visited = new Set();
  const result = [];
  const visit = (id) => {
    if (visited.has(id)) return true;
    const file = packages.get(id);
    if (!file || visiting.has(id)) return false;
    visiting.add(id);
    for (const dependency of file.requires || []) {
      if (!visit(dependency)) return false;
    }
    visiting.delete(id);
    visited.add(id);
    result.push(file);
    return true;
  };
  return ids.every(visit) ? result : [];
};

// Only fixed, actually present same-release documents get download links.
export const releaseDocuments = (release) => [
  ["Install.md", "guide", "安装指南"],
  ["USER-SKILLS.md", "guide", "技能清单"],
  ["release-manifest.json", "manifest", "发行清单"],
].flatMap(([name, kind, label]) => {
  const file = release?.files?.find((item) => item.name === name && item.kind === kind);
  return file ? [{ ...file, label }] : [];
});

// Fields required before a record can be listed in the skill market.
export const listingMissing = (draft) => [
  ["名称", draft?.name], ["简介", draft?.summary], ["说明", draft?.description], ["分类", draft?.category],
].filter(([, value]) => !String(value || "").trim()).map(([label]) => label);
