const $=i=>document.getElementById(i);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const BASE=SUPABASE_URL.replace(/\/$/,'');
let session=null,isAdmin=false;
try{session=JSON.parse(sessionStorage.getItem('bc-admin'))}catch(e){}
const keep=s=>{session=s;try{s?sessionStorage.setItem('bc-admin',JSON.stringify(s)):sessionStorage.removeItem('bc-admin')}catch(e){}};

async function call(path,{method='GET',body,headers={},raw}={},retry=true){
 const h={apikey:SUPABASE_KEY,...headers};
 if(session)h.Authorization='Bearer '+session.access_token;
 if(body&&!raw){h['Content-Type']='application/json';body=JSON.stringify(body)}
 const r=await fetch(BASE+path,{method,headers:h,body});
 if(r.status==401&&session&&retry){
  const t=await fetch(BASE+'/auth/v1/token?grant_type=refresh_token',{method:'POST',headers:{apikey:SUPABASE_KEY,'Content-Type':'application/json'},body:JSON.stringify({refresh_token:session.refresh_token})});
  if(t.ok)keep(await t.json());else{keep(null);isAdmin=false;D.me=null;D.mine=[];gate()}
  return call(path,{method,body:body&&!raw?JSON.parse(body):body,headers,raw},false);
 }
 const text=await r.text();let data=null;try{data=text?JSON.parse(text):null}catch(e){}
 if(!r.ok)throw new Error(data?.message||data?.msg||data?.error_description||'Request failed ('+r.status+')');
 return data;
}
const get=(t,q='select=*&order=id')=>call(`/rest/v1/${t}?${q}`);
// Writes ask for the changed row back, so a change blocked by security rules is reported.
async function write(method,path,body){
 const rows=await call('/rest/v1/'+path,{method,body,headers:{Prefer:'return=representation'}});
 if(!rows||!rows.length)throw new Error('Nothing was changed. Check that you are signed in as admin.');
 return rows[0];
}
const add=(t,b)=>write('POST',t,b),edit=(t,id,b)=>write('PATCH',`${t}?id=eq.${id}`,b),del=(t,id)=>write('DELETE',`${t}?id=eq.${id}`);

let D={cats:[],items:[],bcats:[],secs:[],opts:[],look:{},orders:[],custs:[],mine:[],me:null};
let signingUp=false;
const uidOf=()=>session?.user?.id;
let cat=0,cart={},custom={},bcat=null,acat=null,sel={},editing={},pic=null;

async function load(){
 const [cats,items,bcats,secs,opts,look]=await Promise.all([get('categories','select=*&order=sort,id'),get('menu_items'),get('build_categories'),get('build_sections','select=*&order=sort,id'),get('build_options'),get('site_settings')]);
 Object.assign(D,{cats,items,bcats,secs,opts,look:look[0]||{}});
 if(isAdmin){
  [D.orders,D.custs]=await Promise.all([get('orders','select=*,order_items(*),customers(name,phone,customer_code)&order=id.desc&limit=200'),get('customers','select=*&order=created_at.desc')]);
 }else{D.orders=[];D.custs=[]}
 D.me=null;D.mine=[];
 if(uidOf()){const [me,mine]=await Promise.all([get('customers','select=*&id=eq.'+uidOf()),get('orders','select=*,order_items(*)&order=id.desc&limit=50&customer_id=eq.'+uidOf())]);D.me=me[0]||null;D.mine=mine}
}
const sOf=b=>D.secs.filter(s=>s.build_category_id==b),oOf=s=>D.opts.filter(o=>o.section_id==s);
const chosen=b=>sOf(b).flatMap(s=>oOf(s.id).filter(o=>sel[o.id]).map(o=>({s,o})));
const opt=(list,v)=>list.map(x=>`<option value="${x.id}" ${x.id==v?'selected':''}>${esc(x.name)}</option>`).join('');
const table=(rows,empty)=>rows.length?'<table>'+rows.join('')+'</table>':`<p>${empty}</p>`;

