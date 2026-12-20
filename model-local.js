export const MODEL={
  source:"https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/12145bd1d629190a4d44254073650877954d02c9/qwen2.5-0.5b-instruct-q4_0.gguf",
  sha256:"7671c0c304e6ce5a7fc577bcb12aba01e2c155cc2efd29b2213c95b18edaf6ed",
  name:"Qwen2.5 0.5B · GGUF Q4_0",
  runtime:"4.1.0",
  bytes:428730208
};
const root=new URL("./",import.meta.url);
const local=n=>new URL(n,root).href;
const mb=n=>(Number(n||0)/1024/1024).toFixed(1);
function errorText(e){return String(e?.message||e).slice(0,200);}
function abortCheck(signal){if(signal.aborted)throw new Error("تم إلغاء التشغيل أو تعذّر الاتصال خلال المهلة.");}
async function shortFetch(url,signal){const c=new AbortController();const timer=setTimeout(()=>c.abort(),10000);const onAbort=()=>c.abort();signal.addEventListener("abort",onAbort,{once:true});try{const r=await fetch(url,{cache:"no-store",signal:c.signal});if(!r.ok)throw Error("HTTP "+r.status);return r;}finally{clearTimeout(timer);signal.removeEventListener("abort",onAbort);}}
export async function startIphoneModel({signal,progress,sourceMode="auto",registerCleanup,loader}){
  let wllama=null;
  abortCheck(signal);
  progress("فحص ملفات المحرك والنموذج على رابط التطبيق…");
  let manifest=null;
  try{const r=await shortFetch(local("runtime/model-manifest.json"),signal);manifest=await r.json();}catch{}
  abortCheck(signal);
  const hasLocal=!!(manifest?.modelAvailable&&manifest?.sha256===MODEL.sha256);
  // Runtime is pinned and served from the app's own origin when built successfully.
  const runtimeLocal=manifest?.runtime===MODEL.runtime;
  const runtimeBase=runtimeLocal?local("runtime/wllama/"):"https://cdn.jsdelivr.net/npm/@wllama/wllama@4.1.0/esm/";
  const compatBase=runtimeLocal?local("runtime/wllama-compat/"):"https://cdn.jsdelivr.net/npm/@wllama/wllama-compat@4.1.0/wasm/";
  const api=await (loader?loader():import(runtimeBase+"index.js"));
  abortCheck(signal);
  if(typeof api.Wllama!=="function")throw Error("مكتبة محرك Safari غير جاهزة.");
  let close=async()=>{};
  const init=()=>{
    const instance=new api.Wllama({default:runtimeBase+(runtimeLocal?"wllama.wasm":"wasm/wllama.wasm")},{parallelDownloads:1,logger:api.LoggerWithoutDebug||{debug(){},log(){},warn(){},error(){}}});
    instance.setCompat({wasm:compatBase+"wllama.wasm"});
    let closed=false;
    close=async()=>{if(closed)return;closed=true;try{await instance.exit();}catch{}};
    registerCleanup?.(close);
    wllama=instance;
  };
  const url=sourceMode==="direct"||!hasLocal?MODEL.source:local("runtime/qwen-q4.gguf");
  const description=url===MODEL.source?"المصدر الأصلي للنموذج":"نسخة النموذج على رابط ITBAY AI";
  const params={n_threads:1,n_gpu_layers:0,n_ctx:2048,n_batch:64,n_ubatch:64,n_parallel:1};
  const show=({loaded,total})=>{
    if(signal.aborted)return;
    if(loaded&&total)progress(description+" · "+Math.min(100,Math.floor(loaded/total*100))+"% · "+mb(loaded)+" / "+mb(total)+" MiB"+(loaded>=total?" · تجهيز المحرك في الذاكرة":""));
    else progress(description+" · "+mb(loaded)+" MiB · جاري التحميل");
  };
  const memoryLoad=async()=>{
    progress("تشغيل دون تخزين النموذج في OPFS · تنزيل نحو 429 MB إلى جلسة المتصفح…");
    const parts=hasLocal&&url!==MODEL.source&&Array.isArray(manifest.parts)?manifest.parts:null;
    if(parts?.length){
      if(parts.length>100||parts.some((p,i)=>p.name!==`part-${String(i).padStart(3,"0")}.bin`||!Number.isSafeInteger(p.bytes)||p.bytes<=0||p.bytes>8*1024*1024||!/^([a-f0-9]{64})$/.test(p.sha256))||parts.reduce((a,p)=>a+p.bytes,0)!==MODEL.bytes)throw Error("فهرس أجزاء النموذج غير مطابق");
      const blobs=[];let loaded=0;
      for(const [i,p] of parts.entries()){
        abortCheck(signal);
        progress("تنزيل جزء "+(i+1)+" من "+parts.length+" · "+Math.floor(loaded/MODEL.bytes*100)+"% · "+mb(loaded)+" / "+mb(MODEL.bytes)+" MiB");
        let data,lastError;
        for(let retry=0;retry<2;retry++){
          try{
            const res=await fetch(local("runtime/parts/"+p.name),{signal,cache:"no-store"});
            if(!res.ok)throw Error("HTTP "+res.status);
            data=await res.arrayBuffer();abortCheck(signal);
            if(data.byteLength!==p.bytes)throw Error("حجم الجزء غير مطابق");
            const sha=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",data)),x=>x.toString(16).padStart(2,"0")).join("");
            if(sha!==p.sha256)throw Error("بصمة الجزء غير مطابقة");
            lastError=null;break;
          }catch(e){abortCheck(signal);lastError=e;}
        }
        if(lastError)throw lastError;
        blobs.push(new Blob([data]));loaded+=p.bytes;show({loaded,total:MODEL.bytes});
      }
      const blob=new Blob(blobs);
      if(new TextDecoder().decode(await blob.slice(0,4).arrayBuffer())!=="GGUF")throw Error("ملف النموذج غير صالح");
      progress("تم التحقق من جميع أجزاء النموذج؛ تهيئة محرك CPU…");
      await wllama.loadModel([blob],params);return;
    }
    const res=await fetch(url,{signal,cache:"no-store"});
    if(!res.ok)throw Error("HTTP "+res.status);
    let loaded=0, last=0;
    const expected=MODEL.bytes;
    const blob=res.body&&typeof TransformStream==="function"?await new Response(res.body.pipeThrough(new TransformStream({transform(chunk,controller){
      abortCheck(signal); loaded+=chunk.byteLength; if(loaded>expected)throw Error("حجم النموذج غير مطابق");
      if(loaded-last>=524288||loaded===expected){show({loaded,total:expected});last=loaded;}
      controller.enqueue(chunk);
    }}))).blob():await res.blob();
    abortCheck(signal);
    if(blob.size!==expected)throw Error("تنزيل غير مكتمل: "+mb(blob.size)+" MiB");
    const magic=new TextDecoder().decode(await blob.slice(0,4).arrayBuffer());
    if(magic!=="GGUF")throw Error("ملف النموذج غير صالح");
    progress("تم تنزيل الملف؛ تهيئة محرك CPU دون تخزين دائم للنموذج…");
    await wllama.loadModel([blob],params);
  };
  try{
    init();
    let lowQuota=false;
    if(sourceMode==="auto"){try{const e=await globalThis.navigator?.storage?.estimate?.();lowQuota=e?.quota!=null&&e.quota-(e.usage||0)<MODEL.bytes+100*1024*1024;}catch{}}
    if(sourceMode==="memory"||lowQuota)await memoryLoad();
    else {
      progress(description+" · بدء تنزيل الأوزان (نحو 429 MB).");
      try{await wllama.loadModelFromUrl(url,{...params,connections:2,retries:3,signal,progressCallback:show});}
      catch(e){
        abortCheck(signal);
        if(!/space|quota|opfs|FileSystemSyncAccessHandle|storage|NotAllowedError/i.test(String(e?.name)+" "+errorText(e)))throw e;
        progress("رفض المتصفح تخزين الأوزان؛ التحويل إلى تشغيل مؤقت دون مسح أي بيانات…");
        void close();
        init();
        await memoryLoad();
      }
    }
    abortCheck(signal);
    progress("تم تحميل الأوزان؛ اختبار توليد إجابة قصيرة على الجهاز…");
    const response=await wllama.createChatCompletion({messages:[{role:"user",content:"Reply OK."}],max_tokens:6,temperature:0.1});
    abortCheck(signal);
    if(!String(response?.choices?.[0]?.message?.content||"").trim())throw Error("نجح التحميل لكن اختبار التوليد لم ينتج نصًا.");
    return {
      kind:"gguf",unload:close,
      chat:{completions:{create:async({messages,max_tokens,temperature})=>{
        const response=await wllama.createChatCompletion({messages,max_tokens:Math.min(max_tokens||140,180),temperature:temperature??0.2});
        const text=String(response?.choices?.[0]?.message?.content||"");
        return (async function*(){yield {choices:[{delta:{content:text}}]};})();
      }}}
    };
  }catch(e){void close();throw Error(description+" — "+errorText(e));}
}
