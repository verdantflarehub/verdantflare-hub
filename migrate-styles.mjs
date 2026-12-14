// Run from a trusted operator environment. Default is read-only.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
const legacy = JSON.parse(readFileSync(new URL("./src/data/yingge-styles.json", import.meta.url)));
const silk = {id:"qiluo-liusha", name:"绮罗流沙", title:"绮罗流沙 · 小月",
  resourceId:"res_2b5478cf652a0cf6a0412ce64f387768", tags:["小月","敦煌","慢门","琵琶"],
  summary:"落日照亮小月的侧脸，慢门追随她的目光，红绫与石青薄纱在风中划出弧线。"};
export function definition(spec, r) {
  if (r.status !== "active" || r.title !== (spec.title || spec.name) ||
      r.imageSha256 !== (spec.cover || spec.shots[0].result) ||
      (spec.resourceId && r.resourceId !== spec.resourceId)) throw Error("作品或封面不匹配");
  const refs = new Map();
  for (const i of r.items) {
    if (!i.itemId || i.resourceId !== r.resourceId || refs.has(i.imageSha256)) throw Error("媒体引用不唯一");
    refs.set(i.imageSha256,{resourceId:r.resourceId,itemId:i.itemId,sha256:i.imageSha256});
  }
  function image(hash) {
    if (!hash || !refs.has(hash)) throw Error("缺少原媒体项");
    return refs.get(hash);
  }
  const words = new Map();
  for(const [,k,v] of r.prompt.matchAll(/^## ([^\n]+)\n([\s\S]*?)(?=^## |(?![\s\S]))/gm)){
    if(words.has(k)) throw Error("重复提示词");
    words.set(k,v.trim());
  }
  const shots = spec.shots.map(({title,story,base,result})=>{
    const prompt=words.get("ChatGPT · "+title);
    const edit=words.get("MJ Edit · "+title);
    if(!prompt || (result && !edit)) throw Error("缺少提示词 "+title);
    const shot={shotId:title.split(" / ")[0],title,story,base:image(base),model:"ChatGPT",
      prompt:[words.get("ChatGPT · 共同约束"),prompt].filter(Boolean).join("\n\n")};
    if(result) shot.edit={image:image(result),prompt:edit,model:"MJ Edit"};
    return shot;
  });
  if(spec.source && (spec.source!==r.sourceUrl || !words.get("MJ · 来源原词"))) throw Error("来源不一致");
  return {styleId:spec.id,name:spec.name,summary:spec.summary,tags:spec.tags,version:"1.0.0",
    audience:r.audience,cover:image(r.imageSha256),shots,
    ...(r.sourceUrl ? {source:r.sourceUrl}:{}),
    ...(spec.source ? {sourcePrompt:words.get("MJ · 来源原词"),
      references:spec.references.map(x=>({title:x.title,image:image(x.sha256)}))}:{})};
}

export function specs(manifest){
  const shots=manifest.shots.map((s,i)=>({title:String(i+1).padStart(2,"0")+" / "+s.name,story:"小月",base:s.sha256}));
  return [...legacy,{...silk,shots,cover:shots[0].base}];
}

async function rpc(method, params){
  const url=new URL(process.env.HUB_MCP_URL);
  if(url.protocol!=="https:" || !process.env.HUB_MCP_BEARER_TOKEN) throw Error("请配置 Hub MCP");
  const res=await fetch(url,{method:"POST",redirect:"error",headers:{Authorization:"Bearer "+process.env.HUB_MCP_BEARER_TOKEN,"Content-Type":"application/json",Accept:"application/json, text/event-stream"},body:JSON.stringify({jsonrpc:"2.0",id:1,method,params})});
  if(!res.ok) throw Error("HTTP "+res.status);
  const {result,error}=await res.json();
  if(error || result.isError) throw Error(error?.message || result.structuredContent?.code || "MCP 调用失败");
  return result;
}
async function call(name,args){
  const r=await rpc("tools/call",{name,arguments:args});
  return r.structuredContent ?? JSON.parse(r.content[0].text);
}
async function main(){
  const apply=process.argv.includes("--apply");
  const tools=(await rpc("tools/list",{})).tools.map(t=>t.name);
  if(apply && !["list","create","get","readiness","publish"].every(op=>tools.includes("style_publish."+op))) throw Error("未发现风格发布工具");
  const definitions=[];
  for(const spec of specs(JSON.parse(readFileSync(process.argv[2],"utf8").replace(/^\uFEFF/,"")))){
    const q=spec.title||spec.name;
    const list=await call("asset_publish.list",{q,status:"active",limit:100});
    const matches=list.items.filter(r=>r.title===q);
    if(list.total>100 || matches.length!==1) throw Error("请核对同名作品 "+q);
    const d=definition(spec,await call("asset_publish.get",{resourceId:matches[0].resourceId}));
    definitions.push(d);
    console.log(d.styleId,d.shots.length,d.shots.filter(x=>x.edit).length);
  }
  if(!apply) return;
  for(const d of definitions){
    const styleId=d.styleId, key="migration-"+createHash("sha256").update(JSON.stringify(d)).digest("hex").slice(0,32);
    const list=await call("style_publish.list",{q:styleId,limit:100});
    if(!list.items.some(x=>x.styleId===styleId)) await call("style_publish.create",{requestId:key+"-create",definition:d});
    const current=await call("style_publish.get",{styleId});
    if(!isDeepStrictEqual(d,current.definition)||current.status==="withdrawn") throw Error("存在不同或已撤回的风格 "+styleId);
    if(current.status==="active" && current.publishedRevision===current.revision) continue;
    if(current.revision!==1 || current.status!=="draft") throw Error("需核对已有修订 "+styleId);
    const check=await call("style_publish.readiness",{styleId});
    if(!check.ready || check.revision!==1) throw Error("预检失败 "+styleId);
    await call("style_publish.publish",{styleId,expectedRevision:1,requestId:key+"-publish"});
    const after=await call("style_publish.get",{styleId});
    if(after.status!=="active"||after.publishedRevision!==2||after.revision!==2) throw Error("发布回读失败 "+styleId);
  }
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) await main();