function drawShop(){
 const used=D.cats.filter(c=>D.items.some(m=>m.category_id==c.id));if(!used.some(c=>c.id==cat))cat=0;
 $('cats').innerHTML=[{id:0,name:'All'},...used].map(c=>`<button data-act="cat" data-id="${c.id}" class="${c.id==cat?'on':''}">${esc(c.name)}</button>`).join('');
 $('menu').innerHTML=D.items.filter(m=>!cat||m.category_id==cat).map(m=>`<div class="card">${m.image_url?`<img class="thumb" src="${esc(m.image_url)}" alt="${esc(m.name)}">`:''}<b>${esc(m.name)}</b>${m.description?`<br><small>${esc(m.description)}</small>`:''}<div class="row"><span>₹${m.price}</span>${m.available?`<button data-act="add" data-id="${m.id}">Add</button>`:'<span>Sold out</span>'}</div></div>`).join('')||'<p>The menu is being updated.</p>';
 let t=0,h='';for(const k in cart){const m=k[0]=='c'?custom[k]:D.items.find(x=>x.id==k&&x.available);if(!m){delete cart[k];continue}t+=m.price*cart[k];h+=`<div class="row"><span>${esc(m.name)}</span><span><button data-act="qty" data-id="${k}" data-d="-1" aria-label="Less">−</button> ${cart[k]} <button data-act="qty" data-id="${k}" data-d="1" aria-label="More">+</button></span></div>`}
 $('cart').innerHTML=h?h+`<p><b>Total ₹${t}</b></p>`:'<p>Add something sweet to start.</p>';
 const live=D.bcats.filter(b=>sOf(b.id).some(s=>oOf(s.id).length)),b=live.find(x=>x.id==bcat)||live[0];bcat=b?.id;
 if(!b){$('opts').innerHTML='<p>Nothing to build yet.</p>';return}
 sOf(b.id).forEach(s=>{const o=oOf(s.id);if(s.choose_one&&o.length&&!o.some(x=>sel[x.id]))sel[o[0].id]=true});
 const total=chosen(b.id).reduce((a,x)=>a+x.o.price,0);
 $('opts').innerHTML=`<div class="row" style="justify-content:flex-start">${live.map(x=>`<button data-act="bcat" data-id="${x.id}" class="${x==b?'on':''}">${esc(x.name)}</button>`).join('')}</div>`+
 sOf(b.id).filter(s=>oOf(s.id).length).map(s=>`<h2>${esc(s.name)}</h2><small>${s.choose_one?'Choose one':'Choose any (optional)'}</small><div class="row" style="justify-content:flex-start">${oOf(s.id).map(o=>`<button data-act="pick" data-id="${o.id}" aria-pressed="${!!sel[o.id]}" class="${sel[o.id]?'on':''}">${esc(o.name)}${o.price?' · ₹'+o.price:''}</button>`).join('')}</div>`).join('')+
 `<p><b>Your ${esc(b.name)}: ₹${total}</b></p><button class="go" data-act="custom" ${total?'':'disabled'}>Add to cart</button>`;
}
const btn=(a,id,label)=>`<button data-act="${a}" data-id="${id}">${label}</button>`;
function drawAdmin(){
 if(!isAdmin)return;
 const was=$('ic').value;$('ic').innerHTML='<option value="">Choose a category</option>'+opt(D.cats,was);
 $('clist').innerHTML=table(D.cats.map(c=>`<tr><td>${esc(c.name)}<br><small>Items: ${D.items.filter(m=>m.category_id==c.id).length}</small></td><td>${btn('cedit',c.id,'Rename')} ${btn('cdel',c.id,'Delete')}</td></tr>`),'No categories yet.');
 $('items').innerHTML=table(D.items.map(m=>`<tr><td>${m.image_url?`<img src="${esc(m.image_url)}" alt="" width="48" height="48" style="object-fit:cover;border-radius:8px"><br>`:''}${esc(m.name)}<br><small>${esc(D.cats.find(c=>c.id==m.category_id)?.name)}</small></td><td>₹${m.price}</td><td>${btn('iedit',m.id,'Edit')} ${btn('isold',m.id,m.available?'Mark sold out':'Mark available')} ${btn('idel',m.id,'Delete')}</td></tr>`),'No items yet.');
 const a=D.bcats.find(b=>b.id==acat)||D.bcats[0];acat=a?.id;$('acat').innerHTML=opt(D.bcats,acat);$('bedit').hidden=!a;
 if(a){const secs=sOf(a.id),w=$('osec').value;$('osec').innerHTML=opt(secs,editing.o?.section_id||w);$('of').hidden=!secs.length;
  $('tree').innerHTML=secs.map(s=>`<h3>${esc(s.name)} <small>(${s.choose_one?'choose one':'choose any'})</small></h3>${btn('sedit',s.id,'Edit section')} ${btn('sdel',s.id,'Delete section')}${table(oOf(s.id).map(o=>`<tr><td>${esc(o.name)}</td><td>₹${o.price}</td><td>${btn('oedit',o.id,'Edit')} ${btn('odel',o.id,'Delete')}</td></tr>`),'No options yet.')}`).join('')||'<p>Add a section such as Base or Filling.</p>'}
 $('orders').innerHTML=table(D.orders.map(o=>`<tr><td>#${o.id} ${esc(o.customers?.name)}<br><small>${esc(o.customers?.customer_code)} · ${esc(o.customers?.phone)}<br>${new Date(o.created_at).toLocaleString('en-IN')}</small></td><td>${o.order_items.map(i=>esc(i.name)+' × '+i.qty).join(', ')}<br><b>₹${o.total}</b> · ${o.mode} · ${o.payment}${o.paid?' · Paid':''}<br><small>${esc(o.address)}</small></td><td><select data-order="${o.id}" aria-label="Status">${['New','Preparing','Ready','Completed','Cancelled'].map(s=>`<option ${s==o.status?'selected':''}>${s}</option>`).join('')}</select></td></tr>`),'No orders yet. ');
 $('custs').innerHTML=table(D.custs.map(c=>`<tr><td>${esc(c.customer_code)}</td><td>${esc(c.name)}<br><small>${esc(c.email)}</small></td><td>${esc(c.phone)}<br><small>${esc(c.address)}</small></td></tr>`),'No customers yet.');
}
const FONTS=['Lilita One','Nunito','Poppins','Chewy','Pacifico','Lora','Arial','Georgia'];
const LOOK={hf:'heading_font',bf2:'text_font',fs:'text_size',c1:'accent_color',c2:'text_color',c3:'background_color'};
const COL={c1:['--pink','#e8307f'],c2:['--ink','#3b1a12'],c3:['--bg','#fff1f4']};
function applyLook(){
 const L=D.look,r=document.documentElement,hf=L.heading_font||'Lilita One',tf=L.text_font||'Nunito',fs=L.text_size||16;
 $('hf').value=hf;$('bf2').value=tf;$('fs').value=fs;
 document.body.style.fontFamily=`"${tf}",system-ui,sans-serif`;document.body.style.fontSize=fs+'px';$('hs').textContent=`h2{font-family:"${hf}",sans-serif}`;
 if(Object.keys(COL).some(k=>L[LOOK[k]]))r.dataset.theme='light';else delete r.dataset.theme;
 for(const[k,[v,d]]of Object.entries(COL)){const c=L[LOOK[k]];$(k).value=c||d;c?r.style.setProperty(v,c):r.style.removeProperty(v)}
}
function gate(){
 $('login').hidden=isAdmin;$('panel').hidden=!isAdmin;
 const on=!!session;
 document.querySelectorAll('.guest').forEach(x=>x.hidden=on);document.querySelectorAll('.user').forEach(x=>x.hidden=!on);
 $('acct').hidden=on;$('co').hidden=!on;$('ask').hidden=on;
}
function drawMine(){
 if(!session){$('hist').innerHTML='';return}
 const me=D.me;
 $('hist').innerHTML=`<p>Hi, ${esc(me?.name)} · Customer ID ${esc(me?.customer_code)}</p>`+(D.mine.map(o=>`<div class="card" style="margin-bottom:12px"><div class="row"><b>Order #${o.id}</b><b>${o.status}</b></div><p>${o.order_items.map(i=>esc(i.name)+' × '+i.qty).join(', ')}<br>₹${o.total} · ${o.mode} · Cash</p></div>`).join('')||'<p>No orders yet.</p>');
}
function fillCheckout(){const m=D.me;if(!m)return;for(const[f,v]of[['nm',m.name],['ph',m.phone],['ad',m.address]])if(!$(f).value)$(f).value=v||''}
const show=v=>{['shop','build','mine','admin'].forEach(i=>$(i).hidden=i!=v);scrollTo(0,0)};
function authMode(up){signingUp=up;show('mine');$('at').textContent=$('ab').textContent=up?'Sign up':'Sign in';
 document.querySelectorAll('.up').forEach(x=>{x.hidden=!up;x.required=up});$('cp').autocomplete=up?'new-password':'current-password';$('cp').minLength=up?8:0;say('')}
