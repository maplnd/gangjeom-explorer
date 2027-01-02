// 로그인과 저장소. 화면(index.html)은 claude.ai 안에서 쓰던 저장소 모양 그대로 부르므로, 같은 모양으로 Supabase를 이어 준다.
{
const URL_='https://xonzcoodbxnbrsjdascl.supabase.co',KEY_='sb_publishable_NPztBar0zwFvBi061N8b0A_gpAZTY5L'; // 공개용 키. 접근은 DB 규칙(RLS)이 막는다
// 창을 닫을 때 이미 보낸 저장 요청이 끊기지 않게 한다 (keepalive는 64KB까지). 입력 직후 바로 닫으면 저장되지 않을 수 있다
const send=(u,o={})=>fetch(u,o.method==='POST'&&typeof o.body==='string'&&o.body.length<15000?{...o,keepalive:true}:o);
const sb=supabase.createClient(URL_,KEY_,{global:{fetch:send}}),$=i=>document.getElementById(i),FN=URL_+'/functions/v1/diary-link/';
const say=(el,t)=>{el.hidden=!t;el.textContent=t||''};

// --- 로그인 ---
let enter;const signed=new Promise(r=>enter=r);
const show=()=>{$('auth').hidden=false;try{$('auth-e').value||=localStorage.getItem('diary-email')||''}catch{}};
// 한 번 로그인하면 계속 유지한다. 인터넷이 끊겨 확인하지 못한 것뿐이면 로그인 화면을 띄우지 않고 다시 확인한다
const resume=()=>sb.auth.getSession().then(({data,error})=>{
  if(data.session){navigator.storage?.persist?.().catch(()=>{});return enter(data.session.user)}
  if(error&&(error.name==='AuthRetryableFetchError'||!navigator.onLine))setTimeout(resume,3000);else show();
},show);resume();
$('auth-f').onsubmit=async e=>{
  e.preventDefault();const b=$('auth-b'),email=$('auth-e').value.trim().toLowerCase();b.disabled=true;say($('auth-m'),'');
  try{
    const{data,error}=await sb.auth.signInWithPassword({email,password:$('auth-p').value});if(error)throw error;
    try{localStorage.setItem('diary-email',email)}catch{}
    $('auth').hidden=true;$('auth-p').value='';enter(data.user);
  }catch(x){say($('auth-m'),/invalid login/i.test(x?.message)?'이메일이나 비밀번호가 맞지 않습니다.':'로그인하지 못했습니다. 인터넷 연결을 확인하고 다시 눌러 주세요.')}
  b.disabled=false;
};
sb.auth.onAuthStateChange(ev=>{if(ev==='SIGNED_OUT')location.reload()});

// --- 저장소 ---
// base: 서버에 있는 내용, seen: 문서마다 마지막으로 본 시각
const base=new Map(),seen=new Map();let emit=null,last='',pulling=null;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b),blank=v=>v===undefined||v===null||v===''||v===0;
function take(rows){let ch=false;for(const r of rows){if((seen.get(r.id)||'')>=r.updated_at)continue;seen.set(r.id,r.updated_at);if(r.updated_at>last)last=r.updated_at;r.data===null?base.delete(r.id):base.set(r.id,r.data);ch=true}return ch}
const snap=()=>emit?.({docs:[...base].map(([id,d])=>({id,data:()=>d})),metadata:{fromCache:false}});
const fail=e=>Object.assign(new Error(e?.message||'저장 실패'),{code:!e?.code||/fetch|network|load failed/i.test(e?.message)?'unavailable':e.code});
const pull=first=>pulling??=(async()=>{
  try{
    const since=last?new Date(Date.parse(last)-10000).toISOString():'1970-01-01T00:00:00Z';let ch=false;
    for(let n=0;;n+=1000){
      const{data,error}=await sb.from('diary_docs').select('id,data,updated_at').gte('updated_at',since).order('updated_at').order('id').range(n,n+999);
      if(error)throw fail(error);if(take(data))ch=true;if(data.length<1000)break;
    }
    if(ch||first)snap();
  }finally{pulling=null}
})();
const doc=id=>({
  async set(d){
    d=JSON.parse(JSON.stringify(d));const o=base.get(id),put={},del=[];
    // 바뀐 칸만 보낸다. 비어 있던 칸이 그대로 비어 있으면 보내지 않는다
    for(const k in d)if(o?!same(d[k],o[k])&&!(blank(d[k])&&!(k in o)):true)put[k]=d[k];
    if(o)for(const k in o)if(!(k in d))del.push(k);
    if(o&&!Object.keys(put).length&&!del.length)return;
    const{data,error}=await sb.rpc('diary_put',{p_id:id,p_set:put,p_del:del});if(error)throw fail(error);
    take([data]);if(Object.keys(data.data).some(k=>!same(data.data[k],d[k])&&!(blank(data.data[k])&&blank(d[k]))))setTimeout(snap);
  },
  async delete(){const{data,error}=await sb.rpc('diary_del',{p_id:id});if(error)throw fail(error);take([data])}
});
const db={collection:()=>({doc,onSnapshot(cb){
  emit=cb;let first=true;
  const go=()=>pull(first).then(()=>{first=false},()=>{if(first)setTimeout(go,4000)});go();
  const again=()=>{if(!document.hidden&&!first)pull().catch(()=>{})};
  setInterval(again,60000);document.addEventListener('visibilitychange',again);addEventListener('online',again);
}})};

