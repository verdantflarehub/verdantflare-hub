<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { controlApi } from "../api/control";
import { navigate } from "../router";

const props = defineProps({ path: { type: String, required: true } });
const emit = defineEmits(["toast"]);

const items = ref([]);
const detail = ref(null);
const activeItemIdx = ref(0);
const loading = ref(true);
const refreshing = ref(false);
const error = ref("");
const search = ref("");
const subjectFilter = ref("all");
const layoutFilter = ref("all");
const verifyFilter = ref("all");
const withdrawing = ref(false);
const savingMeta = ref(false);
const editingPrompt = ref(false);
const promptDraft = ref("");

const LIST_CACHE_PREFIX = "vf_creative_list_v1:";
const BATCH_SIZE = 24;
const visibleCount = ref(BATCH_SIZE);
const loadMoreSentinel = ref(null);
let loadMoreObserver = null;

const getMasonryColCount = () => {
  if (typeof window === "undefined") return 4;
  const w = window.innerWidth;
  if (w <= 560) return 1;
  if (w <= 900) return 2;
  if (w <= 1360) return 3;
  if (w >= 2400) return 6;
  if (w >= 1880) return 5;
  return 4;
};

const masonryColCount = ref(getMasonryColCount());
const onWindowResize = () => {
  const next = getMasonryColCount();
  if (next !== masonryColCount.value) {
    masonryColCount.value = next;
  }
};

const readCachedList = (mt) => {
  try {
    const raw = window.localStorage.getItem(`${LIST_CACHE_PREFIX}${mt}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed?.items)) return parsed.items;
  } catch {
    // ignore storage errors
  }
  return null;
};

const writeCachedList = (mt, list) => {
  try {
    window.localStorage.setItem(
      `${LIST_CACHE_PREFIX}${mt}`,
      JSON.stringify({ ts: Date.now(), items: Array.isArray(list) ? list : [] }),
    );
  } catch {
    // ignore quota/private-mode errors
  }
};

const originLabels = {
  station_generated: "VF Station 实跑",
  author_original: "原作者原素材",
  none: "纯提示词",
};

const subjectLabels = {
  beauty: "美女",
  handsome: "帅哥",
  animal: "动物",
  white_model: "白模视频",
  wuxia: "武侠",
  action: "动作",
  scifi_fantasy: "科幻奇幻",
  dance: "舞蹈",
  drama: "剧情",
  skill_oss: "开源/Skill",
  director_craft: "导演/制作",
  workflow_guide: "工作流/教程",
  industry_model: "行业/模型",
  prompt_library: "提示词词库",
};

const mediaType = computed(() => {
  if (props.path.startsWith("/prompts/videos")) return "video";
  if (props.path.startsWith("/prompts/knowledge")) return "knowledge";
  return "image";
});
const isKnowledge = computed(() => mediaType.value === "knowledge");
const listBasePath = computed(() => {
  if (mediaType.value === "video") return "/prompts/videos";
  if (mediaType.value === "knowledge") return "/prompts/knowledge";
  return "/prompts/images";
});
const mediaLabel = computed(() => {
  if (mediaType.value === "video") return "视频";
  if (mediaType.value === "knowledge") return "知识库";
  return "图片";
});

const selectedId = computed(() => {
  for (const prefix of ["/prompts/images/", "/prompts/videos/", "/prompts/knowledge/", "/resources/"]) {
    if (props.path.startsWith(prefix)) {
      try {
        return decodeURIComponent(props.path.slice(prefix.length)).split("/")[0] || "";
      } catch {
        return "";
      }
    }
  }
  return "";
});

const filtered = computed(() => {
  const q = search.value.trim().toLowerCase();
  return items.value.filter((item) => {
    const subj = item.subjectCategory || (isKnowledge.value ? "skill_oss" : "beauty");
    const isMulti = Number(item.itemCount || 1) > 1;
    const isUnverified = item.verificationStatus === "unverified";
    if (subjectFilter.value !== "all" && subj !== subjectFilter.value) return false;
    if (!isKnowledge.value) {
      if (layoutFilter.value === "single" && isMulti) return false;
      if (layoutFilter.value === "multi" && !isMulti) return false;
      if (verifyFilter.value === "verified" && isUnverified) return false;
      if (verifyFilter.value === "unverified" && !isUnverified) return false;
    }
    if (
      q &&
      ![item.title, item.prompt, item.sourceAuthor, item.modelName, item.resourceId, subjectLabels[subj]].some((v) =>
        String(v || "").toLowerCase().includes(q),
      )
    ) {
      return false;
    }
    return true;
  });
});

const visibleItems = computed(() => filtered.value.slice(0, visibleCount.value));
const hasMoreItems = computed(() => visibleCount.value < filtered.value.length);

const loadMore = () => {
  if (visibleCount.value < filtered.value.length) {
    visibleCount.value = Math.min(filtered.value.length, visibleCount.value + BATCH_SIZE);
  }
};

watch([mediaType, subjectFilter, layoutFilter, verifyFilter, search], () => {
  visibleCount.value = BATCH_SIZE;
});

watch(loadMoreSentinel, (el) => {
  if (loadMoreObserver) {
    loadMoreObserver.disconnect();
    loadMoreObserver = null;
  }
  if (!el || typeof window.IntersectionObserver !== "function") return;
  loadMoreObserver = new window.IntersectionObserver(
    (entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        loadMore();
      }
    },
    { rootMargin: "420px 0px" },
  );
  loadMoreObserver.observe(el);
});

const detailItems = computed(() => {
  if (!detail.value) return [];
  if (Array.isArray(detail.value.items) && detail.value.items.length > 0) return detail.value.items;
  return [
    {
      itemId: "base",
      stepLabel: "",
      label: detail.value.modelName || "原图",
      engine: detail.value.engine || "",
      modelName: detail.value.modelName || "",
      aspectRatio: detail.value.aspectRatio || "",
      resolution: detail.value.resolution || "",
      editPrompt: "",
      note: "",
      imageUrl: detail.value.imageUrl || controlApi.creativeResourceImageUrl(detail.value.resourceId),
    },
  ];
});

const curItem = computed(() => detailItems.value[activeItemIdx.value] || detailItems.value[0] || null);
const hasMulti = computed(() => detailItems.value.length > 1);
const isCurCover = computed(() => {
  if (!detail.value || !curItem.value) return true;
  if (curItem.value.itemId === "base") return true;
  return Boolean(curItem.value.imageSha256 && curItem.value.imageSha256 === detail.value.imageSha256);
});
const postKind = computed(() => detail.value?.postKind || "single");

const siblingNav = computed(() => {
  if (!selectedId.value || !items.value.length) return { prev: null, next: null };
  const idx = items.value.findIndex((x) => x.resourceId === selectedId.value);
  return {
    prev: idx > 0 ? items.value[idx - 1] : null,
    next: idx >= 0 && idx < items.value.length - 1 ? items.value[idx + 1] : null,
  };
});

const cardAspectRatioValue = (item) => {
  const res = String(item?.resolution || "").trim();
  const rm = /(\d+)\s*[×xX*]\s*(\d+)/.exec(res);
  if (rm) {
    const w = Number(rm[1]);
    const h = Number(rm[2]);
    if (w > 0 && h > 0) {
      return Math.max(0.45, Math.min(2.2, w / h));
    }
  }
  const ar = String(item?.aspectRatio || "").trim();
  const am = /(\d+)\s*:\s*(\d+)/.exec(ar);
  if (am) {
    const w = Number(am[1]);
    const h = Number(am[2]);
    if (w > 0 && h > 0) {
      return Math.max(0.45, Math.min(2.2, w / h));
    }
  }
  return 0.75;
};

const cardAspectStyle = (item) => ({
  aspectRatio: `${cardAspectRatioValue(item).toFixed(3)}`,
});

const masonryColumns = computed(() => {
  const count = Math.max(1, masonryColCount.value);
  const cols = Array.from({ length: count }, () => []);
  const heights = new Array(count).fill(0);
  for (const item of visibleItems.value) {
    let bestCol = 0;
    for (let i = 1; i < count; i += 1) {
      if (heights[i] < heights[bestCol]) bestCol = i;
    }
    cols[bestCol].push(item);
    heights[bestCol] += 1 / cardAspectRatioValue(item) + 0.06;
  }
  return cols;
});

const retryCardImage = (event) => {
  const img = event?.target;
  if (!img || img.dataset.retried === "1") return;
  img.dataset.retried = "1";
  const src = img.getAttribute("src") || "";
  if (!src) return;
  window.setTimeout(() => {
    const sep = src.includes("?") ? "&" : "?";
    img.src = `${src}${sep}r=${Date.now()}`;
  }, 800);
};

const withImgParams = (baseUrl, sha256, width = 0) => {
  const qs = [];
  if (width > 0) qs.push(`w=${width}`);
  // A fresh URL keeps clients from reusing media cached under the old immutable policy.
  if (sha256) qs.push(`rev=${String(sha256).slice(0, 12)}`);
  if (!qs.length) return baseUrl;
  return `${baseUrl}${baseUrl.includes("?") ? "&" : "?"}${qs.join("&")}`;
};

const cardBadge = (item) => {
  const count = Number(item.itemCount || 1);
  if (item.mediaType === "video") {
    return count > 1 ? { text: `▶ ${count} 段`, cls: "badge-video" } : { text: "▶ 视频", cls: "badge-video" };
  }
  if (count > 1) return { text: `${count} 图`, cls: "badge-multi" };
  return null;
};

const canonicalizeLinkKey = (rawUrl = "") => {
  const s = String(rawUrl || "").trim();
  const xMatch = /^https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/(?:[A-Za-z0-9_]{1,32}|i\/web)\/status\/(\d+)/i.exec(s);
  if (xMatch?.[1]) return `x:${xMatch[1]}`;
  try {
    const u = new URL(s);
    for (const p of ["s", "t", "a", "ref_src", "ref_url", "utm_source", "utm_medium", "utm_campaign"]) {
      u.searchParams.delete(p);
    }
    u.hash = "";
    return `${u.origin.toLowerCase()}${u.pathname.replace(/\/+$/, "")}${u.search}`.toLowerCase();
  } catch {
    return s.replace(/\/+$/, "").toLowerCase();
  }
};

const extractExternalLinks = (text = "") => {
  const seen = new Set();
  const out = [];
  for (const m of String(text || "").match(/https?:\/\/[^\s<>()[\]"'`）】，。]+/gi) || []) {
    const clean = m.replace(/[.,;:!?]+$/, "");
    const key = canonicalizeLinkKey(clean);
    if (!seen.has(key)) {
      seen.add(key);
      out.push(clean);
    }
  }
  return out;
};

const extractGithubRepo = (text = "") => {
  const m = /https?:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)/i.exec(String(text || ""));
  if (!m) return null;
  const owner = m[1];
  const repo = m[2].replace(/\.git$/i, "").replace(/[.,;:!?]+$/, "");
  return {
    owner,
    repo,
    fullName: `${owner}/${repo}`,
    url: `https://github.com/${owner}/${repo}`,
    ogImage: `https://opengraph.githubassets.com/1/${owner}/${repo}`,
  };
};

const knowledgeCoverUrl = (item) => {
  if (item?.imageUrl && item?.imageSha256) {
    return withImgParams(item.imageUrl, item.imageSha256, 720);
  }
  return "";
};