async function signIn(s){keep(s);cart={};isAdmin=false;try{isAdmin=await call('/rest/v1/rpc/is_admin',{method:'POST',body:{}})===true}catch(e){}}
function signOut(){call('/auth/v1/logout?scope=local',{method:'POST'}).catch(()=>{});keep(null);isAdmin=false;cart={};D.me=null;D.mine=[];D.orders=[];D.custs=[];reset();$('co').reset();$('acct').reset();$('ad').hidden=false;$('ad').required=true;show('shop')}
function draw(){gate();applyLook();drawShop();drawAdmin();drawMine();fillCheckout()}
const say=t=>{$('status').textContent=t;$('status').hidden=!t};
async function run(job,ok){
 try{say('Please wait…');await job();await load();draw();say(ok||'')}
 catch(e){try{await load();draw()}catch(_){}say('Could not complete: '+e.message)}
}
function reset(){editing={};pic=null;['cf','it','ncat','sf','of'].forEach(f=>$(f).reset());$('cb').textContent='Add category';$('ncb').textContent='Add category';$('sb').textContent='Add section';$('ob').textContent='Add option';$('osec').disabled=false;showPic('');document.querySelector('[data-act=bdel]').textContent='Delete category'}
function showPic(src){$('prev').hidden=$('rmimg').hidden=!src;src?$('prev').src=src:$('prev').removeAttribute('src');$('img').value=''}

