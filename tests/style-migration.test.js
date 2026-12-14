import { test } from "node:test";
import assert from "node:assert/strict";
import { definition } from "../migrate-styles.mjs";

const spec = {
  id: "group", name: "组照", cover: "b", summary: "test", tags: ["舞蹈"],
  shots: [{title:"01 / 一", base:"a"}, {title:"03 / 三", base:"b", result:"c"}],
};
const record = {
  title: spec.name, status:"active", audience:"hub_members", resourceId:"r", imageSha256:"b",
  items:["a","b","c"].map(x=>({imageSha256:x,itemId:x,resourceId:"r"})),
  prompt:"## ChatGPT · 共同约束\nidentity\n## ChatGPT · 01 / 一\nfirst\n## ChatGPT · 03 / 三\nlast\n## MJ Edit · 03 / 三\nedit",
};
test("independent cover, ordered sparse shots and mixed mode",()=>{
  const d=definition(spec,record);
  assert.equal(d.cover.itemId,"b");
  assert.deepEqual(d.shots.map(s=>s.shotId),["01","03"]);
  assert.equal(d.shots[0].edit,undefined);
  assert.equal(d.shots[0].prompt,"identity\n\nfirst");
  assert.equal(d.shots[1].edit.image.itemId,"c");
  assert.equal(d.shots[1].edit.prompt,"edit");
});
test("refuse ambiguous or incomplete migration inputs",()=>{
  for(const patch of [{status:"withdrawn"},{imageSha256:"a"},{items:record.items.slice(1)},
    {items:[...record.items,record.items[0]]},{prompt:record.prompt.split("## MJ")[0]}]){
    assert.throws(()=>definition(spec,{...record,...patch}));
  }
});