const wrapCanvasLines = (ctx, text, maxWidth, maxLines) => {
  const chars = Array.from(String(text || "").replace(/\s+/g, " ").trim());
  const lines = [];
  let cur = "";
  for (const ch of chars) {
    const test = cur + ch;
    if (ctx.measureText(test).width > maxWidth && cur) {
      lines.push(cur);
      cur = ch;
      if (lines.length >= maxLines) break;
    } else {
      cur = test;
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  if (lines.length === maxLines && chars.length > lines.join("").length) {
    lines[maxLines - 1] = lines[maxLines - 1].slice(0, -1) + "…";
  }
  return lines;
};

const exportKnowledgeShareCard = (item) => {
  if (!item) return;
  const gh = extractGithubRepo(item.prompt || "");
  const canvas = document.createElement("canvas");
  canvas.width = 1280;
  canvas.height = 640;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  // Background
  const bg = ctx.createLinearGradient(0, 0, 1280, 640);
  bg.addColorStop(0, "#ffffff");
  bg.addColorStop(1, "#f4f8f6");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1280, 640);

  // Subtle dot grid
  ctx.fillStyle = "rgba(15, 23, 42, 0.055)";
  for (let x = 40; x < 1260; x += 36) {
    for (let y = 40; y < 600; y += 36) {
      ctx.beginPath();
      ctx.arc(x, y, 1.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Bottom brand bar
  const bar = ctx.createLinearGradient(0, 0, 1280, 0);
  bar.addColorStop(0, "#087e60");
  bar.addColorStop(0.55, "#10b981");
  bar.addColorStop(1, "#0f172a");
  ctx.fillStyle = bar;
  ctx.fillRect(0, 624, 1280, 16);

  // Category badge
  const catLabel = subjectLabels[item.subjectCategory] || "开源/Skill";
  const badgeText = gh ? `GITHUB · ${catLabel}` : `X KNOWLEDGE · ${catLabel}`;
  ctx.font = '600 22px -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
  const badgeW = ctx.measureText(badgeText).width + 40;
  ctx.fillStyle = "rgba(8, 126, 96, 0.12)";
  ctx.beginPath();
  ctx.roundRect(72, 62, badgeW, 44, 22);
  ctx.fill();
  ctx.fillStyle = "#087e60";
  ctx.fillText(badgeText, 92, 92);

  // Right emblem box
  ctx.fillStyle = gh ? "#0f172a" : "#087e60";
  ctx.beginPath();
  ctx.roundRect(1024, 64, 184, 184, 32);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.font = '800 72px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.textAlign = "center";
  ctx.fillText(gh ? "GH" : "𝕏", 1116, 178);
  ctx.textAlign = "left";

  // Main headline
  if (gh) {
    ctx.fillStyle = "#64748b";
    ctx.font = '500 34px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText(`${gh.owner} /`, 72, 174);
    ctx.fillStyle = "#0f172a";
    ctx.font = '800 54px -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
    const repoLines = wrapCanvasLines(ctx, gh.repo, 910, 2);
    repoLines.forEach((ln, idx) => ctx.fillText(ln, 72, 240 + idx * 66));

    const summaryY = 240 + repoLines.length * 66 + 22;
    ctx.fillStyle = "#334155";
    ctx.font = '400 28px -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
    const sumLines = wrapCanvasLines(ctx, item.analysisSummary || item.title, 920, 3);
    sumLines.forEach((ln, idx) => ctx.fillText(ln, 72, summaryY + idx * 44));
  } else {
    ctx.fillStyle = "#0f172a";
    ctx.font = '800 48px -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
    const titleLines = wrapCanvasLines(ctx, item.title || "知识库摘录", 910, 2);
    titleLines.forEach((ln, idx) => ctx.fillText(ln, 72, 194 + idx * 64));

    const summaryY = 194 + titleLines.length * 64 + 34;
    ctx.fillStyle = "#475569";
    ctx.font = '400 28px -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
    const sumLines = wrapCanvasLines(ctx, item.analysisSummary || (item.prompt || "").slice(0, 180), 980, 4);
    sumLines.forEach((ln, idx) => ctx.fillText(ln, 72, summaryY + idx * 44));
  }

  // Footer divider & metadata
  ctx.strokeStyle = "#e2e8f0";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(72, 536);
  ctx.lineTo(1208, 536);
  ctx.stroke();

  ctx.fillStyle = "#475569";
  ctx.font = '600 24px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  const leftFoot = gh
    ? `github.com/${gh.fullName}${item.sourceAuthor ? `  ·  via ${item.sourceAuthor}` : ""}`
    : `${item.sourceAuthor || "X 知识摘录"}  ·  ${item.sourceUrl || "hub.verdantflare.ai"}`;
  ctx.fillText(leftFoot.slice(0, 62), 72, 586);

  ctx.textAlign = "right";
  ctx.fillStyle = "#087e60";
  ctx.font = '700 24px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText("VerdantFlare 知识库", 1208, 586);
  ctx.textAlign = "left";

  const link = document.createElement("a");
  link.download = `${item.resourceId || "knowledge"}_share_card.png`;
  link.href = canvas.toDataURL("image/png");
  link.click();
  emit("toast", "已导出 1280×640 高清分享卡片 PNG");
};

const escapeHtml = (str) =>
  String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const renderInlineMd = (line) => {
  let s = escapeHtml(line);
  s = s.replace(/`([^`]+)`/g, '<code class="kb-code">$1</code>');
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer" class="kb-link">$1 ↗</a>');
  s = s.replace(/(^|[\s：(（])(https?:\/\/[^\s<)）\]】"']+)/g, '$1<a href="$2" target="_blank" rel="noreferrer" class="kb-link">$2 ↗</a>');
  return s;
};

const resolveKnowledgeImageTarget = (rawTarget, detailObj) => {
  const target = String(rawTarget || "").trim();
  if (!target) return null;
  if (target.startsWith("item:")) {
    const itemId = target.slice(5).trim();
    if (!itemId) return null;
    const matched = (detailObj?.items || []).find((it) => it && it.itemId === itemId);
    if (matched?.imageUrl) {
      return {
        fullUrl: matched.imageUrl,
        displayUrl: withImgParams(matched.imageUrl, matched.imageSha256, 960),
      };
    }
    const hasExtraItemImages = (detailObj?.items || []).some((it) => it && it.itemId !== "base" && Boolean(it.imageUrl));
    if (detailObj?.imageUrl && (!hasExtraItemImages || itemId.endsWith("_1"))) {
      return {
        fullUrl: detailObj.imageUrl,
        displayUrl: withImgParams(detailObj.imageUrl, detailObj.imageSha256, 960),
      };
    }
    if (detailObj?.resourceId) {
      const base = `/api/control/resources/${encodeURIComponent(detailObj.resourceId)}/items/${encodeURIComponent(itemId)}/image`;
      return {
        fullUrl: base,
        displayUrl: `${base}?w=960`,
      };
    }
    return null;
  }
  if (/^https?:\/\//i.test(target)) {
    return { fullUrl: target, displayUrl: target };
  }
  return null;
};

const renderKnowledgeMarkdown = (raw, detailObj = null) => {
  const lines = String(raw || "").replace(/\r\n/g, "\n").split("\n");
  const html = [];
  let inUl = false;
  let inOl = false;
  let inCode = false;
  let codeLines = [];

  const closeLists = () => {
    if (inUl) { html.push("</ul>"); inUl = false; }
    if (inOl) { html.push("</ol>"); inOl = false; }
  };

  const splitTableRow = (rowLine) =>
    rowLine
      .trim()
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split("|")
      .map((cell) => cell.trim());

  const isTableSepLine = (sepLine) => /^\|?[\s:-]+(?:\|[\s:-]+)+\|?$/.test(sepLine.trim()) && sepLine.includes("-");

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();
    if (trimmed.startsWith("```")) {
      closeLists();
      if (inCode) {
        html.push(`<pre class="kb-pre"><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
        codeLines = [];
        inCode = false;
      } else {
        inCode = true;
      }
      continue;
    }
    if (inCode) {
      codeLines.push(line);
      continue;
    }
    if (!trimmed) {
      closeLists();
      continue;
    }
    if (/^(?:[-*_]\s*){3,}$/.test(trimmed)) {
      closeLists();
      html.push('<hr class="kb-hr" />');
      continue;
    }
    if (trimmed.includes("|") && i + 1 < lines.length && isTableSepLine(lines[i + 1])) {
      closeLists();
      const headers = splitTableRow(trimmed);
      const sepCells = splitTableRow(lines[i + 1]);
      const aligns = sepCells.map((c) => {
        if (c.startsWith(":") && c.endsWith(":")) return "center";
        if (c.endsWith(":")) return "right";
        return "left";
      });
      const bodyRows = [];
      let j = i + 2;
      while (j < lines.length) {
        const nextTrim = lines[j].trim();
        if (!nextTrim || !nextTrim.includes("|")) break;
        bodyRows.push(splitTableRow(nextTrim));
        j += 1;
      }
      const theadHtml = headers
        .map((cell, idx) => `<th style="text-align:${aligns[idx] || "left"}">${renderInlineMd(cell)}</th>`)
        .join("");
      const tbodyHtml = bodyRows
        .map(
          (row) =>
            `<tr>${headers
              .map((_, idx) => `<td style="text-align:${aligns[idx] || "left"}">${renderInlineMd(row[idx] || "")}</td>`)
              .join("")}</tr>`,
        )
        .join("");
      html.push(
        `<div class="kb-table-wrap"><table class="kb-table"><thead><tr>${theadHtml}</tr></thead><tbody>${tbodyHtml}</tbody></table></div>`,
      );
      i = j - 1;
      continue;
    }
    const imgMatch = /^!\[([^\]]*)\]\(([^)\s]+)\)$/.exec(trimmed);
    if (imgMatch) {
      closeLists();
      const altText = escapeHtml((imgMatch[1] || "").trim());
      const resolved = resolveKnowledgeImageTarget(imgMatch[2], detailObj);
      if (resolved) {
        const fullHref = escapeHtml(resolved.fullUrl);
        const displaySrc = escapeHtml(resolved.displayUrl);
        const captionHtml = altText ? `<figcaption class="kb-figcaption">${altText}</figcaption>` : "";
        const imgAlt = captionHtml ? "" : altText;
        html.push(
          `<figure class="kb-figure"><a href="${fullHref}" target="_blank" rel="noreferrer" class="kb-figure-link" title="点击查看高清原图"><img class="kb-figure-img" src="${displaySrc}" alt="${imgAlt}" loading="lazy" /></a>${captionHtml}</figure>`,
        );
        continue;
      }
    }
    const hMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (hMatch) {
      closeLists();
      const lvl = Math.min(4, Math.max(2, hMatch[1].length + 1));
      html.push(`<h${lvl} class="kb-h kb-h${lvl}">${renderInlineMd(hMatch[2])}</h${lvl}>`);
      continue;
    }
    if (trimmed.startsWith("> ")) {
      closeLists();
      html.push(`<blockquote class="kb-quote">${renderInlineMd(trimmed.slice(2))}</blockquote>`);
      continue;
    }
    const ulMatch = /^[-*•]\s+(.+)$/.exec(trimmed);
    if (ulMatch) {
      if (inOl) { html.push("</ol>"); inOl = false; }
      if (!inUl) { html.push('<ul class="kb-ul">'); inUl = true; }
      html.push(`<li>${renderInlineMd(ulMatch[1])}</li>`);
      continue;
    }
    const olMatch = /^\d+\.\s+(.+)$/.exec(trimmed);
    if (olMatch) {
      if (inUl) { html.push("</ul>"); inUl = false; }
      if (!inOl) { html.push('<ol class="kb-ol">'); inOl = true; }
      html.push(`<li>${renderInlineMd(olMatch[1])}</li>`);
      continue;
    }
    closeLists();
    html.push(`<p class="kb-p">${renderInlineMd(trimmed)}</p>`);
  }
  closeLists();
  if (inCode && codeLines.length) {
    html.push(`<pre class="kb-pre"><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
  }
  return html.join("\n");
};

const detailKnowledgeLinks = computed(() => extractExternalLinks(detail.value?.prompt || ""));
const detailGithubRepo = computed(() => extractGithubRepo(detail.value?.prompt || ""));
const detailKnowledgeEmbeddedItemIds = computed(() => {
  const ids = new Set();
  const raw = String(detail.value?.prompt || "");
  for (const m of raw.matchAll(/!\[[^\]]*\]\(item:([^)\s]+)\)/g)) {
    if (m[1]) ids.add(m[1].trim());
  }
  return ids;
});
const detailKnowledgeHtml = computed(() => renderKnowledgeMarkdown(detail.value?.prompt || "", detail.value));
const detailKnowledgeCatalogItems = computed(() => {
  if (detail.value?.mediaType !== "knowledge") return [];
  const embedded = detailKnowledgeEmbeddedItemIds.value;
  return (detail.value?.items || []).filter((it) => {
    if (!it || it.itemId === "base") return false;
    if (it.editPrompt) return true;
    return Boolean(it.imageUrl) && !embedded.has(it.itemId);
  });
});
const unfurlCards = ref([]);
const unfurlLoading = ref(false);

const loadUnfurlCards = async (item) => {
  if (!item || item.mediaType !== "knowledge") {
    unfurlCards.value = [];
    return;
  }
  const selfKey = item.sourceUrl ? canonicalizeLinkKey(item.sourceUrl) : "";
  const seen = new Set();
  const urls = [];
  for (const u of extractExternalLinks(item.prompt || "")) {
    const key = canonicalizeLinkKey(u);
    if (selfKey && key === selfKey) continue;
    if (!seen.has(key)) { seen.add(key); urls.push(u); }
  }
  if (!urls.length) {
    unfurlCards.value = [];
    return;
  }
  unfurlLoading.value = true;
  try {
    const results = await Promise.all(
      urls.slice(0, 6).map((u) => controlApi.unfurlLink(u).catch(() => null)),
    );
    unfurlCards.value = results.filter(Boolean);
  } finally {
    unfurlLoading.value = false;
  }
};

watch(
  () => [detail.value?.resourceId, detail.value?.mediaType, detail.value?.prompt],
  () => {
    if (detail.value?.mediaType === "knowledge") {
      loadUnfurlCards(detail.value);
    } else {
      unfurlCards.value = [];
    }
  },
  { immediate: true },
);

const load = async () => {
  error.value = "";
  activeItemIdx.value = 0;
  const mt = mediaType.value;
  const cached = !selectedId.value ? readCachedList(mt) : null;
  if (cached && cached.length > 0) {
    items.value = cached;
    detail.value = null;
    loading.value = false;
    refreshing.value = true;
  } else {
    loading.value = true;
    refreshing.value = false;
  }
  try {
    const listRes = await controlApi.listCreativeResources({ mediaType: mt });
    const fresh = Array.isArray(listRes?.items) ? listRes.items : [];
    items.value = fresh;
    writeCachedList(mt, fresh);
    if (selectedId.value) {
      detail.value = await controlApi.getCreativeResource(selectedId.value);
    } else {
      detail.value = null;
    }
  } catch (cause) {
    if (!items.value.length || selectedId.value) {
      error.value = cause instanceof Error ? cause.message : "灵感资产加载失败";
    }
  } finally {
    loading.value = false;
    refreshing.value = false;
  }
};

const stepItem = (delta) => {
  const len = detailItems.value.length;
  if (len <= 1) return;
  activeItemIdx.value = (activeItemIdx.value + delta + len) % len;
};

const onKeydown = (e) => {
  if (!selectedId.value || !hasMulti.value) return;
  if (e.target && ["INPUT", "TEXTAREA"].includes(e.target.tagName)) return;
  if (e.key === "ArrowLeft") stepItem(-1);
  if (e.key === "ArrowRight") stepItem(1);
};

const copyText = async (text, label = "提示词") => {
  try {
    await navigator.clipboard.writeText(text || "");
    emit("toast", `${label}已复制到剪贴板`);
  } catch {
    emit("toast", "复制失败，请手动选中复制");
  }
};

const setCurrentAsCover = async () => {
  if (!detail.value || !curItem.value || isCurCover.value) return;
  savingMeta.value = true;
  try {
    const updated = await controlApi.setCreativeResourceCover(detail.value.resourceId, curItem.value.itemId);
    if (updated?.resourceId) {
      detail.value = updated;
      const idx = items.value.findIndex((x) => x.resourceId === updated.resourceId);
      if (idx >= 0) {
        items.value[idx] = { ...items.value[idx], imageSha256: updated.imageSha256, resolution: updated.resolution };
        writeCachedList(mediaType.value, items.value);
      }
    }
    emit("toast", "已将当前图片设为列表封面");
  } catch (cause) {
    emit("toast", cause instanceof Error ? cause.message : "设置封面失败");
  } finally {
    savingMeta.value = false;
  }
};

const editTitle = async () => {
  if (!detail.value) return;
  const next = window.prompt("请输入新的作品标题（建议：风格 · 服装/主体）：", detail.value.title || "");
  if (next === null || !next.trim() || next.trim() === detail.value.title) return;
  savingMeta.value = true;
  try {
    const updated = await controlApi.updateCreativeResource(detail.value.resourceId, { title: next.trim() });
    if (updated?.resourceId) {
      detail.value = updated;
      const idx = items.value.findIndex((x) => x.resourceId === updated.resourceId);
      if (idx >= 0) {
        items.value[idx] = { ...items.value[idx], title: updated.title };
        writeCachedList(mediaType.value, items.value);
      }
    }
    emit("toast", "标题已更新");
  } catch (cause) {
    emit("toast", cause instanceof Error ? cause.message : "更新标题失败");
  } finally {
    savingMeta.value = false;
  }
};

const changeSubjectCategory = async (event) => {
  if (!detail.value) return;
  const next = String(event?.target?.value || "").trim();
  if (!next || next === detail.value.subjectCategory) return;
  savingMeta.value = true;
  try {
    const updated = await controlApi.updateCreativeResource(detail.value.resourceId, { subject_category: next });
    if (updated?.resourceId) {
      detail.value = updated;
      const idx = items.value.findIndex((x) => x.resourceId === updated.resourceId);
      if (idx >= 0) {
        items.value[idx] = { ...items.value[idx], subjectCategory: updated.subjectCategory };
        writeCachedList(mediaType.value, items.value);
      }
    }
    emit("toast", `分类已改为「${subjectLabels[next] || next}」`);
  } catch (cause) {
    emit("toast", cause instanceof Error ? cause.message : "更新分类失败");
  } finally {
    savingMeta.value = false;
  }
};

const startEditPrompt = () => {
  if (!detail.value) return;
  promptDraft.value = (detail.value.prompt || "").trim();
  editingPrompt.value = true;
};

const savePrompt = async () => {
  if (!detail.value || !promptDraft.value.trim()) return;
  savingMeta.value = true;
  try {
    const updated = await controlApi.updateCreativeResource(detail.value.resourceId, { prompt: promptDraft.value.trim() });
    if (updated?.resourceId) {
      detail.value = updated;
      const idx = items.value.findIndex((x) => x.resourceId === updated.resourceId);
      if (idx >= 0) items.value[idx] = { ...items.value[idx], prompt: updated.prompt };
    }
    editingPrompt.value = false;
    emit("toast", "提示词已更新");
  } catch (cause) {
    emit("toast", cause instanceof Error ? cause.message : "更新提示词失败");
  } finally {
    savingMeta.value = false;
  }
};

const deleteCurrentItem = async () => {
  if (!detail.value || !curItem.value) return;
  const label = curItem.value.stepLabel || curItem.value.label || `第 ${activeItemIdx.value + 1} 张`;
  if (!window.confirm(`确认删除当前这一张图（${label}）吗？系列中的其余图片会保留。`)) return;
  withdrawing.value = true;
  try {
    const res = await controlApi.deleteCreativeResourceItem(detail.value.resourceId, curItem.value.itemId);
    if (res?.withdrawn) {
      emit("toast", "最后一张图已删除，作品已撤回");
      navigate(listBasePath.value);
      return;
    }
    if (res?.resource) {
      detail.value = res.resource;
      const nextLen = (res.resource.items || []).length;
      if (activeItemIdx.value >= nextLen) {
        activeItemIdx.value = Math.max(0, nextLen - 1);
      }
      // Keep list cache itemCount in sync
      const idx = items.value.findIndex((x) => x.resourceId === detail.value.resourceId);
      if (idx >= 0) {
        items.value[idx] = { ...items.value[idx], itemCount: Math.max(1, nextLen) };
      }
    }
    emit("toast", "当前图片已删除");
  } catch (cause) {
    emit("toast", cause instanceof Error ? cause.message : "删除失败");
  } finally {
    withdrawing.value = false;
  }
};

const openMenuId = ref("");
const deletingCardId = ref("");

const toggleCardMenu = (id) => {
  openMenuId.value = openMenuId.value === id ? "" : id;
};

const closeCardMenu = () => {
  openMenuId.value = "";
};

const deleteCardFromList = async (item) => {
  openMenuId.value = "";
  const label = item.title || item.resourceId;
  if (!window.confirm(`确认删除「${label}」吗？删除后将从灵感资产列表中移除。`)) return;
  deletingCardId.value = item.resourceId;
  try {
    await controlApi.withdrawCreativeResource(item.resourceId);
    items.value = items.value.filter((x) => x.resourceId !== item.resourceId);
    writeCachedList(mediaType.value, items.value);
    emit("toast", "作品已删除");
  } catch (cause) {
    emit("toast", cause instanceof Error ? cause.message : "删除失败");
  } finally {
    deletingCardId.value = "";
  }
};

const withdraw = async (id) => {
  const msg = hasMulti.value
    ? `确认撤回整组作品（共 ${detailItems.value.length} 张图）吗？如只想删当前这一张，请点「删除当前图」。`
    : "确认撤回该作品吗？撤回后将从灵感资产列表中隐藏。";
  if (!window.confirm(msg)) return;
  withdrawing.value = true;
  try {
    await controlApi.withdrawCreativeResource(id);
    emit("toast", "作品已撤回");
    navigate(listBasePath.value);
  } catch (cause) {
    emit("toast", cause instanceof Error ? cause.message : "撤回失败");
  } finally {
    withdrawing.value = false;
  }
};

const formatDate = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleString("zh-CN", { hour12: false });
};

watch(() => props.path, () => {
  openMenuId.value = "";
  load();
});
onMounted(() => {
  load();
  onWindowResize();
  window.addEventListener("keydown", onKeydown);
  window.addEventListener("click", closeCardMenu);
  window.addEventListener("resize", onWindowResize, { passive: true });
});
onBeforeUnmount(() => {
  if (loadMoreObserver) {
    loadMoreObserver.disconnect();
    loadMoreObserver = null;
  }
  window.removeEventListener("keydown", onKeydown);
  window.removeEventListener("click", closeCardMenu);
  window.removeEventListener("resize", onWindowResize);
});
</script>

<template>
  <div class="gallery-page" :class="{ 'is-detail': Boolean(selectedId) }">
    <!-- Unified Breadcrumb Bar -->
    <header class="vf-breadcrumb-bar">
      <nav class="vf-breadcrumbs" aria-label="面包屑导航">
        <button type="button" @click="navigate('/')">工作空间</button>
        <span class="sep">/</span>
        <button v-if="selectedId" type="button" @click="navigate(listBasePath)">{{ mediaLabel }}</button>
        <span v-else class="crumb-current">{{ mediaLabel }}</span>
        <template v-if="selectedId && detail">
          <span class="sep">/</span>
          <span class="crumb-current">{{ detail.title }}</span>
        </template>
      </nav>
      <div class="vf-crumb-actions">
        <template v-if="selectedId">
          <button
            class="g-btn"
            type="button"
            :disabled="!siblingNav.prev"
            @click="siblingNav.prev && navigate(`${listBasePath}/${encodeURIComponent(siblingNav.prev.resourceId)}`)"
          >
            ← 上一组
          </button>
          <button
            class="g-btn"
            type="button"
            :disabled="!siblingNav.next"
            @click="siblingNav.next && navigate(`${listBasePath}/${encodeURIComponent(siblingNav.next.resourceId)}`)"
          >
            下一组 →
          </button>
          <button class="g-btn" type="button" @click="navigate(listBasePath)">返回列表</button>
        </template>
        <span v-else class="crumb-count">
          共 {{ filtered.length }} 组沉淀<template v-if="refreshing"> · 同步中…</template>
        </span>
      </div>
    </header>

    <div class="gallery-body">
      <div v-if="loading" class="g-feedback" role="status">正在加载{{ mediaLabel }}灵感资产…</div>
      <div v-else-if="error" class="g-feedback" role="alert">
        <strong>暂时无法加载</strong>
        <p>{{ error }}</p>
        <div class="g-feedback-actions">
          <button class="g-btn" type="button" @click="load">重试</button>
          <button v-if="selectedId" class="g-btn" type="button" @click="navigate(listBasePath)">返回列表</button>
        </div>
      </div>

      <!-- Detail View (Always 1 Full High-Res Image in Main Canvas) -->
      <template v-else-if="selectedId && detail && curItem">
        <div class="detail-layout">
          <section class="stage-card">
            <div class="stage-toolbar">
              <div class="stage-title-wrap">
                <select
                  class="tag-chip green subj-select"
                  aria-label="切换作品分类"
                  :value="detail.subjectCategory || (isKnowledge ? 'skill_oss' : 'beauty')"
                  :disabled="savingMeta || !detail.canEdit"
                  @change="changeSubjectCategory"
                >
                  <template v-if="isKnowledge || detail.mediaType === 'knowledge'">
                    <option value="skill_oss">开源/Skill</option>
                    <option value="director_craft">导演/制作</option>
                    <option value="workflow_guide">工作流/教程</option>
                    <option value="industry_model">行业/模型</option>
                    <option value="prompt_library">提示词词库</option>
                  </template>
                  <template v-else>
                    <option value="beauty">美女</option>
                    <option value="handsome">帅哥</option>
                    <option value="animal">动物</option>
                    <option value="white_model">白模视频</option>
                    <option value="wuxia">武侠</option>
                    <option value="action">动作</option>
                    <option value="scifi_fantasy">科幻奇幻</option>
                    <option value="dance">舞蹈</option>
                    <option value="drama">剧情</option>
                  </template>
                </select>
                <span v-if="detail.mediaType !== 'knowledge'" class="tag-chip" :class="detail.verificationStatus === 'unverified' ? 'amber' : 'green'">
                  {{ detail.verificationStatus === "unverified" ? "未验证" : "已验证" }}
                </span>
                <span class="tag-chip" :class="hasMulti ? 'blue' : ''">
                  {{ detail.mediaType === "knowledge" ? "知识条目" : (detail.mediaType === "video" ? "视频参考" : (hasMulti ? `多图 · ${detailItems.length} 张` : "单图")) }}
                </span>
                <h2>{{ detail.title }}</h2>
                <button v-if="detail.canEdit" class="g-btn small" type="button" :disabled="savingMeta" @click="editTitle">改标题</button>
              </div>
              <span class="stage-submeta">
                <template v-if="hasMulti">
                  {{ curItem.stepLabel ? `${curItem.stepLabel} · ${curItem.label}` : curItem.label }}（{{ activeItemIdx + 1 }} / {{ detailItems.length }}）
                </template>
                <template v-else>
                  {{ curItem.modelName || curItem.label }}<template v-if="curItem.aspectRatio"> · {{ curItem.aspectRatio }}</template>
                </template>
              </span>
            </div>

            <div v-if="detail.mediaType === 'knowledge'" class="knowledge-reader">
              <div class="kb-hero-bar">
                <span class="kb-meta-pill">{{ detail.sourceAuthor || "知识摘录" }}</span>
                <div class="kb-hero-actions">
                  <button v-if="detail.canEdit && !editingPrompt" class="g-btn small" type="button" @click="startEditPrompt">编辑正文</button>
                  <button v-if="editingPrompt" class="g-btn primary small" type="button" :disabled="savingMeta" @click="savePrompt">保存正文</button>
                  <button v-if="editingPrompt" class="g-btn small" type="button" @click="editingPrompt = false">取消</button>
                  <button v-if="!editingPrompt" class="g-btn primary small" type="button" @click="copyText((detail.prompt || '').trim(), '文章全文')">复制全文</button>
                </div>
              </div>

              <div v-if="detail.videoUrl" class="kb-video-wrap">
                <video
                  class="kb-video-player"
                  controls
                  playsinline
                  preload="metadata"
                  :poster="detail.imageUrl && detail.imageSha256 ? withImgParams(detail.imageUrl, detail.imageSha256, 720) : ''"
                  :src="withImgParams(detail.videoUrl, detail.videoSha256)"
                />
              </div>
              <a
                v-else-if="detail.imageUrl && detail.imageSha256"
                :href="detail.imageUrl"
                target="_blank"
                rel="noreferrer"
                class="knowledge-cover-link"
              >
                <img class="knowledge-cover-img" :src="withImgParams(detail.imageUrl, detail.imageSha256, 960)" :alt="detail.title" />
              </a>

              <textarea
                v-if="editingPrompt"
                v-model="promptDraft"
                class="kb-editor"
                aria-label="编辑知识库 Markdown 正文"
              />
              <!-- eslint-disable-next-line vue/no-v-html -->
              <article v-else class="kb-article" v-html="detailKnowledgeHtml" />

              <!-- N-item Prompt & Image Catalog Cards inside Knowledge Base -->
              <section v-if="detailKnowledgeCatalogItems.length" class="kb-catalog-section">
                <h3 class="kb-catalog-heading">分项图文与提示词图鉴（共 {{ detailKnowledgeCatalogItems.length }} 套）</h3>
                <div class="kb-catalog-list">
                  <div v-for="(it, idx) in detailKnowledgeCatalogItems" :key="it.itemId || idx" class="kb-cat-card">
                    <a
                      v-if="it.imageUrl"
                      :href="it.imageUrl"
                      target="_blank"
                      rel="noreferrer"
                      class="kb-cat-img-wrap"
                      title="点击查看高清原图"
                    >
                      <img class="kb-cat-img" :src="withImgParams(it.imageUrl, it.imageSha256, 480)" :alt="it.label" loading="lazy" />
                    </a>
                    <div class="kb-cat-body">
                      <div class="kb-cat-head">
                        <div class="kb-cat-titles">
                          <span class="kb-cat-idx">#{{ idx + 1 }}</span>
                          <strong>{{ it.label || `套图 ${idx + 1}` }}</strong>
                          <span v-if="it.stepLabel" class="kb-cat-step">{{ it.stepLabel }}</span>
                        </div>
                        <button
                          v-if="it.editPrompt"
                          class="g-btn primary small"
                          type="button"
                          @click="copyText(it.editPrompt, `${it.label || '该套'}提示词`)"
                        >
                          复制提示词
                        </button>
                      </div>
                      <p v-if="it.note" class="kb-cat-note">{{ it.note }}</p>
                      <pre v-if="it.editPrompt" class="kb-cat-prompt">{{ it.editPrompt }}</pre>
                    </div>
                  </div>
                </div>
              </section>

              <!-- Dynamic Unfurl Cards (GitHub Repos, X Posts/Articles, Web Links) -->
              <div v-if="unfurlCards.length" class="unfurl-stack">
                <a
                  v-for="card in unfurlCards"
                  :key="card.url"
                  :href="card.url"
                  target="_blank"
                  rel="noreferrer"
                  class="unfurl-card"
                  :class="`is-${card.kind}`"
                >
                  <!-- GitHub Repo Card (X-style native preview) -->
                  <template v-if="card.kind === 'github'">
                    <div class="uf-gh-body">
                      <div class="uf-gh-info">
                        <div class="uf-gh-title">
                          <span class="uf-gh-owner">{{ card.owner }}/</span><strong>{{ card.repo }}</strong>
                        </div>
                        <p v-if="card.description" class="uf-gh-desc">{{ card.description }}</p>
                      </div>
                      <img v-if="card.avatar" class="uf-gh-avatar" :src="card.avatar" :alt="card.owner" loading="lazy" />
                    </div>
                    <div class="uf-gh-stats">
                      <div class="uf-gh-nums">
                        <span v-if="card.language" class="uf-stat"><strong>{{ card.language }}</strong><span>Language</span></span>
                        <span class="uf-stat"><strong>{{ card.stars ?? 0 }}</strong><span>Stars</span></span>
                        <span class="uf-stat"><strong>{{ card.forks ?? 0 }}</strong><span>Forks</span></span>
                      </div>
                      <svg class="uf-gh-logo" viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true">
                        <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.56 0-.28-.01-1.02-.02-2-3.2.7-3.88-1.54-3.88-1.54-.52-1.33-1.28-1.68-1.28-1.68-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.68 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11.1 11.1 0 0 1 5.79 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.41-2.69 5.39-5.25 5.67.41.36.78 1.06.78 2.14 0 1.55-.01 2.8-.01 3.18 0 .31.21.67.8.56A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
                      </svg>
                    </div>
                    <div class="uf-bar">GitHub - {{ card.title }}<template v-if="card.description"> · {{ card.description }}</template></div>
                  </template>

                  <!-- X Post / Article Card -->
                  <template v-else-if="card.kind === 'x'">
                    <div class="uf-x-head">
                      <img v-if="card.avatar" class="uf-x-avatar" :src="card.avatar" :alt="card.authorHandle" loading="lazy" />
                      <div class="uf-x-author">
                        <strong>{{ card.authorName || card.title }}</strong>
                        <span>{{ card.authorHandle }}</span>
                      </div>
                      <span class="uf-x-mark" aria-hidden="true">𝕏</span>
                    </div>
                    <p v-if="card.description" class="uf-x-text">{{ card.description }}</p>
                    <img v-if="card.image" class="uf-x-img" :src="card.image" :alt="card.title" loading="lazy" />
                    <div class="uf-x-foot">
                      <span>From x.com</span>
                      <span v-if="card.likes || card.retweets">♥ {{ card.likes || 0 }} · ↻ {{ card.retweets || 0 }}</span>
                    </div>
                  </template>

                  <!-- Generic Web Link Card -->
                  <template v-else>
                    <div class="uf-web-body">
                      <div class="uf-web-info">
                        <span class="uf-web-site">{{ card.siteName || "Web" }}</span>
                        <strong class="uf-web-title">{{ card.title }}</strong>
                        <p v-if="card.description" class="uf-web-desc">{{ card.description }}</p>
                      </div>
                      <img v-if="card.image" class="uf-web-img" :src="card.image" :alt="card.title" loading="lazy" />
                    </div>
                  </template>
                </a>
              </div>
            </div>
            <div v-else class="stage-canvas">
              <button v-if="hasMulti" class="stage-nav-btn prev" type="button" aria-label="上一张" @click="stepItem(-1)">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 18 9 12 15 6" /></svg>
              </button>
              <video
                v-if="detail.mediaType === 'video' && detail.videoUrl"
                class="stage-single-img"
                controls
                playsinline
                preload="metadata"
                :poster="withImgParams(curItem.imageUrl, detail.imageSha256, 720)"
                :src="withImgParams(detail.videoUrl, detail.videoSha256)"
              />
              <a v-else :href="curItem.imageUrl" target="_blank" rel="noreferrer" title="点击新窗口查看原图" class="stage-img-link">
                <img class="stage-single-img" :src="withImgParams(curItem.imageUrl, curItem.imageSha256 || detail.imageSha256)" :alt="detail.title" />
              </a>
              <button v-if="hasMulti" class="stage-nav-btn next" type="button" aria-label="下一张" @click="stepItem(1)">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6" /></svg>
              </button>
              <div v-if="hasMulti" class="stage-counter">
                {{ activeItemIdx + 1 }} / {{ detailItems.length }} · {{ curItem.stepLabel || curItem.label }}
              </div>
            </div>

            <!-- Filmstrip ONLY for multi-item compare/edit posts -->
            <div v-if="hasMulti" class="filmstrip">
              <button
                v-for="(it, idx) in detailItems"
                :key="it.itemId"
                type="button"
                class="thumb-item"
                :class="{ active: idx === activeItemIdx }"
                @click="activeItemIdx = idx"
              >
                <img :src="withImgParams(it.imageUrl, it.imageSha256, 240)" :alt="it.label" loading="lazy" />
                <div class="thumb-meta">
                  <strong>{{ it.stepLabel || it.label }}</strong>
                  <span>{{ postKind === "edit" ? it.label : (it.resolution || it.aspectRatio || it.modelName) }}</span>
                </div>
              </button>
            </div>
          </section>

          <!-- Right Generation Data Column -->
          <aside class="info-col">
            <div v-if="curItem.editPrompt" class="info-card edit-highlight">
              <div class="info-head">
                <h3>{{ curItem.stepLabel || curItem.label || "当前图" }} · 编辑指令</h3>
                <button class="g-btn primary small" type="button" @click="copyText(curItem.editPrompt, '编辑指令')">复制 Edit 词</button>
              </div>
              <pre class="prompt-box">{{ curItem.editPrompt }}</pre>
            </div>

            <div v-if="detail.mediaType !== 'knowledge'" class="info-card">
              <div class="info-head">
                <h3>{{ curItem.editPrompt ? "基准提示词" : "提示词" }}</h3>
                <div style="display:flex;gap:6px;">
                  <button v-if="detail.canEdit && !editingPrompt" class="g-btn small" type="button" @click="startEditPrompt">编辑</button>
                  <button v-if="editingPrompt" class="g-btn primary small" type="button" :disabled="savingMeta" @click="savePrompt">保存</button>
                  <button v-if="editingPrompt" class="g-btn small" type="button" @click="editingPrompt = false">取消</button>
                  <button v-if="!editingPrompt" class="g-btn primary small" type="button" @click="copyText((detail.prompt || '').trim(), '提示词')">一键复制</button>
                </div>
              </div>
              <textarea v-if="editingPrompt" v-model="promptDraft" class="prompt-box" style="width:100%;min-height:150px;resize:vertical;" />
              <pre v-else class="prompt-box" :class="{ compact: Boolean(curItem.editPrompt) }">{{ (detail.prompt || "").trim() }}</pre>
              <div v-if="curItem.note" class="item-note">点评：{{ curItem.note }}</div>
            </div>

            <div v-if="detail.analysisSummary" class="info-card">
              <div class="info-head">
                <h3>{{ detail.mediaType === "knowledge" ? "核心价值摘要" : (detail.mediaType === "video" ? "视频镜头与运镜拆解" : "画面与风格拆解") }}</h3>
                <button class="g-btn small" type="button" @click="copyText(detail.analysisSummary, detail.mediaType === 'knowledge' ? '摘要' : '拆解分析')">{{ detail.mediaType === "knowledge" ? "复制摘要" : "复制拆解" }}</button>
              </div>
              <p class="kb-summary-box" v-if="detail.mediaType === 'knowledge'">{{ detail.analysisSummary }}</p>
              <pre v-else class="prompt-box compact">{{ detail.analysisSummary }}</pre>
            </div>

            <div v-if="detail.mediaType === 'knowledge' && detailKnowledgeLinks.length" class="info-card">
              <div class="info-head">
                <h3>关联外链与仓库</h3>
              </div>
              <div class="kb-links-list">
                <a
                  v-for="lnk in detailKnowledgeLinks"
                  :key="lnk"
                  :href="lnk"
                  target="_blank"
                  rel="noreferrer"
                  class="kb-ext-item"
                >
                  <span class="kb-ext-url">{{ lnk }}</span>
                  <span>↗</span>
                </a>
              </div>
            </div>

            <div class="info-card">
              <div class="info-head">
                <h3>参数</h3>
                <span class="tag-chip">{{ originLabels[detail.mediaOrigin] || (detail.promptOrigin === "adapted" ? "二次改编" : "原帖提取") }}</span>
              </div>
              <div class="param-grid">
                <div class="param-cell"><small>模型</small><strong>{{ curItem.modelName || detail.modelName || "—" }}</strong></div>
                <div class="param-cell"><small>引擎 / 渠道</small><strong>{{ curItem.engine || detail.engine || "codex" }}</strong></div>
                <div class="param-cell"><small>画幅</small><strong>{{ curItem.aspectRatio || detail.aspectRatio || "—" }}</strong></div>
                <div class="param-cell"><small>分辨率 / 版本</small><strong>{{ curItem.resolution || `v${detail.revision}` }}</strong></div>
              </div>
            </div>

            <div class="info-card">
              <div class="info-head"><h3>溯源</h3></div>
              <div class="source-list">
                <div v-if="detail.sourceAuthor" class="source-row"><span>作者</span><strong>{{ detail.sourceAuthor }}</strong></div>
                <div v-if="detail.sourceUrl" class="source-row">
                  <span>原帖</span>
                  <a :href="detail.sourceUrl" target="_blank" rel="noreferrer">{{ detail.sourceUrl }}</a>
                </div>
                <div v-if="detail.drivePath" class="source-row"><span>归档</span><strong>{{ detail.drivePath }}</strong></div>
                <div class="source-row"><span>时间</span><strong>{{ formatDate(detail.createdAt) }}</strong></div>
              </div>
              <div class="action-row">
                <a
                  v-if="detail.mediaType === 'video' && detail.videoUrl"
                  class="g-btn"
                  :href="withImgParams(detail.videoUrl, detail.videoSha256)"
                  :download="`${detail.resourceId}.mp4`"
                >
                  下载原视频
                </a>
                <a v-else class="g-btn" :href="curItem.imageUrl" :download="`${detail.resourceId}.png`">下载原图</a>
                <button
                  v-if="detail.canEdit && hasMulti"
                  class="g-btn"
                  :class="{ primary: !isCurCover }"
                  type="button"
                  :disabled="savingMeta || isCurCover"
                  @click="setCurrentAsCover"
                >
                  {{ isCurCover ? "当前封面" : "设为封面" }}
                </button>
                <button
                  v-if="detail.canEdit && hasMulti"
                  class="g-btn danger"
                  type="button"
                  :disabled="withdrawing"
                  @click="deleteCurrentItem"
                >
                  {{ withdrawing ? "处理中…" : "删除当前图" }}
                </button>
                <button v-if="detail.canEdit" class="g-btn danger" type="button" :disabled="withdrawing" @click="withdraw(detail.resourceId)">
                  {{ withdrawing ? "撤回中…" : (hasMulti ? "撤回整组" : "撤回作品") }}
                </button>
              </div>
            </div>
          </aside>
        </div>
      </template>

      <!-- List View (Civitai Masonry Waterfall) -->
      <template v-else>
        <div class="filter-bar">
          <div class="filter-left">
            <input v-model="search" class="search-input" type="search" :aria-label="isKnowledge ? '搜索知识库' : '搜索作品'" :placeholder="isKnowledge ? '搜索标题、正文、外链或作者…' : '搜索标题、提示词或作者…'" />
            <button type="button" class="pill" :class="{ active: subjectFilter === 'all' }" @click="subjectFilter = 'all'">全部</button>
            <template v-if="isKnowledge">
              <button type="button" class="pill" :class="{ active: subjectFilter === 'skill_oss' }" @click="subjectFilter = 'skill_oss'">开源/Skill</button>
              <button type="button" class="pill" :class="{ active: subjectFilter === 'director_craft' }" @click="subjectFilter = 'director_craft'">导演/制作</button>
              <button type="button" class="pill" :class="{ active: subjectFilter === 'workflow_guide' }" @click="subjectFilter = 'workflow_guide'">工作流/教程</button>
              <button type="button" class="pill" :class="{ active: subjectFilter === 'industry_model' }" @click="subjectFilter = 'industry_model'">行业/模型</button>
              <button type="button" class="pill" :class="{ active: subjectFilter === 'prompt_library' }" @click="subjectFilter = 'prompt_library'">提示词词库</button>
            </template>
            <template v-else>
              <button type="button" class="pill" :class="{ active: subjectFilter === 'beauty' }" @click="subjectFilter = 'beauty'">美女</button>
              <button type="button" class="pill" :class="{ active: subjectFilter === 'handsome' }" @click="subjectFilter = 'handsome'">帅哥</button>
              <button type="button" class="pill" :class="{ active: subjectFilter === 'animal' }" @click="subjectFilter = 'animal'">动物</button>
              <button type="button" class="pill" :class="{ active: subjectFilter === 'white_model' }" @click="subjectFilter = 'white_model'">白模视频</button>
              <button type="button" class="pill" :class="{ active: subjectFilter === 'wuxia' }" @click="subjectFilter = 'wuxia'">武侠</button>
              <button type="button" class="pill" :class="{ active: subjectFilter === 'action' }" @click="subjectFilter = 'action'">动作</button>
              <button type="button" class="pill" :class="{ active: subjectFilter === 'scifi_fantasy' }" @click="subjectFilter = 'scifi_fantasy'">科幻奇幻</button>
              <button type="button" class="pill" :class="{ active: subjectFilter === 'dance' }" @click="subjectFilter = 'dance'">舞蹈</button>
              <button type="button" class="pill" :class="{ active: subjectFilter === 'drama' }" @click="subjectFilter = 'drama'">剧情</button>
              <span class="filter-sep" />
              <button type="button" class="pill" :class="{ active: layoutFilter === 'all' }" @click="layoutFilter = 'all'">全部形态</button>
              <button type="button" class="pill" :class="{ active: layoutFilter === 'single' }" @click="layoutFilter = 'single'">单图</button>
              <button type="button" class="pill" :class="{ active: layoutFilter === 'multi' }" @click="layoutFilter = 'multi'">多图</button>
              <span class="filter-sep" />
              <button type="button" class="pill" :class="{ active: verifyFilter === 'all' }" @click="verifyFilter = 'all'">全部状态</button>
              <button type="button" class="pill" :class="{ active: verifyFilter === 'verified' }" @click="verifyFilter = 'verified'">已验证</button>
              <button type="button" class="pill" :class="{ active: verifyFilter === 'unverified' }" @click="verifyFilter = 'unverified'">未验证</button>
            </template>
          </div>
        </div>

        <div v-if="!items.length" class="g-feedback">
          {{ isKnowledge ? "暂无已收录的知识库条目。向个人助理发送 GitHub 推荐、Skill 介绍、工作流或行业文章链接，系统会自动识别并沉淀到这里。" : `暂无已沉淀的${mediaLabel}作品。通过个人助理生成并确认发布后，这里会以瀑布流自动展示。` }}
        </div>
        <div v-else-if="!filtered.length" class="g-feedback">没有匹配的内容，请调整筛选条件。</div>
        <div v-else-if="isKnowledge" class="k-grid">
          <article
            v-for="item in filtered"
            :key="item.resourceId"
            class="k-card"
            @click="navigate(`${listBasePath}/${encodeURIComponent(item.resourceId)}`)"
          >
            <div v-if="knowledgeCoverUrl(item)" class="k-card-cover">
              <img :src="knowledgeCoverUrl(item)" :alt="item.title" loading="lazy" decoding="async" />
            </div>
            <div v-else class="k-card-visual" :class="extractGithubRepo(item.prompt || '') ? 'is-github' : 'is-x'">
              <div class="k-vis-top">
                <span class="k-vis-tag">{{ extractGithubRepo(item.prompt || '') ? "GITHUB 开源" : "X 推文精选" }}</span>
                <span class="k-vis-icon">{{ extractGithubRepo(item.prompt || '') ? "GH" : "𝕏" }}</span>
              </div>
              <div class="k-vis-main">
                <template v-if="extractGithubRepo(item.prompt || '')">
                  <span class="k-vis-owner">{{ extractGithubRepo(item.prompt || '').owner }} /</span>
                  <strong class="k-vis-repo">{{ extractGithubRepo(item.prompt || '').repo }}</strong>
                </template>
                <strong v-else class="k-vis-repo">{{ item.title }}</strong>
              </div>
            </div>
            <div class="k-card-body">
              <div class="k-card-meta">
                <span class="tag-chip green">{{ subjectLabels[item.subjectCategory] || "开源/Skill" }}</span>
                <span v-if="item.videoUrl || Number(item.itemCount || 1) > 1" class="tag-chip blue">
                  {{ item.videoUrl ? "▶ 视频" : "" }}{{ item.videoUrl && Number(item.itemCount || 1) > 1 ? " · " : "" }}{{ Number(item.itemCount || 1) > 1 ? `${Number(item.itemCount) - 1} 套图词` : "" }}
                </span>
                <span class="k-card-author">{{ item.sourceAuthor || "知识摘录" }}</span>
              </div>
              <h3 class="k-card-title">{{ item.title }}</h3>
              <p class="k-card-summary">{{ item.analysisSummary || (item.prompt || "").slice(0, 160) }}</p>
              <div class="k-card-footer">
                <a
                  v-if="item.sourceUrl"
                  class="k-source-link"
                  :href="item.sourceUrl"
                  target="_blank"
                  rel="noreferrer"
                  @click.stop
                >
                  查看原帖 ↗
                </a>
                <span v-else class="k-source-muted">{{ item.modelName || "知识沉淀" }}</span>
                <div v-if="item.canEdit" class="m-more-wrap" @click.stop>
                  <button
                    type="button"
                    class="k-more-btn"
                    aria-label="更多操作"
                    :aria-expanded="openMenuId === item.resourceId"
                    :disabled="deletingCardId === item.resourceId"
                    @click.stop="toggleCardMenu(item.resourceId)"
                  >
                    <svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true">
                      <circle cx="5" cy="12" r="2" />
                      <circle cx="12" cy="12" r="2" />
                      <circle cx="19" cy="12" r="2" />
                    </svg>
                  </button>
                  <div v-if="openMenuId === item.resourceId" class="m-card-menu" role="menu">
                    <button
                      type="button"
                      class="m-menu-item danger"
                      role="menuitem"
                      :disabled="deletingCardId === item.resourceId"
                      @click.stop="deleteCardFromList(item)"
                    >
                      {{ deletingCardId === item.resourceId ? "删除中…" : "删除" }}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </article>
        </div>
        <template v-else>
          <div class="masonry">
            <div v-for="(colItems, colIdx) in masonryColumns" :key="colIdx" class="masonry-col">
              <article
                v-for="item in colItems"
                :key="item.resourceId"
                class="m-card"
                @click="navigate(`${listBasePath}/${encodeURIComponent(item.resourceId)}`)"
              >
                <div class="m-media" :style="cardAspectStyle(item)">
                  <img :src="withImgParams(item.imageUrl || controlApi.creativeResourceImageUrl(item.resourceId), item.imageSha256, 480)" :alt="item.title" loading="lazy" decoding="async" @error="retryCardImage" />
                  <div class="m-top-badges">
                    <span class="kind-badge badge-subj">{{ subjectLabels[item.subjectCategory] || "美女" }}</span>
                    <span v-if="cardBadge(item)" class="kind-badge" :class="cardBadge(item).cls">{{ cardBadge(item).text }}</span>
                  </div>
                  <div class="m-bottom-overlay">
                    <h3 class="m-title">{{ item.title }}</h3>
                    <div class="m-sub">
                      <span>{{ item.modelName || mediaLabel }}<template v-if="item.aspectRatio"> · {{ item.aspectRatio }}</template></span>
                      <div class="m-sub-right">
                        <span class="m-author">{{ item.sourceAuthor || "" }}</span>
                        <div v-if="item.canEdit" class="m-more-wrap" @click.stop>
                          <button
                            type="button"
                            class="m-more-btn"
                            aria-label="更多操作"
                            :aria-expanded="openMenuId === item.resourceId"
                            :disabled="deletingCardId === item.resourceId"
                            @click.stop="toggleCardMenu(item.resourceId)"
                          >
                            <svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true">
                              <circle cx="5" cy="12" r="2" />
                              <circle cx="12" cy="12" r="2" />
                              <circle cx="19" cy="12" r="2" />
                            </svg>
                          </button>
                          <div v-if="openMenuId === item.resourceId" class="m-card-menu" role="menu">
                            <button
                              type="button"
                              class="m-menu-item danger"
                              role="menuitem"
                              :disabled="deletingCardId === item.resourceId"
                              @click.stop="deleteCardFromList(item)"
                            >
                              {{ deletingCardId === item.resourceId ? "删除中…" : "删除" }}
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </article>
            </div>
          </div>
          <div v-if="hasMoreItems" ref="loadMoreSentinel" class="load-more-bar">
            <span class="load-more-hint">已加载 {{ visibleItems.length }} / {{ filtered.length }} 组</span>
            <button type="button" class="g-btn" @click="loadMore">加载更多</button>
          </div>
        </template>
      </template>
    </div>
  </div>
</template>

<style>
.hub-main:has(.gallery-page) {
  padding: 0 !important;
}
.hub-main:has(.gallery-page.is-detail) {
  height: 100vh;
  overflow: hidden;
}
</style>

<style scoped src="../asset-cards.css"></style>
<style scoped>
.gallery-page { min-width: 0; display: flex; flex-direction: column; width: 100%; }
.gallery-page.is-detail { height: 100vh; overflow: hidden; }

/* Unified Breadcrumb Bar */
.vf-breadcrumb-bar {
  position: sticky; top: 0; z-index: 20; flex: 0 0 auto;
  min-height: 52px; padding: 8px 24px;
  background: var(--panel);
  border-bottom: 1px solid var(--line);
  display: flex; align-items: center; justify-content: space-between; gap: 14px;
}
.vf-breadcrumbs { display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--muted); min-width: 0; }
.vf-breadcrumbs button {
  border: 0; background: transparent; color: var(--muted); cursor: pointer;
  padding: 3px 6px; border-radius: 6px; font-size: 13px; font-weight: 500;
}
.vf-breadcrumbs button:hover { color: var(--green); background: rgba(8, 126, 96, .08); }
.vf-breadcrumbs .sep { color: var(--line-strong, var(--line)); font-weight: 700; }
.vf-breadcrumbs .crumb-current { color: var(--paper); font-weight: 650; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 480px; }
.vf-crumb-actions { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }
.crumb-count { font-size: 12px; color: var(--muted); }

