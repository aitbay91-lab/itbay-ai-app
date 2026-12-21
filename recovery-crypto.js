import {derive,newVault,openVault,merge,safeCenterUrl,enc,dec} from "./core.js";
export const RECOVERY_FORMAT="itbay-encrypted-v2";
const KDF="PBKDF2-SHA256-600000";
const prefix="ITBAY-R1-";
const random=n=>crypto.getRandomValues(new Uint8Array(n));
const b64=b=>{let s="";for(let i=0;i<b.length;i+=8192)s+=String.fromCharCode(...b.subarray(i,i+8192));return btoa(s);};
function unb64(s,n){if(typeof s!=="string"||!s||!/^[A-Za-z0-9+/]+={0,2}$/.test(s)||s.length%4!==0)throw Error("بيانات مشفرة غير صالحة");const b=Uint8Array.from(atob(s),c=>c.charCodeAt(0));if(n!=null&&b.length!==n)throw Error("طول غير صالح");return b;}
const hex=b=>Array.from(b,x=>x.toString(16).padStart(2,"0")).join("").toUpperCase();
export function validPassword(p){return typeof p==="string"&&p.length>=12&&p.length<=256;}
export function encodeRecoveryKey(raw){if(raw.length!==32)throw Error("طول المفتاح");return prefix+hex(raw).match(/.{8}/g).join("-");}
export function parseRecoveryKey(code){const s=String(code).trim().toUpperCase();if(!s.startsWith(prefix))throw Error("مفتاح الاسترداد غير صالح");const h=s.slice(prefix.length).replace(/[\s-]/g,"");if(!/^[0-9A-F]{64}$/.test(h))throw Error("مفتاح الاسترداد غير صالح");return Uint8Array.from(h.match(/../g),x=>parseInt(x,16));}
const aes=raw=>crypto.subtle.importKey("raw",raw,{name:"AES-GCM"},false,["encrypt","decrypt"]);
const aad=(id,label)=>enc.encode(RECOVERY_FORMAT+":"+id+":"+label);
async function seal(bytes,key,id,label){const iv=random(12);return {iv:b64(iv),data:b64(new Uint8Array(await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:aad(id,label)},key,bytes)))};}
async function unseal(x,key,id,label){return new Uint8Array(await crypto.subtle.decrypt({name:"AES-GCM",iv:unb64(x.iv,12),additionalData:aad(id,label)},key,unb64(x.data)));}
function validBox(b){if(b?.format!==RECOVERY_FORMAT||b.kdf!==KDF||b.cipher!=="AES-256-GCM"||!/^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.test(b.id)||!b.passwordWrap||!b.recoveryWrap||!b.payload)throw Error("صيغة الخزانة غير صالحة");unb64(b.salt,16);for(const w of [b.passwordWrap,b.recoveryWrap]){unb64(w.iv,12);unb64(w.data,48);}return b;}
async function readPayload(b,key){const clear=await unseal(b.payload,key,b.id,"payload");const v=JSON.parse(dec.decode(clear));if(!Array.isArray(v.records)||!Array.isArray(v.messages)||!Array.isArray(v.imports)||!Array.isArray(v.warnings))throw Error("سجلات الخزانة غير صالحة");clear.fill(0);return v;}
async function keyFromRecovery(b,code){const raw=parseRecoveryKey(code);try{return await aes(raw);}finally{raw.fill(0);}}
async function makePasswordWrap(raw,p,id){if(!validPassword(p))throw Error("كلمة المرور الجديدة يجب أن تكون 12 حرفًا على الأقل");const salt=random(16),k=await derive(p,salt);return {salt:b64(salt),passwordWrap:await seal(raw,k,id,"password")};}
export async function createRecoveryVault(password,v=newVault()){
 const raw=random(32),recover=random(32),id=crypto.randomUUID();
 try{
  const key=await aes(raw),rk=await aes(recover),pw=await makePasswordWrap(raw,password,id);
  const box={format:RECOVERY_FORMAT,kdf:KDF,cipher:"AES-256-GCM",id,...pw,recoveryWrap:await seal(raw,rk,id,"recovery"),payload:await seal(enc.encode(JSON.stringify(v)),key,id,"payload")};
  return {box,key,v,recoveryCode:encodeRecoveryKey(recover)};
 }finally{raw.fill(0);recover.fill(0);}
}
export async function openRecoveryVault(box,secret,method="password"){
 const b=validBox(box);
 const k=method==="recovery"?await keyFromRecovery(b,secret):await derive(secret,unb64(b.salt,16));
 const raw=await unseal(method==="recovery"?b.recoveryWrap:b.passwordWrap,k,b.id,method==="recovery"?"recovery":"password");
 try{if(raw.length!==32)throw Error("مفتاح غير صالح");const key=await aes(raw);return {key,v:await readPayload(b,key)};}finally{raw.fill(0);}
}
export async function encryptRecoveryVault(v,key,box){
 const b=validBox(box);
 return {...b,payload:await seal(enc.encode(JSON.stringify(v)),key,b.id,"payload")};
}
export async function changeRecoveryPassword(box,recoveryCode,password){
 const b=validBox(box),rk=await keyFromRecovery(b,recoveryCode);
 const raw=await unseal(b.recoveryWrap,rk,b.id,"recovery");
 try{if(raw.length!==32)throw Error("مفتاح غير صالح");const key=await aes(raw);await readPayload(b,key);return {...b,...await makePasswordWrap(raw,password,b.id)};}finally{raw.fill(0);}
}
export async function openAnyBackup(box,secret){
 if(box?.format===RECOVERY_FORMAT){if(String(secret).trim().toUpperCase().startsWith(prefix)){try{return await openRecoveryVault(box,secret,"recovery");}catch{}}return openRecoveryVault(box,secret,"password");}
 return openVault(box,secret);
}
// Never overwrite existing records; retain distinct revisions and imported messages.
export async function mergeSavedVault(v,other){
 const n=await merge(v,other.records);
 for(const field of ["messages","imports","warnings"]){const seen=new Set(v[field].map(x=>JSON.stringify(x)));for(const x of other[field]||[]){const k=JSON.stringify(x);if(!seen.has(k)){v[field].push(x);seen.add(k);}}}
 // Sync requests are temporary secrets, not portable records.
 if(!v.centerUrl&&safeCenterUrl(other.centerUrl))v.centerUrl=safeCenterUrl(other.centerUrl);
 if(other.syncLast&&(!v.syncLast||String(other.syncLast.at)>String(v.syncLast.at)))v.syncLast=other.syncLast;
 return n;
}
