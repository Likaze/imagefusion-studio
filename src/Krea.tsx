import { useEffect, useRef, useState } from "react";
import { ArrowLeftRight, Lock, LockOpen } from "lucide-react";
import { fitsPlane, maxEdge, planePixels } from "./imageSize";

export const kreaModels = {
  krea: "NVFP4", kreaInt8: "INT8 ConvRot", kreaFP8: "FP8 Scaled",
  kreaFP8Plain: "FP8", kreaMX: "MXFP8", kreaBF16: "BF16",
} as const;
export type Variant = keyof typeof kreaModels;
export const basicSizes = ["768×768", "768×1024", "1024×768", "1024×1024"];
export const kreaSizes = [...basicSizes, "1024×1536", "1536×1024", "1080×1920", "1920×1080", "1536×1536", "2048×2048"];

const align = (n: number) => Math.max(16, Math.round(n / 8) * 8);
export function referenceSize(w: number, h: number, exact = false) {
  const ratio = exact ? 1 : Math.min(1,1024 / Math.sqrt(w*h), 2048 / Math.max(w,h));
  return [align(w*ratio), align(h*ratio)];
}

export function CustomSize({shape, source, close, apply, anime}: {
  anime: boolean;
  shape: number[]; source: {w:number;h:number} | null;
  close: () => void; apply: (size: number[]) => void;
}) {
  const dlg = useRef<HTMLDialogElement>(null);
  const [values, change] = useState(shape.map(String));
  const [ratio, lock] = useState(0);
  useEffect(() => {
    const d = dlg.current!;
    d.showModal();
    return () => d.close();
  }, []);
  const [w,h] = values.map(Number);
  const inRange = [w,h].every(v => Number.isInteger(v) && v >= 16 && v <= maxEdge);
  const aligned = !(w%8 || h%8);
  const ok = inRange && aligned && fitsPlane(w,h);
  function field(i: number, title: string) {
    return <label>{title}
      <input type="number" value={values[i]} aria-label={title} className="field"
        min={16} max={maxEdge} step={8} onChange={e => {
          const next = [...values];
          next[i] = e.target.value;
          if (ratio && +next[i]>0) next[1-i] = String(align(+next[i] * (i ? ratio : 1/ratio)));
          change(next);
        }}/></label>;
  }
  return <dialog ref={dlg} className="modal sizeDialog" aria-label="自定义尺寸"
    onCancel={e=>{e.preventDefault();close();}}>
    <form noValidate onSubmit={e=>{e.preventDefault();if(ok)apply([w,h]);}}>
      <h2>自定义尺寸</h2>
      <div className="sizePair">
        {field(0,"宽度 (px)")}
        <button type="button" className="bordered" title="交换宽高" aria-label="交换宽高"
          onClick={()=>{change([values[1],values[0]]);if(ratio)lock(1/ratio);}}>
          <ArrowLeftRight/>
        </button>
        {field(1,"高度 (px)")}
      </div>
      <div className="maintRow">
        <button type="button" className="tiny" aria-pressed={!!ratio} disabled={!ratio && !ok}
          onClick={()=>lock(ratio ? 0 : w/h)}>{ratio ? <Lock/> : <LockOpen/>}锁定比例</button>
        {source && <button className="tiny" type="button" onClick={()=>{
          lock(0);change(referenceSize(source.w,source.h,true).map(String));
        }}>匹配参考图</button>}
      </div>
      <p>宽高为 8 的倍数，单边 16–16384 px，画布最多约 3355 万像素。</p>
      <div aria-live="polite">
        {!inRange ? <p className="caution">请检查宽高范围</p> :
          w*h>planePixels ? <p className="caution">超过本地画布缓冲上限</p> :
          !aligned ? <button type="button" className="tiny" onClick={()=>change([align(w),align(h)].map(String))}>
            对齐到 {align(w)} × {align(h)}
          </button> : <SizeHint shape={[w,h]} anime={anime}/>}
      </div>
      <div className="maintRow">
        <button type="button" className="bordered" onClick={close}>取消</button>
        <button type="submit" className="bordered" disabled={!ok}>应用尺寸</button>
      </div>
    </form>
  </dialog>;
}

export function SizeHint({shape:[w,h], anime=false}:{shape:number[];anime?:boolean}) {
  if (anime) return w*h>1536*1024 || Math.max(w,h)>2048
    ? <p className="caution">大画布可能重复构图或耗尽显存，建议先试 1024×1024。</p> : null;
  return Math.max(w,h)>2048 ? <p className="caution">超出 Turbo 常用 2K 范围，可能耗尽显存或影响构图。</p> :
    w*h>1536*1024 ? <p className="caution">较大画布，显存不足时请降低尺寸。</p> : null;
}