.gallery-body { padding: 16px 24px 32px; width: 100%; max-width: none; }
.gallery-page.is-detail .gallery-body {
  flex: 1; min-height: 0; padding: 14px 20px; display: flex; overflow: hidden;
}

/* Buttons */
.g-btn {
  height: 34px; padding: 0 13px; border-radius: 8px; font-size: 12.5px; font-weight: 600;
  border: 1px solid var(--line-strong, var(--line)); background: var(--panel); color: var(--paper);
  cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  text-decoration: none; transition: border-color .14s, color .14s, background .14s;
}
.g-btn:hover:not(:disabled) { border-color: var(--green); color: var(--green); }
.g-btn:disabled { opacity: .42; cursor: not-allowed; }
.g-btn.primary { background: var(--green); border-color: var(--green); color: #fff; }
.g-btn.primary:hover { filter: brightness(1.06); color: #fff; }
.g-btn.small { height: 28px; padding: 0 10px; font-size: 12px; }
.g-btn.danger { color: var(--coral, #d1434f); border-color: rgba(209, 67, 79, .38); }
.g-btn.danger:hover { border-color: var(--coral, #d1434f); background: rgba(209, 67, 79, .08); color: var(--coral, #d1434f); }

/* Filter Bar */
.filter-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 18px; }
.filter-left { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }

.pill {
  height: 32px; padding: 0 13px; border-radius: 999px;
  border: 1px solid var(--line); background: var(--panel); color: var(--muted);
  font-size: 12.5px; font-weight: 500; cursor: pointer;
}
.pill:hover { color: var(--paper); border-color: var(--line-strong, var(--line)); }
.pill.active { border-color: var(--green); color: var(--green); background: rgba(8, 126, 96, .1); font-weight: 650; }

/* Masonry Waterfall (stable explicit flex columns) */
.masonry { display: flex; align-items: flex-start; gap: 16px; width: 100%; }
.masonry-col { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; gap: 16px; }





.m-top-badges { position: absolute; top: 10px; left: 10px; right: 10px; display: flex; justify-content: space-between; pointer-events: none; }
.filter-sep { width: 1px; height: 20px; background: var(--line); margin: 0 4px; }
.kind-badge { padding: 3px 9px; border-radius: 6px; font-size: 11px; font-weight: 650; color: #fff; backdrop-filter: blur(8px); }
.badge-subj { background: rgba(16, 24, 20, .72); }
.badge-multi { background: rgba(37, 99, 235, .88); }
.badge-video { background: rgba(16, 185, 129, .9); }


.m-sub { font-size: 11.5px; color: rgba(255,255,255,.84); display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.m-sub-right { display: inline-flex; align-items: center; gap: 6px; flex-shrink: 0; }
.m-author { max-width: 110px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.m-more-wrap { position: relative; display: inline-flex; align-items: center; }
.m-more-btn {
  width: 24px; height: 24px; padding: 0; border-radius: 999px;
  border: 1px solid rgba(255,255,255,.22); background: rgba(12, 18, 15, .62); color: #fff;
  cursor: pointer; display: inline-flex; align-items: center; justify-content: center;
  backdrop-filter: blur(6px); transition: background .14s, border-color .14s;
}
.m-more-btn:hover { background: rgba(12, 18, 15, .92); border-color: rgba(255,255,255,.55); }
.m-card-menu {
  position: absolute; right: 0; bottom: calc(100% + 6px); z-index: 30;
  min-width: 88px; padding: 4px; border-radius: 8px;
  background: var(--panel, #161d1a); border: 1px solid var(--line-strong, rgba(255,255,255,.16));
  box-shadow: 0 10px 26px rgba(0, 0, 0, .38);
}
.m-menu-item {
  width: 100%; padding: 6px 10px; border: 0; border-radius: 6px;
  background: transparent; color: var(--paper, #fff); font-size: 12.5px; font-weight: 600;
  text-align: left; cursor: pointer; white-space: nowrap;
}
.m-menu-item.danger { color: var(--coral, #e0525e); }
.m-menu-item.danger:hover { background: rgba(224, 82, 94, .14); }

/* Detail Layout */
.detail-layout { flex: 1; min-height: 0; width: 100%; display: grid; grid-template-columns: minmax(0, 1fr) 440px; gap: 18px; align-items: stretch; }
@media (max-width: 1080px) {
  .gallery-page.is-detail { height: auto; overflow: visible; }
  .gallery-page.is-detail .gallery-body { overflow: visible; }
  .detail-layout { grid-template-columns: 1fr; }
}

.stage-card {
  height: 100%; min-height: 0; display: flex; flex-direction: column;
  background: var(--panel); border: 1px solid var(--line); border-radius: 12px; overflow: hidden;
  box-shadow: 0 6px 24px rgba(16, 24, 20, .06);
}
.stage-toolbar {
  flex: 0 0 auto;
  padding: 10px 16px; border-bottom: 1px solid var(--line);
  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px;
}
.stage-title-wrap { display: flex; align-items: center; gap: 10px; min-width: 0; }
.stage-title-wrap h2 { margin: 0; font-size: 15.5px; font-weight: 700; color: var(--paper); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.stage-submeta { font-size: 12px; color: var(--muted); font-weight: 600; }

.stage-canvas {
  flex: 1; min-height: 0; overflow: hidden;
  background: #101513; padding: 14px;
  display: flex; align-items: center; justify-content: center; position: relative;
}
.stage-img-link { height: 100%; width: 100%; display: flex; align-items: center; justify-content: center; }
.stage-single-img { max-height: 100%; max-width: 100%; width: auto; height: auto; object-fit: contain; border-radius: 8px; box-shadow: 0 12px 36px rgba(0,0,0,.45); display: block; }
.stage-nav-btn {
  position: absolute; top: 50%; transform: translateY(-50%);
  width: 40px; height: 40px; padding: 0; border-radius: 999px;
  border: 1px solid rgba(255,255,255,.22); background: rgba(12, 18, 15, .74); color: #fff;
  cursor: pointer; display: flex; align-items: center; justify-content: center;
  backdrop-filter: blur(6px); line-height: 0;
}
.stage-nav-btn svg { display: block; flex: none; }
.stage-nav-btn:hover { background: var(--green); border-color: var(--green); }
.stage-nav-btn.prev { left: 16px; }
.stage-nav-btn.next { right: 16px; }
.stage-counter {
  position: absolute; bottom: 14px; right: 16px;
  padding: 4px 10px; border-radius: 999px; background: rgba(12, 18, 15, .78); color: #edf5f0;
  font-size: 12px; font-weight: 600;
}

.filmstrip {
  padding: 12px 16px; border-top: 1px solid var(--line); background: var(--panel-raised);
  display: flex; gap: 10px; overflow-x: auto;
}
.thumb-item {
  flex: 0 0 auto; width: 126px; padding: 0; text-align: left;
  border: 2px solid transparent; border-radius: 9px; background: var(--panel);
  overflow: hidden; cursor: pointer; display: flex; flex-direction: column;
}
.thumb-item.active { border-color: var(--green); }
.thumb-item img { width: 100%; height: 88px; object-fit: cover; display: block; }
.thumb-meta { padding: 6px 8px; font-size: 11px; line-height: 1.3; }
.thumb-meta strong { display: block; color: var(--paper); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.thumb-meta span { color: var(--muted); font-size: 10.5px; }

/* Right Info Column (strictly follows Hub Light/Dark CSS vars) */
.info-col { height: 100%; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 10px; }
.info-card {
  background: var(--panel); border: 1px solid var(--line); border-radius: 12px;
  padding: 13px 14px; box-shadow: 0 4px 16px rgba(16, 24, 20, .05);
}
.info-card.edit-highlight { border-color: var(--violet, #7c3aed); }
.info-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; }
.info-head h3 { margin: 0; font-size: 13.5px; font-weight: 700; color: var(--paper); }

.tag-chip { font-size: 11px; font-weight: 650; padding: 2px 9px; border-radius: 999px; background: var(--panel-raised); color: var(--muted); }
.tag-chip.green { background: rgba(8, 126, 96, .12); color: var(--green); }
.subj-select { border: 1px solid rgba(8, 126, 96, .28); cursor: pointer; outline: none; font: inherit; font-size: 11px; font-weight: 650; padding: 2px 8px; }
.subj-select:hover:not(:disabled) { border-color: var(--green); }
.k-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 16px; }
.k-card { display: flex; flex-direction: column; border: 1px solid var(--border); border-radius: 14px; background: var(--surface, #fff); overflow: hidden; cursor: pointer; transition: transform .15s ease, box-shadow .15s ease, border-color .15s ease; }
.k-card:hover { transform: translateY(-2px); border-color: rgba(8, 126, 96, .42); box-shadow: 0 10px 24px rgba(15, 23, 42, .08); }
.k-card-cover { width: 100%; height: 156px; overflow: hidden; background: var(--panel-raised); border-bottom: 1px solid var(--border); }
.k-card-cover img { width: 100%; height: 100%; object-fit: cover; display: block; }
.k-card-body { display: flex; flex-direction: column; gap: 10px; padding: 16px; flex: 1; }
.k-card-meta { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.k-card-author { font-size: 12px; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.k-card-title { margin: 0; font-size: 15px; line-height: 1.45; font-weight: 650; color: var(--ink); }
.k-card-summary { margin: 0; font-size: 13px; line-height: 1.6; color: var(--muted); display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; flex: 1; }
.k-card-footer { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding-top: 8px; border-top: 1px solid var(--border); }
.k-source-link { font-size: 12px; font-weight: 600; color: var(--green); text-decoration: none; }
.k-source-link:hover { text-decoration: underline; }
.k-source-muted { font-size: 12px; color: var(--muted); }
.k-more-btn { display: inline-flex; align-items: center; justify-content: center; width: 26px; height: 26px; border: 0; border-radius: 6px; background: transparent; color: var(--muted); cursor: pointer; }
.k-more-btn:hover { background: var(--panel-raised); color: var(--ink); }
.knowledge-reader { padding: 24px 32px; display: flex; flex-direction: column; gap: 18px; max-height: 78vh; overflow-y: auto; background: #ffffff; color: #1e293b; }
.kb-hero-bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding-bottom: 12px; border-bottom: 1px solid #e2e8f0; }
.kb-meta-pill { font-size: 13px; font-weight: 600; color: #475569; }
.kb-hero-actions { display: flex; align-items: center; gap: 8px; }
.knowledge-cover-link { display: block; border-radius: 12px; overflow: hidden; border: 1px solid #e2e8f0; background: #f8fafc; }
.knowledge-cover-img { width: 100%; max-height: 360px; object-fit: cover; display: block; }
.kb-gh-card { display: block; border-radius: 12px; overflow: hidden; border: 1px solid #e2e8f0; background: #f8fafc; text-decoration: none; transition: border-color .15s ease, box-shadow .15s ease; }
.kb-gh-card:hover { border-color: #087e60; box-shadow: 0 8px 20px rgba(15, 23, 42, .08); }
.kb-gh-img { width: 100%; max-height: 340px; object-fit: cover; display: block; background: #f1f5f9; }
.kb-gh-bar { display: flex; align-items: center; justify-content: space-between; padding: 10px 14px; background: #ffffff; border-top: 1px solid #e2e8f0; }
.kb-gh-name { font-size: 13px; font-weight: 650; color: #0f172a; }
.kb-gh-go { font-size: 12px; font-weight: 600; color: #087e60; }
.vf-share-card { display: flex; flex-direction: column; justify-content: space-between; border-radius: 14px; overflow: hidden; border: 1px solid #dbe4e0; background: radial-gradient(circle at 1px 1px, rgba(15,23,42,.06) 1px, transparent 0) 0 0 / 22px 22px, linear-gradient(135deg, #ffffff 0%, #f3f8f5 100%); text-decoration: none; color: #0f172a; border-bottom: 6px solid #087e60; transition: transform .15s ease, box-shadow .15s ease, border-color .15s ease; }
.vf-share-card:hover { transform: translateY(-1px); border-color: #087e60; box-shadow: 0 12px 28px rgba(15, 23, 42, .08); }
.vf-sc-main { display: flex; align-items: flex-start; justify-content: space-between; gap: 20px; padding: 24px 26px 18px; }
.vf-sc-left { display: flex; flex-direction: column; gap: 10px; min-width: 0; flex: 1; }
.vf-sc-badge { align-self: flex-start; font-size: 11px; font-weight: 700; letter-spacing: .04em; padding: 4px 10px; border-radius: 999px; background: rgba(8, 126, 96, .12); color: #087e60; }
.vf-sc-repo { display: flex; flex-direction: column; gap: 2px; }
.vf-sc-owner { font-size: 16px; font-weight: 500; color: #64748b; }
.vf-sc-name { font-size: 28px; line-height: 1.22; font-weight: 800; color: #0f172a; word-break: break-word; }
.vf-sc-xtitle { margin: 0; font-size: 23px; line-height: 1.35; font-weight: 800; color: #0f172a; }
.vf-sc-desc { margin: 0; font-size: 14px; line-height: 1.65; color: #475569; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
.vf-sc-emblem { flex-shrink: 0; width: 84px; height: 84px; border-radius: 18px; background: #0f172a; color: #ffffff; display: flex; align-items: center; justify-content: center; font-size: 38px; font-weight: 800; box-shadow: 0 8px 18px rgba(15, 23, 42, .16); }
.vf-sc-emblem.is-x { background: linear-gradient(135deg, #087e60, #0f172a); }
.vf-sc-foot { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 11px 26px; background: rgba(255, 255, 255, .86); border-top: 1px solid #e2e8f0; font-size: 12.5px; color: #475569; }
.vf-sc-brand { font-weight: 700; color: #087e60; white-space: nowrap; }
.k-card-visual { height: 148px; padding: 14px 16px; display: flex; flex-direction: column; justify-content: space-between; background: radial-gradient(circle at 1px 1px, rgba(15,23,42,.06) 1px, transparent 0) 0 0 / 18px 18px, linear-gradient(135deg, #ffffff 0%, #f1f7f4 100%); border-bottom: 4px solid #087e60; }
.k-card-visual.is-github { border-bottom-color: #0f172a; }
.k-vis-top { display: flex; align-items: center; justify-content: space-between; }
.k-vis-tag { font-size: 10.5px; font-weight: 700; letter-spacing: .04em; padding: 3px 8px; border-radius: 999px; background: rgba(8, 126, 96, .12); color: #087e60; }
.k-vis-icon { width: 30px; height: 30px; border-radius: 8px; background: #0f172a; color: #fff; font-size: 13px; font-weight: 800; display: inline-flex; align-items: center; justify-content: center; }
.k-card-visual.is-x .k-vis-icon { background: #087e60; }
.k-vis-main { display: flex; flex-direction: column; gap: 2px; }
.k-vis-owner { font-size: 12px; color: #64748b; }
.k-vis-repo { font-size: 17px; line-height: 1.3; font-weight: 800; color: #0f172a; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.unfurl-stack { display: flex; flex-direction: column; gap: 14px; margin-top: 8px; max-width: 780px; }
.unfurl-card { display: flex; flex-direction: column; border-radius: 14px; overflow: hidden; border: 1px solid #dbe4e0; background: #ffffff; text-decoration: none; color: #0f172a; transition: transform .15s ease, box-shadow .15s ease, border-color .15s ease; }
.unfurl-card:hover { transform: translateY(-1px); border-color: #087e60; box-shadow: 0 10px 24px rgba(15, 23, 42, .08); }
.unfurl-card.is-github { border-bottom: 5px solid #2563eb; }
.uf-gh-body { display: flex; align-items: flex-start; justify-content: space-between; gap: 18px; padding: 20px 22px 12px; }
.uf-gh-info { flex: 1; min-width: 0; }
.uf-gh-title { font-size: 24px; line-height: 1.25; color: #0f172a; word-break: break-word; }
.uf-gh-owner { font-weight: 400; color: #334155; }
.uf-gh-desc { margin: 10px 0 0; font-size: 14px; line-height: 1.55; color: #64748b; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.uf-gh-avatar { width: 76px; height: 76px; border-radius: 14px; object-fit: cover; flex-shrink: 0; border: 1px solid #e2e8f0; }
.uf-gh-stats { display: flex; align-items: center; justify-content: space-between; padding: 8px 22px 14px; }
.uf-gh-nums { display: flex; align-items: center; gap: 22px; }
.uf-stat { display: flex; flex-direction: column; gap: 2px; font-size: 12px; color: #64748b; }
.uf-stat strong { font-size: 14px; color: #0f172a; font-weight: 700; }
.uf-gh-logo { color: #94a3b8; flex-shrink: 0; }
.uf-bar { padding: 7px 14px; background: rgba(15, 23, 42, .84); color: #f8fafc; font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.uf-x-head { display: flex; align-items: center; gap: 10px; padding: 16px 20px 8px; }
.uf-x-avatar { width: 38px; height: 38px; border-radius: 50%; object-fit: cover; border: 1px solid #e2e8f0; }
.uf-x-author { display: flex; flex-direction: column; line-height: 1.3; flex: 1; min-width: 0; }
.uf-x-author strong { font-size: 14px; color: #0f172a; }
.uf-x-author span { font-size: 12.5px; color: #64748b; }
.uf-x-mark { font-size: 20px; font-weight: 800; color: #0f172a; }
.uf-x-text { margin: 0; padding: 4px 20px 12px; font-size: 14px; line-height: 1.65; color: #1e293b; white-space: pre-line; }
.uf-x-img { width: 100%; max-height: 300px; object-fit: cover; display: block; border-top: 1px solid #e2e8f0; }
.uf-x-foot { display: flex; align-items: center; justify-content: space-between; padding: 10px 20px; background: #f8fafc; border-top: 1px solid #e2e8f0; font-size: 12px; color: #64748b; }
.uf-web-body { display: flex; align-items: stretch; justify-content: space-between; gap: 14px; padding: 16px 20px; }
.uf-web-info { display: flex; flex-direction: column; gap: 6px; flex: 1; min-width: 0; }
.uf-web-site { font-size: 11.5px; font-weight: 600; color: #087e60; text-transform: uppercase; }
.uf-web-title { font-size: 15px; color: #0f172a; line-height: 1.4; }
.uf-web-desc { margin: 0; font-size: 13px; color: #64748b; line-height: 1.5; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.uf-web-img { width: 140px; height: 96px; object-fit: cover; border-radius: 8px; flex-shrink: 0; border: 1px solid #e2e8f0; }
.kb-video-wrap { display: flex; justify-content: center; background: #0f172a; border-radius: 12px; overflow: hidden; border: 1px solid #e2e8f0; }
.kb-video-player { width: 100%; max-height: 440px; object-fit: contain; display: block; }
.kb-catalog-section { margin-top: 8px; display: flex; flex-direction: column; gap: 14px; }
.kb-catalog-heading { margin: 0; font-size: 17px; font-weight: 700; color: #0f172a; padding-left: 10px; border-left: 3px solid #087e60; }
.kb-catalog-list { display: flex; flex-direction: column; gap: 16px; }
.kb-cat-card { display: grid; grid-template-columns: 200px 1fr; gap: 18px; padding: 16px; border: 1px solid #e2e8f0; border-radius: 14px; background: #f8fafc; }
.kb-cat-img-wrap { display: block; border-radius: 10px; overflow: hidden; border: 1px solid #dbe4e0; background: #ffffff; aspect-ratio: 3 / 4; }
.kb-cat-img { width: 100%; height: 100%; object-fit: cover; object-position: top center; display: block; }
.kb-cat-body { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.kb-cat-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.kb-cat-titles { display: flex; align-items: center; gap: 8px; font-size: 16px; color: #0f172a; }
.kb-cat-idx { font-size: 12px; font-weight: 700; padding: 2px 8px; border-radius: 999px; background: rgba(8, 126, 96, .12); color: #087e60; }
.kb-cat-step { font-size: 12px; color: #64748b; }
.kb-cat-note { margin: 0; font-size: 13px; line-height: 1.6; color: #475569; }
.kb-cat-prompt { margin: 0; padding: 12px 14px; border-radius: 10px; border: 1px solid #e2e8f0; background: #ffffff; color: #1e293b; font-family: inherit; font-size: 13px; line-height: 1.7; white-space: pre-wrap; word-break: break-word; }
@media (max-width: 720px) { .kb-cat-card { grid-template-columns: 1fr; } }
.kb-editor { width: 100%; min-height: 420px; padding: 14px; border: 1px solid #cbd5e1; border-radius: 10px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 13px; line-height: 1.7; color: #0f172a; background: #f8fafc; resize: vertical; }
.kb-article { font-size: 15px; line-height: 1.85; color: #1e293b; max-width: 780px; }
.kb-article :deep(.kb-h) { margin: 22px 0 10px; font-weight: 700; color: #0f172a; line-height: 1.4; }
.kb-article :deep(.kb-h2) { font-size: 20px; padding-bottom: 6px; border-bottom: 1px solid #e2e8f0; }
.kb-article :deep(.kb-h3) { font-size: 17px; padding-left: 10px; border-left: 3px solid #087e60; }
.kb-article :deep(.kb-h4) { font-size: 15px; color: #334155; }
.kb-article :deep(.kb-p) { margin: 10px 0; color: #1e293b; }
.kb-article :deep(.kb-ul), .kb-article :deep(.kb-ol) { margin: 10px 0 14px; padding-left: 22px; color: #1e293b; }
.kb-article :deep(li) { margin: 6px 0; }
.kb-article :deep(strong) { color: #0f172a; font-weight: 650; }
.kb-article :deep(.kb-quote) { margin: 14px 0; padding: 10px 14px; border-left: 3px solid #087e60; background: #f1f5f9; border-radius: 0 8px 8px 0; color: #334155; }
.kb-article :deep(.kb-code) { padding: 2px 6px; border-radius: 5px; background: #f1f5f9; color: #0f766e; font-size: 13px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
.kb-article :deep(.kb-pre) { margin: 14px 0; padding: 14px 16px; border-radius: 10px; background: #0f172a; color: #e2e8f0; overflow-x: auto; font-size: 13px; line-height: 1.6; }
.kb-article :deep(.kb-link) { color: #087e60; font-weight: 500; text-decoration: none; word-break: break-all; }
.kb-article :deep(.kb-link:hover) { text-decoration: underline; }
.kb-article :deep(.kb-figure) { margin: 18px 0; padding: 10px; border-radius: 12px; background: #f8fafc; border: 1px solid #e2e8f0; }
.kb-article :deep(.kb-figure-link) { display: block; overflow: hidden; border-radius: 8px; }
.kb-article :deep(.kb-figure-img) { width: 100%; max-height: 540px; object-fit: contain; display: block; border-radius: 8px; background: #fff; }
.kb-article :deep(.kb-figcaption) { margin-top: 8px; font-size: 13px; color: #64748b; text-align: center; line-height: 1.5; }
.kb-article :deep(.kb-hr) { margin: 20px 0; border: 0; border-top: 1px solid #e2e8f0; }
.kb-article :deep(.kb-table-wrap) { margin: 16px 0; overflow-x: auto; border: 1px solid #e2e8f0; border-radius: 10px; background: #fff; }
.kb-article :deep(.kb-table) { width: 100%; border-collapse: collapse; font-size: 14px; line-height: 1.6; }
.kb-article :deep(.kb-table th), .kb-article :deep(.kb-table td) { padding: 10px 14px; border-bottom: 1px solid #e2e8f0; }
.kb-article :deep(.kb-table th) { background: #f8fafc; font-weight: 650; color: #0f172a; }
.kb-article :deep(.kb-table tbody tr:last-child td) { border-bottom: 0; }
.kb-summary-box { margin: 0; font-size: 13.5px; line-height: 1.75; color: var(--ink); }
.kb-links-list { display: flex; flex-direction: column; gap: 8px; }
.kb-ext-item { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 10px; border-radius: 8px; border: 1px solid var(--border); background: var(--panel-raised); color: var(--green); font-size: 12.5px; text-decoration: none; }
.kb-ext-item:hover { border-color: var(--green); }
.kb-ext-url { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tag-chip.amber { background: rgba(217, 119, 6, .14); color: #b45309; }
.tag-chip.blue { background: rgba(37, 99, 235, .12); color: var(--blue, #2563eb); }
.tag-chip.violet { background: rgba(124, 58, 237, .12); color: var(--violet, #7c3aed); }
.badge-unverified { background: rgba(217, 119, 6, .88) !important; color: #fff !important; }

.prompt-box {
  margin: 0; background: var(--panel-raised); border: 1px solid var(--line); border-radius: 8px;
  padding: 10px 12px; font-family: inherit; font-size: 12.5px; line-height: 1.62; color: var(--paper);
  white-space: pre-wrap; word-break: break-word;
}
.prompt-box.compact { font-size: 12.5px; color: var(--muted-strong, var(--muted)); }
.item-note { margin-top: 10px; font-size: 12px; color: var(--green); background: rgba(8, 126, 96, .08); padding: 8px 10px; border-radius: 8px; }

.param-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.param-cell { background: var(--panel-raised); border: 1px solid var(--line); border-radius: 8px; padding: 8px 10px; }
.param-cell small { display: block; font-size: 10.5px; color: var(--muted); margin-bottom: 2px; }
.param-cell strong { font-size: 12.5px; color: var(--paper); word-break: break-word; }

.source-list { display: flex; flex-direction: column; gap: 8px; font-size: 12.5px; }
.source-row { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
.source-row span { color: var(--muted); flex-shrink: 0; }
.source-row strong { color: var(--paper); }
.source-row a { color: var(--green); text-decoration: none; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.source-row code { font-size: 11.5px; color: var(--paper); background: var(--panel-raised); padding: 2px 6px; border-radius: 4px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.action-row { display: flex; gap: 8px; margin-top: 12px; }
.action-row .g-btn { flex: 1; }

.g-feedback {
  min-height: 180px; padding: 28px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px;
  border: 1px solid var(--line); border-radius: 12px; background: var(--panel); color: var(--muted); text-align: center;
}
.g-feedback-actions { display: flex; gap: 10px; }
.load-more-bar {
  display: flex; align-items: center; justify-content: center; gap: 12px;
  padding: 20px 0 28px; color: var(--muted); font-size: 13px;
}
.load-more-hint { color: var(--muted); }
</style>
