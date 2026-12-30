import {useState} from "react";
import {compatible, kreaRoles, withTriggers, type Layer, type LibraryHints} from "./recipe";

const originals = ["Anime in Real", "NIJISIS", "Kasutake", "Masterpiece"];
const mixes = [
  {title:"日系插画", names:originals, weights:[0.42, 0.12, 0.28, 0.18]},
  {title:"清透人像", names:originals, weights:[0.6, 0, 0.26, 0.14]},
  {title:"暗调厚涂", names:originals, weights:[0, 0.52, 0.12, 0.26]},
  {title:"白垩光", names:["wlop_c1-st4000", "light_c1-st2000", "Krea2Rella_c1-st8000",
    "KREA_MIDJ_1", "z3zz4-k2-4_c1-st5000", "si_(wooupp)_000001000"],
    weights:[0.4, 0.4, 0.4, 0.5, 0.55, 0.6]},
  {title:"极光旧梦", names:["Krea_2_in_real_krea2_3320272_epoch_20", "auroraNostalgia(极光旧梦)-AURORAL-1.2_rank128",
    "krea2-masterpieces-v51", "NIJISIS_krea2_V_2", "kieed_v1_epoch20", "lightshadowart_krea2"],
    weights:[0.45, 0.6, 0.4, 0.3, 0.35, 0.08]}, 
  {title:"光影插画", names:["Chiaroscuro","MangaTint","0ttea","yoneyama-mai","krea2-masterpieces","auroraNostalgia","better-expression"], weights:[.35,.20,.45,.15,.35,.55,.45]},
];
const normalize = (s:string) => s.toLowerCase().replace(/[^a-z0-9]/g,"");
export function AnimeMix({files,info,prompt,apply,fetchPair}:{fetchPair:(keys:string[])=>Promise<void>;
  files:string[];info:LibraryHints;prompt:string;apply:(s:string,mix:Layer[])=>void;
}) {
  const [busy,wait]=useState(false),[status,say]=useState("");
  const [index,select] = useState(0);
  const [manual,pick] = useState<Record<string,string>>({});
  const {names,weights} = mixes[index];
  const links:Record<string,string>={"NIJISIS":"nij","NIJISIS_krea2_V_2":"nij","Masterpiece":"master","krea2-masterpieces-v51":"master","krea2-masterpieces":"master"};
  const pair:Record<string,string>={nij:"NIJISIS_krea2_V_2.safetensors",master:"krea2-masterpieces-v51.safetensors"};
  const options = files.filter(f=>compatible(f,info,true) && !/krea2.*style.reference/i.test(f));
  const slots = weights.map((strength,i)=>{
    const matches = index===5 ? [] : options.filter(f=>normalize(f+" "+(info[f]?.title||"")).includes(normalize(names[i])));
    const exact=pair[links[names[i]]];
    const chosen=manual[names[i]]??(options.includes(exact)?exact:matches.length===1?matches[0]:"");
    return {i,strength,file:options.includes(chosen)?chosen:""};
  }).filter(x=>x.strength>0);
  const mix = slots.map(({strength,file},i)=>({strength,file,role:kreaRoles[i]}));
  const partial=mix.filter(l=>l.file).map((l,i)=>({...l,role:kreaRoles[i]}));
  const missing = slots.filter(x=>!x.file);
  const keys=missing.map(x=>links[names[x.i]]).filter(Boolean);
  const duplicate = new Set(partial.map(x=>x.file)).size!==partial.length;
  return <details className="animeMix">
    <summary>二次元 LoRA 组合</summary>
    <select aria-label="选择组合" value={index} disabled={busy} onChange={e=>{say("");select(+e.target.value)}}>
      {mixes.map((m,i)=><option key={i} value={i}>{m.title}</option>)}
    </select>
    {index===5 && <small>部分名称有截断，请手选对应文件。</small>}
    {index===3 && <small>原图参数 · INT8 ConvRot，8 步，Euler / simple，CFG 1，文生图单次采样。套用只改 LoRA 和触发词。</small>}
    <small>示例配方，可替换文件。自由搭配请用上方 LoRA 库，套用后可调权或另存。</small>
    {!!keys.length&&<><small>可下载 {keys.length} 层 · 社区镜像，按名称匹配。其余层需自备，可跳过。</small>
    <button disabled={busy} className="bordered" onClick={async()=>{
      if(!confirm("从 Hugging Face 社区镜像下载并校验以下文件，使用前请核对授权。"+keys.map(k=>pair[k]).join("、")+" · 约 "+Math.ceil(keys.reduce((s,k)=>s+(k==="nij"?457.12:214.76),0))+" MB"))return;
      wait(true);say("下载并校验中…");
      try{await fetchPair(keys);pick(old=>Object.fromEntries(Object.entries(old).filter(([n,v])=>v||!keys.includes(links[n]))));say("下载完成，请套用已选层。")}catch(e){say(String(e))}finally{wait(false)}
    }}>下载并匹配可用层</button></>}
    {status&&<small>{status}</small>}
    {slots.map(({i,strength,file})=><label key={i}>{names[i]} · {strength.toFixed(2)}
      <select value={file} onChange={e=>pick({...manual,[names[i]]:e.target.value})}>
        <option value="">选择本地文件</option>
        {options.map(f=><option key={f}>{f}</option>)}
      </select>
    </label>)}
    {missing.length ? <small>待指定 · {missing.map(x=>names[x.i]).join("、")}。可在高级选项中打开目录并刷新。</small> :
      duplicate ? <small>每个文件只选一次</small> : <small>替换当前组合并补入已知触发词，可撤销。权重可在高级选项中调整。</small>}
    {!!missing.length&&!!partial.length&&<button className="bordered" disabled={duplicate} onClick={()=>apply(withTriggers(prompt,partial,info),partial)}>仅套用已选的 {partial.length} 层</button>}
    <button className="bordered" disabled={!!missing.length||duplicate}
      onClick={()=>apply(withTriggers(prompt,mix,info),mix)}>套用组合</button>
  </details>;
}
