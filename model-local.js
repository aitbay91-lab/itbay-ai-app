export const MODEL={
  source:"https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/12145bd1d629190a4d44254073650877954d02c9/qwen2.5-0.5b-instruct-q4_0.gguf",
  sha256:"7671c0c304e6ce5a7fc577bcb12aba01e2c155cc2efd29b2213c95b18edaf6ed",
  name:"Qwen2.5 0.5B · GGUF Q4_0",
  runtime:"4.1.0"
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
  wllama=new api.Wllama({default:runtimeBase+(runtimeLocal?"wllama.wasm":"wasm/wllama.wasm")},{parallelDownloads:1,logger:api.LoggerWithoutDebug||{debug(){},log(){},warn(){},error(){}}});
  wllama.setCompat({wasm:compatBase+"wllama.wasm"});
  let closed=false;
  async function close(){if(closed)return;closed=true;try{await wllama.exit();}catch{}}
  registerCleanup?.(close);
  const url=sourceMode==="direct"||!hasLocal?MODEL.source:local("runtime/qwen-q4.gguf");
  const description=url===MODEL.source?"المصدر الأصلي للنموذج":"نسخة النموذج على رابط ITBAY AI";
  try{
    progress(description+" · بدء تنزيل الأوزان (نحو 429 MB).");
    await wllama.loadModelFromUrl(url,{n_threads:1,n_gpu_layers:0,n_ctx:2048,n_batch:64,n_ubatch:64,n_parallel:1,connections:2,retries:3,signal,progressCallback:({loaded,total})=>{
      if(signal.aborted)return;
      if(loaded&&total)progress(description+" · "+Math.min(100,Math.floor(loaded/total*100))+"% · "+mb(loaded)+" / "+mb(total)+" MiB"+(loaded>=total?" · تجهيز المحرك في الذاكرة":""));
      else progress(description+" · "+mb(loaded)+" MiB · جاري التحميل");
    }});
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