document.addEventListener('click',e=>{
 const b=e.target.closest('button');if(!b)return;const d=b.dataset,id=+d.id,a=d.act;
 if(d.v){show(d.v);if(d.v=='mine'){if(session)run(async()=>{});else authMode(false)}return}
 if(d.auth){authMode(d.auth=='up');return}
 if(!a)return;
 if(['cdel','idel','bdel','sdel','odel'].includes(a)&&!b.textContent.startsWith('Confirm')){b.textContent='Confirm delete';return}
 const find=l=>l.find(x=>x.id==id);
 if(a=='cat')cat=id;
 if(a=='add')cart[id]=(cart[id]||0)+1;
 if(a=='qty'){cart[d.id]+=+d.d;if(cart[d.id]<1)delete cart[d.id]}
 if(a=='bcat'){bcat=id;sel={}}
 if(a=='pick'){const o=find(D.opts),s=D.secs.find(s=>s.id==o.section_id);if(s.choose_one){oOf(s.id).forEach(x=>delete sel[x.id]);sel[id]=true}else sel[id]=!sel[id]}
 if(a=='custom'){const c=D.bcats.find(x=>x.id==bcat),x=chosen(bcat),k='c'+x.map(y=>y.o.id).join('-');custom[k]={ids:x.map(y=>y.o.id),name:`Custom ${c.name} (${x.map(y=>y.s.name+': '+y.o.name).join(', ')})`,price:x.reduce((t,y)=>t+y.o.price,0)};cart[k]=(cart[k]||0)+1;$('build').hidden=true;$('shop').hidden=false}
 if(['cat','add','qty','bcat','pick','custom'].includes(a))return drawShop();
 if(a=='signout'){signOut();run(async()=>{},'Signed out.');return}
 if(a=='cedit'){reset();editing.c=find(D.cats);$('cn').value=editing.c.name;$('cb').textContent='Save name';$('cn').focus()}
 if(a=='cdel'){if(D.items.some(m=>m.category_id==id))return say('This category still has items. Move or delete them first.');run(()=>del('categories',id),'Category deleted.')}
 if(a=='iedit'){reset();const m=editing.i=find(D.items);$('in').value=m.name;$('idesc').value=m.description;$('ic').value=m.category_id;$('ip').value=m.price;pic=null;showPic(m.image_url||'');$('in').focus()}
 if(a=='isold'){const m=find(D.items);run(()=>edit('menu_items',id,{available:!m.available}),'Saved.')}
 if(a=='idel'){reset();run(()=>del('menu_items',id),'Item deleted.')}
 if(a=='bren'&&acat){reset();editing.b=D.bcats.find(x=>x.id==acat);$('nc').value=editing.b.name;$('ncb').textContent='Save name';$('nc').focus()}
 if(a=='bdel'){const x=acat;acat=null;reset();run(()=>del('build_categories',x),'Category deleted.')}
 if(a=='sedit'){reset();const s=editing.s=find(D.secs);$('sn').value=s.name;$('st').value=s.choose_one?'one':'any';$('sb').textContent='Save section';$('sn').focus()}
 if(a=='sdel'){reset();run(()=>del('build_sections',id),'Section deleted.')}
 if(a=='oedit'){reset();const o=editing.o=find(D.opts);$('osec').innerHTML=opt(sOf(acat),o.section_id);$('osec').disabled=true;$('bn').value=o.name;$('bp').value=o.price;$('ob').textContent='Save option';$('bn').focus()}
 if(a=='odel'){reset();run(()=>del('build_options',id),'Option deleted.')}
});
const on=(f,fn)=>$(f).onsubmit=e=>{e.preventDefault();fn()};
on('login',async()=>{
 try{say('Signing in…');
  await signIn(await call('/auth/v1/token?grant_type=password',{method:'POST',body:{email:$('le').value.trim(),password:$('lp').value}}));
  if(!isAdmin){signOut();draw();show('admin');return say('This account is not an admin.')}
  $('lp').value='';await load();draw();say('Signed in.');
 }catch(e){say('Sign in failed: '+e.message)}
});
let busy=false;
on('acct',async()=>{
 if(busy)return;busy=true;
 try{say('Please wait…');
  const email=$('ce').value.trim(),password=$('cp').value;
  const r=signingUp?await call('/auth/v1/signup',{method:'POST',body:{email,password,data:{name:$('an').value.trim(),phone:$('ap').value}}})
   :await call('/auth/v1/token?grant_type=password',{method:'POST',body:{email,password}});
  if(!r?.access_token){say('Check your email to confirm your account, then tap Sign in.');return}
  await signIn(r);$('acct').reset();await load();draw();show('shop');say(signingUp?'Account created. You are signed in.':'Signed in.');
 }catch(e){say((signingUp?'Sign up':'Sign in')+' failed: '+e.message)}
 finally{busy=false}
});
$('mode').onchange=()=>{const p=$('mode').value=='Pickup';$('ad').hidden=p;$('ad').required=!p};
let placing=false;
on('co',async()=>{
 if(placing)return;
 const keys=Object.keys(cart);if(!keys.length)return say('Your cart is empty. Add an item first.');
 const mode=$('mode').value,name=$('nm').value.trim(),phone=$('ph').value,address=$('ad').value.trim();
 const p_items=keys.map(k=>k[0]=='c'?{option_ids:custom[k].ids,qty:cart[k]}:{item_id:+k,qty:cart[k]});
 placing=true;
 try{say('Placing your order…');
  await write('PATCH','customers?id=eq.'+uidOf(),mode=='Delivery'?{name,phone,address}:{name,phone});
  const no=await call('/rest/v1/rpc/place_order',{method:'POST',body:{p_mode:mode,p_address:mode=='Delivery'?address:'',p_payment:'Cash',p_items}});
  cart={};drawShop();say(`Order #${no} placed. Pay by cash. See My orders for status.`);
  try{await load();draw()}catch(e){}
 }catch(e){say('Order not placed: '+e.message)}
 finally{placing=false}
});
on('cf',()=>{const name=$('cn').value.trim(),c=editing.c;if(!name)return;run(async()=>{c?await edit('categories',c.id,{name}):await add('categories',{name,sort:D.cats.length});reset()},'Saved.')});
on('it',()=>{
 const m=editing.i,v={name:$('in').value.trim(),description:$('idesc').value.trim(),category_id:+$('ic').value,price:+$('ip').value};
 run(async()=>{
  if(pic){const path=`item-${Date.now()}.jpg`;await call('/storage/v1/object/menu-photos/'+path,{method:'POST',body:pic.blob,raw:true,headers:{'Content-Type':'image/jpeg'}});v.image_url=`${BASE}/storage/v1/object/public/menu-photos/${path}`}
  else if(pic===false)v.image_url=null;
  m?await edit('menu_items',m.id,v):await add('menu_items',v);reset();
 },'Item saved.')});
