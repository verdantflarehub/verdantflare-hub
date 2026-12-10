<script setup>
import { computed, onMounted, ref } from "vue";
import { controlApi } from "../api/control";
import { navigate } from "../router";
import definitions from "../data/yingge-styles.json";

const props = defineProps({ path: { type: String, required: true } });
const home = "/prompts/styles";
const search = ref("");
const loading = ref(true);
const error = ref(false);
const catalog = ref([]);
const active = computed(() => catalog.value.find(s => props.path === home + "/" + s.id));
const selected = ref(0);
const mode = ref("前后对照");
const split = ref(50);
const shot = computed(() => active.value?.shots[selected.value]);
const matches = computed(() => catalog.value.filter(s => [s.name, ...s.tags].join(" ").includes(search.value.trim())));

async function load() {
  loading.value = true;
  error.value = false;
  try {
    const list = await controlApi.listCreativeResources({ mediaType: "image" });
    const styles = [];
    for (const style of definitions) {
      const cover = style.shots[0].result;
      const record = list.items.find(item => item.imageSha256 === cover && item.title === style.name);
      if (!record) continue;
      const detail = await controlApi.getCreativeResource(record.resourceId);
      const images = new Map(detail.items.map(item => [item.imageSha256, item.imageUrl]));
      images.set(detail.imageSha256, detail.imageUrl);
      const shots = style.shots.map(s => ({ ...s, base: images.get(s.base), result: images.get(s.result) }));
      if (shots.every(s => s.base && s.result)) styles.push({ ...style, shots });
    }
    catalog.value = styles;
  } catch {
    error.value = true;
  } finally {
    loading.value = false;
  }
}
function choose(index) {
  selected.value = index;
  split.value = 50;
  mode.value = "前后对照";
}
onMounted(load);
</script>

<template>
  <section class="yingge">
    <header v-if="path === home"><h1>映格</h1><input class="search-input" v-model="search" type="search" placeholder="搜索名称或标签" aria-label="搜索风格"></header>
    <nav v-else><a :href="home" @click.prevent="navigate(home)">映格</a><template v-if="active"> / {{ active.name }}</template></nav>
    <p v-if="loading" role="status">加载中…</p>
    <p v-else-if="error" role="alert">风格加载失败 <button @click="load">重试</button></p>
    <template v-else-if="path === home">
      <div v-if="matches.length" class="style-grid">
        <a v-for="s in matches" :key="s.id" class="m-card" :href="home + '/' + s.id" @click.prevent="navigate(home + '/' + s.id)">
          <div class="m-media">
            <img :src="s.shots[0].result" alt="">
            <div class="m-bottom-overlay"><h2 class="m-title">{{ s.name }}</h2></div>
          </div>
        </a>
      </div>
      <p v-else>{{ search ? '没有匹配的风格' : '暂无已发布风格' }}</p>
    </template>
    <template v-else-if="active && shot">
      <div class="workspace">
        <article><header><strong>{{ shot.title }}</strong><div><button v-for="m in ['原图','效果图','前后对照']" :key="m" :aria-pressed="mode === m" @click="mode = m">{{ m }}</button></div></header>
          <div class="stage">
            <img :src="shot.base" alt="原图">
            <img v-if="mode !== '原图'" :src="shot.result" alt="风格化效果" :style="{clipPath: mode === '前后对照' ? 'inset(0 '+(100-split)+'% 0 0)' : 'none'}">
            <template v-if="mode === '前后对照'"><i :style="{left:split+'%'}"></i><input v-model.number="split" type="range" min="0" max="100" aria-label="拖动对照"></template>
          </div><a :href="mode === '原图' ? shot.base : shot.result" target="_blank" rel="noopener">查看原尺寸 ↗</a>
        </article>
        <aside><a :href="active.source" target="_blank" rel="noopener">Style 来源参考 ↗</a><p>{{ active.summary }}</p><small>{{ active.tags.join(' · ') }}</small></aside>
      </div>
      <h3>案例 · {{ shot.story }}</h3><div class="shots"><button v-for="(s,i) in active.shots" :key="s.title" :aria-pressed="selected === i" @click="choose(i)"><img :src="s.result" alt="">{{ s.title }}</button></div>
    </template>
    <p v-else>该风格暂不可用</p>
  </section>
</template>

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
.m-media { aspect-ratio: 16 / 9; }
.m-card { text-decoration: none; }
.search-input { min-width: 0; }
</style>
