<script setup>
import { computed, watch, ref } from "vue";
import { controlApi, controlBase } from "../api/control";
import { navigate } from "../router";


const props = defineProps({ path: { type: String, required: true } });
const home = "/prompts/styles";
const search = ref("");
const loading = ref(true);
const error = ref(false);
const catalog = ref([]);
const active = ref(null);
const selected = ref(0);
const dialog = ref(null);
const promptTitle = ref("");
const promptText = ref("");
function showPrompt(title, text) {
  promptTitle.value = title;
  promptText.value = text;
  dialog.value.showModal();
}
const mode = ref("前后对照");
const split = ref(50);
const shot = computed(() => active.value?.shots[selected.value]);
const matches = computed(() => catalog.value.filter(s => [s.name, ...(s.tags || [])].join(" ").includes(search.value.trim())));

const media = image => `${controlBase}/resources/${encodeURIComponent(image.resourceId)}/items/${encodeURIComponent(image.itemId)}/image`;
const labels = computed(() => shot.value?.edit ? [shot.value.model + " 底图", shot.value.edit.model + " 效果图", "前后对照"] : []);
let generation = 0;
async function load() {
  const current = ++generation;
  loading.value = true;
  error.value = false;
  active.value = null;
  dialog.value?.close();
  promptText.value = "";
  try {
    if (props.path === home) {
      const styles = [];
      while (true) {
        const page = await controlApi.listStyles(styles.length);
        if (current !== generation) return;
        styles.push(...page.items);
        if (!page.items.length || styles.length >= page.total) break;
      }
      catalog.value = styles.map(s => ({...s, id:s.styleId, coverUrl:media(s.cover)}));
    } else {
      const d = await controlApi.getStyle(props.path.slice(home.length + 1));
      if (current !== generation) return;
      active.value = {
        ...d,
        shots: d.shots.map(s => ({...s,base:media(s.base),result:s.edit && media(s.edit.image)})),
        references: (d.references || []).map(r => ({...r,url:media(r.image)})),
      };
      choose(0);
    }
  } catch {
    if (current === generation) error.value = true;
  } finally {
    if (current === generation) loading.value = false;
  }
}
function choose(index) {
  selected.value = index;
  split.value = 50;
  mode.value = shot.value.edit ? "前后对照" : "单图";
}
watch(() => props.path, load, { immediate:true });
</script>

