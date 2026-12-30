// Separate, short-lived CPU worker. No images are sent to the model download site.
importScripts("/ort.wasm.min.js");
ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = self.location.origin + "/";
ort.env.wasm.proxy = false;
ort.env.logLevel = "error";
self.onmessage = async ({ data: { token, pixels } }) => {
  try {
    async function get(file) {
      const r = await fetch("/tagger/" + file, {
        headers: { "X-Mica": token },
      });
      if (!r.ok) throw Error("请在模型页重新校验提词模型");
      return r;
    }
    const rows = (await (await get("tags")).text())
      .trim()
      .split(/\r?\n/)
      .slice(1);
    const bytes = await (await get("net")).arrayBuffer();
    const session = await ort.InferenceSession.create(bytes, {
      executionProviders: ["wasm"],
      graphOptimizationLevel: "all",
    });
    const x = new Float32Array(448 * 448 * 3);
    for (let i = 0, j = 0; i < pixels.length; i += 4) {
      x[j++] = pixels[i + 2];
      x[j++] = pixels[i + 1];
      x[j++] = pixels[i];
    }
    const out = await session.run({
      [session.inputNames[0]]: new ort.Tensor("float32", x, [1, 448, 448, 3]),
    });
    const prob = out[session.outputNames[0]].data;
    if (prob.length !== rows.length) throw Error("标签表与模型不匹配");
    const list = [];
    for (let i = 0; i < rows.length; i++) {
      const [, name, cat] = rows[i].split(",");
      if (cat === "0" && Number.isFinite(prob[i]) && prob[i] >= 0.29)
        list.push({ text: name.replaceAll("_", " "), score: prob[i] });
    }
    await session.release();
    self.postMessage({
      list: list.sort((a, b) => b.score - a.score).slice(0, 36),
    });
  } catch (e) {
    self.postMessage({ error: String(e.message || e).slice(0, 240) });
  }
};
const tagRequest=self.onmessage;
self.onmessage=async event=>{
  const {token,trial}=event.data;
  if(!trial) return tagRequest(event);
  try {
    const response=await fetch("/anime-score",{headers:{"X-Mica":token}});
    if(!response.ok) throw Error("请重新校验美学模型");
    const session=await ort.InferenceSession.create(await response.arrayBuffer(),{executionProviders:["wasm"]});
    const scores=[];
    for(const filename of trial){
      const image=await fetch("/output/"+encodeURIComponent(filename),{headers:{"X-Mica":token}});
      const bitmap=await createImageBitmap(await image.blob());
      const s=768,n=s*s,ratio=s/Math.max(bitmap.height,bitmap.width);
      const w=Math.max(1,Math.floor(ratio*bitmap.width)),h=Math.max(1,Math.floor(ratio*bitmap.height));
      const ctx=new OffscreenCanvas(s,s).getContext("2d");
      ctx.fillStyle="black";ctx.fillRect(0,0,s,s);
      ctx.drawImage(bitmap,(s-w)>>1,(s-h)>>1,w,h); bitmap.close();
      const rgba=ctx.getImageData(0,0,s,s).data,pixels=new Float32Array(n*3);
      for(let c=0;c<3;c++)for(let i=0;i<n;i++)pixels[c*n+i]=rgba[4*i+c]/255;
      const out=await session.run({img:new ort.Tensor("float32",pixels,[1,3,s,s])});
      const score=out[session.outputNames[0]].data[0];
      if(!Number.isFinite(score))throw Error("评分失败");
      scores.push(score);
    }
    await session.release();self.postMessage({scores});
  }catch(e){self.postMessage({error:String(e)})}
};