on('ncat',()=>{const name=$('nc').value.trim(),b=editing.b;if(!name)return;run(async()=>{const r=b?await edit('build_categories',b.id,{name}):await add('build_categories',{name});acat=r.id;reset()},'Saved.')});
on('sf',()=>{const v={name:$('sn').value.trim(),choose_one:$('st').value=='one'},s=editing.s;if(!v.name)return;run(async()=>{s?await edit('build_sections',s.id,v):await add('build_sections',{...v,build_category_id:acat,sort:sOf(acat).length});sel={};reset()},'Saved.')});
on('of',()=>{const v={name:$('bn').value.trim(),price:+$('bp').value},o=editing.o,section_id=+$('osec').value;if(!v.name)return;run(async()=>{o?await edit('build_options',o.id,v):await add('build_options',{...v,section_id});reset()},'Saved.')});
on('look',()=>{});
$('look').onchange=e=>{const k=LOOK[e.target.id];if(k)run(()=>edit('site_settings',1,{[k]:k=='text_size'?+e.target.value:e.target.value}),'Look saved.')};
$('lr').onclick=()=>run(()=>edit('site_settings',1,{heading_font:'Lilita One',text_font:'Nunito',text_size:16,accent_color:null,text_color:null,background_color:null}),'Original look restored.');
$('acat').onchange=()=>{acat=+$('acat').value;reset();drawAdmin()};
document.addEventListener('change',e=>{const id=e.target.dataset.order;if(id)run(()=>edit('orders',id,{status:e.target.value}),'Order updated.')});
$('img').onchange=()=>{const f=$('img').files[0];if(!f)return;const i=new Image(),u=URL.createObjectURL(f);
 i.onload=()=>{const k=Math.min(1,800/Math.max(i.width,i.height)),c=document.createElement('canvas');c.width=i.width*k;c.height=i.height*k;const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);x.drawImage(i,0,0,c.width,c.height);URL.revokeObjectURL(u);c.toBlob(blob=>{pic={blob};showPic(c.toDataURL('image/jpeg',.7));say('Photo ready. Tap Save item.')},'image/jpeg',.8)};
 i.onerror=()=>{URL.revokeObjectURL(u);say('Could not read that photo. Try a JPG or PNG.')};i.src=u};
$('rmimg').onclick=()=>{pic=false;showPic('');say('Tap Save item to remove the photo.')};
$('hf').innerHTML=$('bf2').innerHTML=FONTS.map(f=>`<option>${f}</option>`).join('');
(async()=>{
 gate();
 try{
  if(session){try{isAdmin=await call('/rest/v1/rpc/is_admin',{method:'POST',body:{}})===true}catch(e){keep(null)}}
  say('Loading menu…');await load();draw();say('');
 }catch(e){say('Could not load the menu: '+e.message)}
})();