<template>
  <section class="yingge">
    <header class="topline">
      <nav aria-label="面包屑导航">
        <span>灵感资产</span><span>/</span>
        <strong v-if="path === home" aria-current="page">风格</strong>
        <a v-else :href="home" @click.prevent="navigate(home)">风格</a>
        <template v-if="active"><span>/</span><strong aria-current="page">{{ active.name }}</strong></template>
      </nav>
      <input v-if="path === home" class="search-input" v-model="search" type="search" placeholder="搜索名称或标签" aria-label="搜索风格">
    </header>
    <p v-if="loading" role="status">加载中…</p>
    <p v-else-if="error" role="alert">风格加载失败 <button @click="load">重试</button></p>
    <template v-else-if="path === home">
      <div v-if="matches.length" class="style-grid">
        <a v-for="s in matches" :key="s.id" class="m-card" :href="home + '/' + s.id" @click.prevent="navigate(home + '/' + s.id)">
          <div class="m-media">
            <img :src="s.coverUrl" :alt="s.name">
            <div class="m-bottom-overlay"><h2 class="m-title">{{ s.name }}</h2></div>
          </div>
        </a>
      </div>
      <p v-else>{{ search ? '没有匹配的风格' : '暂无已发布风格' }}</p>
    </template>
    <template v-else-if="active && shot">
      <div class="workspace">
        <article><header><strong>{{ shot.title }}</strong><div v-if="shot.edit"><button v-for="m in labels" :key="m" :aria-pressed="mode === m" @click="mode = m">{{ m }}</button></div></header>
          <div class="stage">
            <img :src="shot.base" alt="原图">
            <img v-if="shot.edit && mode !== labels[0]" :src="shot.result" alt="风格化效果" :style="{clipPath: mode === '前后对照' ? 'inset(0 '+(100-split)+'% 0 0)' : 'none'}">
            <template v-if="mode === '前后对照'"><i :style="{left:split+'%'}"></i><input v-model.number="split" type="range" min="0" max="100" aria-label="拖动对照"></template>
          </div><a :href="!shot.edit || mode === labels[0] ? shot.base : shot.result" target="_blank" rel="noopener">查看原尺寸 ↗</a>
      <h3>案例 · {{ shot.story || active.name }}</h3><div class="shots"><button v-for="(s,i) in active.shots" :key="s.shotId" :aria-pressed="selected === i" @click="choose(i)"><img :src="s.result || s.base" :alt="s.title">{{ s.title }}</button></div>
        </article>
        <aside>
          <h3 v-if="active.references.length">参考图</h3>
          <div v-if="active.references.length" class="refs">
            <figure v-for="r in active.references" :key="r.image.sha256">
              <a v-if="r.url" :href="r.url" target="_blank" rel="noopener"><img :src="r.url" :alt="r.title"></a>
              <figcaption>{{ r.title }}</figcaption>
            </figure>
          </div>
          <p>{{ active.summary }}</p><small>{{ (active.tags || []).join(' · ') }}</small>
          <section class="prompt-section"><h3>本镜提示词</h3>
            <button class="prompt-row" @click="showPrompt(shot.title + ' / ' + shot.model, shot.prompt)">{{ shot.model }} · 生成图 <span>查看全文 ↗</span></button>
            <button v-if="shot.edit" class="prompt-row" @click="showPrompt(shot.title + ' / ' + shot.edit.model, shot.edit.prompt)">{{ shot.edit.model }} · 风格化 <span>查看全文 ↗</span></button>
          </section>
          <div class="source-links">
            <button v-if="active.sourcePrompt" @click="showPrompt('来源原词', active.sourcePrompt)">来源原词</button>
            <a v-if="active.source" :href="active.source" target="_blank" rel="noopener">原始 Job ↗</a>
          </div>
        </aside>
      </div>
      <dialog ref="dialog" aria-labelledby="prompt-heading"><form method="dialog"><strong id="prompt-heading">{{ promptTitle }}</strong><button>关闭</button></form><pre>{{ promptText || '暂无提示词' }}</pre></dialog>
    </template>
    <p v-else>该风格暂不可用</p>
  </section>
</template>