// --- 비밀 주소 ---
const keys={};
async function key(kind,fresh){
  if(keys[kind]&&!fresh)return keys[kind];
  if(!fresh){const{data,error}=await sb.from('diary_tokens').select('token').eq('kind',kind).maybeSingle();if(error)throw error;if(data)return keys[kind]=data.token}
  const token=[...crypto.getRandomValues(new Uint8Array(24))].map(b=>b.toString(16).padStart(2,'0')).join('');
  const{error}=await sb.from('diary_tokens').upsert({kind,token},{onConflict:'user_id,kind'});if(error)throw error;return keys[kind]=token;
}
window.DIARY={sleep:''};
const sleepKey=()=>key('sleep').then(t=>{DIARY.sleep=FN+'sleep?t='+t+'&m=';if($('wd').open)$('wa-url').value=DIARY.sleep},()=>{});
signed.then(sleepKey);
function feed(t){const u=FN+'ics?t='+t;$('cd-u').value=u;$('cd-w').href=u.replace(/^https/,'webcal')}
const load=async fresh=>{say($('cd-m'),'');try{feed(await key('ics',fresh));if(fresh)say($('cd-m'),'새 주소로 바꿨습니다. 전에 등록한 캘린더는 더 이상 갱신되지 않으니 새로 등록하세요.')}catch{say($('cd-m'),'주소를 만들지 못했습니다. 인터넷 연결을 확인하고 다시 열어 주세요.')}};
$('cd-c').onclick=async()=>{if(!$('cd-u').value)return;try{await navigator.clipboard.writeText($('cd-u').value);say($('cd-m'),'주소를 복사했습니다.')}catch{$('cd-u').select();say($('cd-m'),'주소를 길게 눌러 복사하세요.')}};
$('cd-n').onclick=()=>load(true);

// --- 설정 창에 연결과 로그아웃 ---
const box=document.createElement('div');box.id='acct';box.innerHTML='<b>연결과 계정</b><div class="row"><button id="ac-c">캘린더와 인스팅트 연결</button><button data-act="watch">AutoSleep 연결</button><button id="ac-o">로그아웃</button></div><span class="mute" id="ac-e"></span>';$('st').append(box);
signed.then(u=>$('ac-e').textContent=u.email||'');
$('ac-c').onclick=()=>{$('cd').showModal();load()};
$('ac-o').onclick=()=>sb.auth.signOut({scope:'local'});

// --- Claude: 서버 함수(diary-ask)가 대신 묻는다. 키는 서버에만 있다 ---
const CLAUDE=false; // API 요금이 들어 꺼 둔다. 켜려면 true로 바꾸고 Supabase에 ANTHROPIC_API_KEY를 등록한다
const SAY={no_key:'Claude 키가 아직 등록되지 않아 준비된 질문을 보여 드립니다.',bad_key:'등록한 Claude 키가 맞지 않습니다. 키를 다시 등록해 주세요.',no_credit:'Claude API 잔액이 부족합니다. Claude Console에서 충전해 주세요.',daily_limit:'오늘 Claude 사용 횟수를 다 썼습니다. 내일 다시 쓸 수 있습니다.'};
async function json(prompt,{signal}={}){
  const{data}=await sb.auth.getSession();
  const r=await fetch(URL_+'/functions/v1/diary-ask',{method:'POST',signal,headers:{'Content-Type':'application/json',apikey:KEY_,Authorization:'Bearer '+data.session?.access_token},body:JSON.stringify({prompt})});
  const o=await r.json().catch(()=>({}));
  if(!r.ok)throw Object.assign(new Error(o.code||'failed'),{code:o.code==='no_key'?'not_granted':o.code||'failed',say:SAY[o.code]});
  const t=String(o.text||''),i=t.search(/[[{]/),j=Math.max(t.lastIndexOf(']'),t.lastIndexOf('}'));return JSON.parse(t.slice(i,j+1));
}

window.claude={use:async n=>{if(n==='db'){await signed;return db}if(n==='user'){const u=await signed;return{id:async()=>u.id}}
  if(n==='downloads')return{save:async({filename,data})=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([data],{type:'text/calendar'}));a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1e4)}};
  if(n==='sample'&&CLAUDE){await signed;return{json}}
  return null}};
}
