import {useState,useEffect,useRef} from "react";
import {createPortal} from "react-dom";
import {compatible,kreaRoles,type Layer,type LibraryHints} from "./recipe";
import {GripVertical,Lock,Unlock,X,Plus} from "lucide-react";
type Pack={family?:string,source?:string,file:string,word:string,title:string,ready:boolean,size:number};
type Props={pro:boolean,session:ReturnType<typeof useMixerSession>,krea:boolean,files:string[],layers:Layer[],info:LibraryHints,change:(l:Layer[])=>void,token:string,
  call:(s:string,data?:unknown)=>Promise<any>,refresh:()=>Promise<unknown>,addWord:(w:string)=>void,
  trial:(v:number[][])=>void,disabled:boolean,why:string,folder:()=>void};
// Probe the untouched mix first, then vary the relative contribution of each
// active file. No claimed universal sum of strengths or inferred layer roles.
export function makeTrials(layers:Layer[],locks:string[],focus:string,budget:number){
 const base=layers.map(l=>l.strength);
 const ids=layers.flatMap((l,i)=>l.strength&&!locks.includes(l.file)&&(!focus||focus===l.file)?[i]:[]);
 const rows=[base];
 if(!ids.length)return rows;
 for(let k=0;k<48&&rows.length<budget;k++){
   const row=[...base];
   ids.forEach((i,j)=>{
     const v=base[i],a=Math.abs(v);
     let ratio=1;
     if(ids.length===1)ratio=[.55,1.25,.75,.35,1.5,.9,1.1,.15,.65,1.4,.45,.25,.8][k%13];
     else if(k<2)ratio=(j+k)%2===0 ? .95:.48;
     else if(k===2)ratio=.68;
     else if(k<3+ids.length)ratio=(j===k-3) ? .35:1;
     else ratio=.45+((k*31+j*17)%71)/100;
     row[i]=Math.sign(v)*Math.min(2,Math.max(.01,Math.round(a*ratio*100)/100));
   });
   if(!rows.some(x=>x.join()===row.join()))rows.push(row)
 }
 return rows;
}
const order=(a:Layer[])=>a.map((l,i)=>({...l,role:kreaRoles[i]||"叠加 "+(i+1)}));
export function useMixerSession(layers: Layer[]){
 const [locks,lock]=useState<string[]>([]), [original,save]=useState(layers);
 const last=useRef(layers), gain=useRef<Record<string,number>>({});
 useEffect(()=>{if(last.current!==layers){last.current=layers;save(layers);gain.current={};lock(old=>old.filter(f=>layers.some(l=>l.file===f)))}},[layers]);
 return {locks,lock,original,last,gain};
}
export function Rack(p:Props){
 const {layers,files}=p;
 const [open,show]=useState(false),dialog=useRef<HTMLDialogElement>(null),input=useRef<HTMLInputElement>(null);
 const [query,search]=useState(""),[state,status]=useState(""),[working,wait]=useState(false);
 const [packs,set]=useState<Record<string,Pack>>({});
 const {locks,lock,original,last,gain}=p.session;
 const [more,expand]=useState(false);
 function catalog(){p.call("lora-store").then(set).catch(e=>status(String(e)))}
 useEffect(()=>{catalog()},[]);
 useEffect(()=>{if(open){dialog.current?.showModal();catalog()}},[open]);
 function update(next:Layer[]){last.current=next;p.change(next)}
 function adjust(i:number,value:number){
   if(!value && layers[i].strength)gain.current[layers[i].file]=layers[i].strength;
   update(layers.map((l,j)=>i===j?{...l,strength:value}:l))
 }
 function scale(v:number){
   return layers.map(l=>{
     const b=original.find(x=>x.file===l.file)?.strength||l.strength;
     return !l.strength||locks.includes(l.file)?l.strength:Math.sign(b)*Math.round(Math.abs(b)*v*100+1e-7)/100
   })
 }
 function select(file:string){
   if(layers.some(l=>l.file===file)){p.change(order(layers.filter(l=>l.file!==file)));return}
   if(layers.length>=64)return status("已达到当前工作室单组 64 层上限");
   if(!compatible(file,p.info,p.krea))return;
   p.change(order([...layers,{role:"",file,strength:layers.length ? .35 : .7}]));
   const word=Object.values(packs).find(x=>x.file===file)?.word||p.info[file]?.words?.[0];
   if(word)p.addWord(word);
 }
 async function task(fn:()=>Promise<unknown>){
   if(working)return;
   wait(true);status("正在处理，完成后自动刷新…");
   try{await fn();status("已完成")}catch(e){status(String(e))}
   finally{wait(false);catalog();await p.refresh()}
 }
 function upload(list:FileList|null){
   const items=Array.from(list||[]);
   if(items.length)void task(async()=>{
    for(const f of items){
      if(!f.name.endsWith(".safetensors")) throw Error("请选择 .safetensors 文件");
      status("正在导入 "+f.name);
      const r=await fetch("/lora-import",{method:"POST",headers:{"X-Mica":p.token,"X-File":encodeURIComponent(f.name)},body:f});
      if(!r.ok)throw Error((await r.json()).error)
    }
   })
 }
 function download(key:string){
   const spec=packs[key];
   if(confirm((spec.title||"skytnt 动漫美学评分")+" · "+Math.ceil(spec.size/1e6)+" MB\n从 Hugging Face 下载至本机，请确认适用的模型使用条件。"))
    void task(()=>p.call("lora-get",{name:key}));
 }
 const [focus,target]=useState("");
 const [budget,choose]=useState(3);
 const available=layers.filter(l=>l.strength!==0&&!locks.includes(l.file));
 const tested=available.some(l=>l.file===focus)?focus:"";
 const rows=makeTrials(layers,locks,tested,budget);
 const active=layers.filter(l=>l.strength).length;
 const visible=files.filter(f=>compatible(f,p.info,p.krea));
 const list=visible.filter(f=>f.toLowerCase().includes(query.toLowerCase()));
 return <div className={p.pro?"rack":"rack simpleMix"}>
  <div className="rackHead"><button className="stepMain" onClick={()=>show(true)}><Plus size={15}/>LoRA 库</button>
    <span>{active} 层启用 · 可选 {visible.length}</span></div>
  {!layers.length && <small>点击 LoRA 库自由组合。选用后可点「帮我配权重」自动试画。</small>}
  {!!layers.length && <>
   {packs.score?.ready?<div className="assistantMix">
    <button className="stepMain" disabled={p.disabled||rows.length<2} onClick={()=>{
     if(confirm("保持当前画面描述、参考图和尺寸，使用同一种子逐张生成 "+rows.length+" 张，保存到作品并在本机评分。锁定层和停用层不变。"))p.trial(rows)
    }}>帮我配权重 · 试画 {rows.length} 张</button>
    {p.why&&<small>{p.why}</small>}
    {rows.length<2&&<small>请启用并解锁至少一层。</small>}
    <details><summary>试画范围与张数</summary>
     <select aria-label="试画范围" value={tested} onChange={e=>target(e.target.value)}>
      <option value="">自动分配全部未锁定层</option>
      {available.map(l=><option key={l.file} value={l.file}>{l.file}</option>)}
     </select>
     <select aria-label="试画数量" value={budget} onChange={e=>choose(+e.target.value)}>
      <option value="3">快速 · 最多 3 张</option><option value="6">均衡 · 最多 6 张</option><option value="12">细调 · 最多 12 张</option>
     </select>
    </details>
   </div>:<button className="stepMain" onClick={()=>{show(true);expand(true)}}>帮我配权重 · 准备评分模型</button>}
   <div className="rackButtons">{[50,75,100].map(v=><button key={v} title="按初始权重缩放未锁定层" onClick={()=>{const row=scale(v/100);update(layers.map((l,i)=>({...l,strength:row[i]})))}}>{v}%</button>)}
    <button onClick={()=>{update(original);lock([])}}>还原整组</button></div>
   {layers.map(({file,strength:v},i)=>{
    const move = (from:number,to:number) => {
      if (from===to || from<0 || to<0 || to>=layers.length) return;
      const next=layers.slice();
      next.splice(to,0,...next.splice(from,1));
      update(order(next));
    };
    const fixed=locks.includes(file);
    if(!p.pro) return <div key={file} className="track simpleLayer">
      <div className="rackFile">
        <strong title={file}>{file.replace(/\.safetensors$/i,"")}</strong>
        <button title="上移" disabled={!i} onClick={()=>move(i,i-1)}>↑</button>
        <button title="下移" disabled={i===layers.length-1} onClick={()=>move(i,i+1)}>↓</button>
        <button title="移出组合" disabled={fixed} onClick={()=>select(file)}><X size={14}/></button>
      </div>
      <button onClick={()=>lock(fixed?locks.filter(f=>f!==file):locks.concat(file))} title={fixed?"解锁":"锁定"}>{fixed?"解锁":"锁定"}</button>
      <button disabled={fixed} onClick={()=>adjust(i,v?0:gain.current[file]||.5)}>{v?"停用":"启用"}</button>
      <input aria-label={file+" 权重"} type="range" min="-2" max="2" step=".01" disabled={fixed} value={v} onChange={e=>adjust(i,+e.target.value)}/>
      <output>{v.toFixed(2)}</output>
    </div>;
    return <div className="track" key={file} onDragOver={e=>e.preventDefault()} onDrop={e=>{
      e.preventDefault(); const from=layers.findIndex(x=>x.file===e.dataTransfer.getData("text/x-lora"));
      move(from,i);
    }}>
     <div className="rackFile"><strong draggable title={file} onDragStart={e=>e.dataTransfer.setData("text/x-lora",file)}><GripVertical style={{display:"inline"}} size={14}/>{file.replace(/\.safetensors$/i,"")}</strong>
     <button title={fixed?"解锁":"锁定"} onClick={()=>lock(fixed?locks.filter(f=>f!==file):locks.concat(file))}>{fixed?<Lock size={14}/>:<Unlock size={14}/>}</button>
     <button title="移出组合" disabled={fixed} onClick={()=>select(file)}><X size={14}/></button></div>
     <button disabled={fixed} onClick={()=>adjust(i,v?0:gain.current[file]||.5)}>{v?"停用":"启用"}</button>
     <input aria-label={file+" 权重"} type="range" min="-2" max="2" step=".01" disabled={fixed} value={v} onChange={e=>adjust(i,+e.target.value)}/>
     <input className="preciseWeight" key={v} type="number" step=".01" min="-2" max="2" disabled={fixed} aria-label={file+" 精确权重"} defaultValue={v.toFixed(2)}
       onKeyDown={e=>{if(e.key==="Enter")e.currentTarget.blur()}}
       onBlur={e=>{const el=e.currentTarget;if(el.value&&el.validity.valid)adjust(i,el.valueAsNumber);else el.value=v.toFixed(2)}}/>
    </div>
   })}
   {p.pro&&<small>拖文件名排序 · 锁定保留权重 · 停用跳过加载</small>}

  </>}
  {open&&createPortal(<dialog ref={dialog} className="rackDialog" onClose={()=>show(false)}>
    <div className="rackHead"><h2>{p.krea?"Krea 2":"光辉 XL / SDXL"} · LoRA 库</h2><button onClick={()=>dialog.current?.close()}>完成</button></div>
    <input hidden type="file" multiple ref={input} accept=".safetensors" onChange={e=>{upload(e.target.files);e.target.value=""}}/>
    <div className="rackDrop" role="button" tabIndex={0} onKeyDown={e=>{if(e.key==="Enter")input.current?.click()}} onClick={()=>input.current?.click()} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();upload(e.dataTransfer.files)}}>拖入 .safetensors 文件，或点击导入</div>
    <div className="rackButtons"><button onClick={p.folder}>打开目录</button><button onClick={()=>{p.refresh();catalog()}}>刷新</button><span role="status">{state}</span></div>
    <input type="search" placeholder="搜索本地 LoRA" value={query} onChange={e=>search(e.target.value)}/>
    {list.map(f=>{const used=layers.some(l=>l.file===f);return <div className="rackItem" key={f}><span title={f}>{f}<small>{p.info[f]?.base || (/illustrious|sd[ _-]?xl/i.test(f)?"SDXL":/krea[ _-]?2/i.test(f)?"Krea 2":"底模待确认")}</small></span><button disabled={locks.includes(f)} aria-pressed={used} onClick={()=>select(f)}>{used?"移除":"选用"}</button></div>})}
    {!list.length&&<small>{query?"没有匹配的文件":"本地还没有 LoRA，可以从下方下载。"}</small>}
    <div className="rackButtons"><button aria-pressed={!more} onClick={()=>expand(false)}>{p.krea?"官方画风":"光辉可用 · SDXL"}</button><button aria-pressed={more} onClick={()=>expand(true)}>美学评分</button></div>
    <small>{more?"skytnt / anime-aesthetic · 单线程 CPU 本地评分，仅用来比较同一构图的试画。模型未标明许可。":!p.krea?"JujoHotaru · 按需下载，点击名称查看作者说明。":"Krea 2 Community License · 仅按需下载，选用时补入触发词。请核对当前引擎兼容性。"}</small>
    {Object.entries(packs).filter(([k,item])=>more?k==="score":k!=="score"&&(item.family==="anime")!==p.krea).map(([k,item])=><div className="rackItem" key={k}>
     <span><a href={more?"https://huggingface.co/skytnt/anime-aesthetic":item.source||"https://huggingface.co/krea/Krea-2-LoRA-"+k} target="_blank" rel="noreferrer">{item.title||"Anime Aesthetic"}</a><small>{item.word}</small></span>
     {item.ready?<small>已下载</small>:<button disabled={working} onClick={()=>download(k)}>下载 · {Math.ceil(item.size/1e6)} MB</button>}
    </div>)}
   </dialog>,document.body)}
 </div>
}