<style>
.hub-main:has(.yingge) { padding: 0 !important; }
</style>
<style scoped src="../asset-cards.css"></style>
<style scoped>
.yingge header{display:flex;align-items:center;justify-content:space-between;gap:12px}.yingge nav,.yingge header{margin-bottom:12px}.yingge h1,.yingge h3{margin:10px 0}.shots img{width:100%;display:block;border-radius:6px}.workspace{display:grid;grid-template-columns:minmax(0,1fr) minmax(170px,20%);gap:18px}.workspace article,.workspace aside{min-width:0;padding:12px;border:1px solid #82968950;border-radius:10px}.stage{position:relative;width:100%;height:min(54vh,52vw);background:#18211f}.stage img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain}.stage i{position:absolute;top:0;bottom:0;width:2px;background:white}.stage i::after{content:'↔';position:absolute;top:48%;transform:translateX(-50%);border-radius:50%;padding:4px 8px;background:white;color:#174f42}.stage input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:ew-resize}.stage:focus-within{outline:2px solid #09846d}.shots{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:8px}.yingge button{cursor:pointer}.shots button{padding:4px;text-align:left;border-radius:7px;background:transparent;color:inherit;border:1px solid #82968960}.yingge button[aria-pressed=true]{outline:2px solid #16876a}.yingge small{color:inherit}.yingge article header button{margin-left:5px}@media(max-width:800px){.workspace{grid-template-columns:1fr}.shots{grid-template-columns:repeat(3,minmax(0,1fr))}.stage{height:auto;aspect-ratio:16/9}}
.style-grid {
  display: grid;
  grid-template-columns: repeat(var(--columns, 4), minmax(0, 1fr));
  gap: 16px;
}
@media (max-width: 1360px) { .style-grid { --columns: 3; } }
@media (max-width: 900px) { .style-grid { --columns: 2; } }
@media (max-width: 560px) { .style-grid { --columns: 1; } }
@media (min-width: 1880px) { .style-grid { --columns: 5; } }
@media (min-width: 2400px) { .style-grid { --columns: 6; } }
.m-media { aspect-ratio: 3 / 4; }
.m-media img { object-position: 24% center; }
.m-card { text-decoration: none; }
.search-input { min-width: 0; }

.yingge {padding:0 24px 16px}
.yingge .topline {background:var(--panel);border-bottom:1px solid var(--line);height:52px;margin:0 -24px 16px;padding:0 24px}
.topline nav {display:flex;align-items:center;gap:9px;margin:0;font-size:13px}
.topline a,.source-links a,.workspace article>a {color:var(--green)}
.workspace {grid-template-columns:minmax(0,1fr) clamp(315px,25vw,430px);gap:16px}
.workspace article,.workspace aside {background:var(--panel);border:1px solid var(--line);border-radius:12px}
.workspace aside {align-self:start;padding:16px}
.workspace h3 {font-size:15px}
.workspace article header button,.prompt-row,dialog button {border:0;color:inherit;border-radius:6px;padding:7px 10px;background:var(--bg)}
.workspace article header button[aria-pressed=true] {background:var(--green);color:white;outline:none}
@media (min-width:901px) and (min-height:480px) {
  .yingge:has(.workspace) {
    display:grid;
    height:100dvh;
    grid-template: auto minmax(0,1fr) / minmax(0,1fr);
  }
  .workspace {grid-template-rows:minmax(0,1fr)}
  .workspace article {
    display:grid;
    grid-template: auto minmax(0,1fr) auto auto auto / minmax(0,1fr);
    min-height:0;
  }
  .workspace article>a {justify-self:start}
  .stage {height:auto}
  .shots img {max-height:10dvh}
  .workspace aside {max-height:100%;overflow-y:auto;overflow-wrap:anywhere}
}
.shots img {aspect-ratio:16/9;object-fit:cover}
.refs {display:grid;grid-template-columns:1fr 1fr;gap:12px}
.refs figure {margin:0;min-width:0}
.refs img {width:100%;height:clamp(85px,15vh,175px);object-fit:contain;background:var(--bg);border-radius:7px}
.refs figcaption,.source-links,.workspace small {font-size:12px}
.prompt-section {margin-top:14px;padding-top:8px;border-top:1px solid var(--line)}
.prompt-row,.source-links,dialog form {display:flex;align-items:center;justify-content:space-between;gap:8px}
.prompt-row {width:100%;margin:6px 0}
.prompt-row span,.source-links button {color:var(--green);font-size:12px}
.source-links {margin-top:12px}.source-links button {background:none;border:0;padding:0}
dialog {max-width:min(680px,92vw);max-height:75vh;background:var(--panel);color:var(--paper);border:1px solid var(--line);border-radius:12px;padding:20px}
dialog::backdrop {background:#10251f75}dialog pre {white-space:pre-wrap;overflow-wrap:anywhere;font:14px/1.65 inherit;font-family:inherit}
@media(max-width:900px){.workspace{grid-template-columns:minmax(0,1fr)}.stage{height:auto;aspect-ratio:16/9}.yingge{padding-inline:12px}.yingge .topline{margin-inline:-12px;padding-inline:12px}.search-input{max-width:50%}}
</style>
