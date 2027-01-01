const modal=document.getElementById('modal');
const body=document.getElementById('modalbody');
const PROFILE_KEY='evefindProfilesV3';
let backendReady=false;
let currentFilter='all';
let currentChefSpecialty='';
let pendingRole='Customer', pendingName='', pendingMobile='', reqId=null, otpIdentifier=null;
let msg91Ready=false, msg91InitPromise=null, resendTimer=null, resendSeconds=30;
let bookingState=null;
const STAFF_ROLES=['Waiter','Captain','Butler','Manager','Chef Helper','Chef','Housekeeping'];
const STAFF_TYPES=['waiter','captain','butler','manager','chefhelper','chef','housekeeping'];

const ROLE_META={
 Customer:{label:'Customer',kind:'Hire',image:'assets/role/customer.svg',desc:'Find and book event professionals.'},
 Waiter:{label:'Waiter',kind:'Staff',image:'assets/ui/waiters.jpg',desc:'Build your professional profile.'},
 Captain:{label:'Service Captain',kind:'Staff',image:'assets/ui/captains.jpg',desc:'Show floor coordination experience.'},
 Butler:{label:'Premium Butler',kind:'Staff',image:'assets/ui/butlers.jpg',desc:'Present premium hospitality skills.'},
 Manager:{label:'Event Manager',kind:'Staff',image:'assets/ui/manager.jpg',desc:'Manage event-service requests.'},
 'Chef Helper':{label:'Chef Helper',kind:'Staff',image:'assets/ui/chef-helper.jpg',desc:'Support chefs with preparation and kitchen service.'},
 Chef:{label:'Chef',kind:'Staff',image:'assets/ui/chef.jpg',desc:'Offer specialty cuisine and professional chef services.'},
 Housekeeping:{label:'Housekeeping Professional',kind:'Staff',image:'assets/ui/housekeeping.jpg',desc:'Offer event and hospitality housekeeping services.'},
 Agency:{label:'Agency',kind:'Manage',image:'assets/role/agency.svg',desc:'Present and manage your team.'}
};

function qs(id){return document.getElementById(id)}
function esc(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function show(html){modal.dataset.requiredAadhaar='0';body.innerHTML=html;modal.classList.add('show');modal.setAttribute('aria-hidden','false')}
function closeModal(){if(modal.dataset.requiredAadhaar==='1')return;modal.classList.remove('show');modal.setAttribute('aria-hidden','true');stopResendTimer()}
function isAadhaarRequiredRole(role){return STAFF_ROLES.includes(role)||role==='Agency'}
modal.addEventListener('click',e=>{if(e.target===modal)closeModal()});
function toggleMenu(){qs('mobileMenu')?.classList.toggle('show')}
function closeMenu(){qs('mobileMenu')?.classList.remove('show')}
document.addEventListener('click',e=>{const menu=qs('mobileMenu'),btn=document.querySelector('.menu-btn');if(menu?.classList.contains('show')&&!menu.contains(e.target)&&!btn?.contains(e.target))closeMenu();});

async function apiJSON(url,options={}){
 const r=await fetch(url,{credentials:'same-origin',headers:{'Content-Type':'application/json',...(options.headers||{})},...options});
 const data=await r.json().catch(()=>({}));
 if(!r.ok) throw new Error(data.error||data.message||`Request failed (${r.status})`);
 return data;
}
function localSession(){return localStorage.getItem('evefindLoggedIn')==='1'}
async function getMe(){
  if(localStorage.getItem('evefindLoggedIn')==='1'){
    return {ok:true, user:{
      id: localStorage.getItem('evefindVerifiedId')||'local',
      role: localStorage.getItem('evefindVerifiedRole')||'Customer',
      name: localStorage.getItem('evefindName')||'User',
      mobile: localStorage.getItem('evefindMobile')||''
    }, profile:{}};
  }
  return null;
}
async function hasLiveSession(){return !!(await getMe())}

async function initBackend(){
 try{const s=await apiJSON('/api/backend-status',{method:'GET'});backendReady=Boolean(s.firebaseReady&&s.sessionReady)}catch(_){backendReady=false}
 await updateAuthUI();
}
async function updateAuthUI(){
 const b=qs('authBtn');
 const me=await getMe();
 const authenticated=Boolean(me);
 document.body.classList.toggle('is-authenticated',authenticated);
 if(b){
  if(authenticated){
    b.textContent=`${me.user.role} · Dashboard`;
    b.onclick=()=>openView('dashboard');
    // Add logout option
    if(!document.getElementById('logoutBtn')){
      const lb=document.createElement('button');
      lb.id='logoutBtn';
      lb.className='btn btn-ghost';
      lb.textContent='Logout';
      lb.style.marginLeft='8px';
      lb.onclick=logout;
      b.parentNode.appendChild(lb);
    }
  }else{
    b.textContent='Login';
    b.onclick=openLogin;
    const lb=document.getElementById('logoutBtn');
    if(lb)lb.remove();
  }
}
 const mb=document.querySelector('#mobileMenu button'); if(mb)mb.textContent=authenticated?`${me.user.role} · My dashboard`:'Login / Create account';
 const tipsBtn=qs('tipsBtn'),mobileTips=qs('mobileTipsLink');
 const isStaff=Boolean(me&&STAFF_ROLES.includes(me.user.role));
 if(tipsBtn)tipsBtn.hidden=!isStaff;
 if(mobileTips)mobileTips.hidden=!isStaff;
 document.querySelectorAll('.auth-public-only,.public-only-content').forEach(el=>{el.hidden=authenticated;});
 const staffPlan=qs('staffProPlan'),agencyPlan=qs('agencyPlan'),agencyBtn=qs('agencyPlanBtn'),agencyText=qs('agencyPlanText');
 document.body.classList.toggle('customer-mode',Boolean(me&&me.user.role==='Customer'));
 document.body.classList.toggle('staff-mode',Boolean(me&&STAFF_ROLES.includes(me.user.role)));
 if(me?.user.role==='Customer'){
   if(staffPlan)staffPlan.hidden=true;
   if(agencyBtn){agencyBtn.textContent='Hire Agencies';agencyBtn.onclick=()=>openView('find','agency');}
   if(agencyText)agencyText.textContent='Find and hire professional agencies for your event.';
 }else{
   if(staffPlan)staffPlan.hidden=false;
   if(agencyBtn){agencyBtn.textContent='Join Free';agencyBtn.onclick=()=>openJoin('Agency');}
   if(agencyText)agencyText.textContent='Present your team and manage customer requests.';
 }
 return me;
}
async function handleAuth(){const me=await getMe();if(me)openView('dashboard');else openLogin()}
async function logout(){try{await fetch('/api/logout',{method:'POST'})}catch(_){};['evefindLoggedIn','evefindVerifiedId','evefindVerifiedRole','evefindName'].forEach(k=>localStorage.removeItem(k));await updateAuthUI();openView('home')}

async function refreshProfiles(){
 try{
  const x=await apiJSON('/api/profiles',{method:'GET',cache:'no-store'});
  window.eveFindProfiles=Array.isArray(x.profiles)?x.profiles:[];
  return window.eveFindProfiles;
 }catch(e){
  window.eveFindProfiles=[];
  return [];
 }
}

function routeFromLocation(){
 const id=(location.hash||'#home').slice(1);
 const state=history.state||{};
 const filter=state.view===id?state.filter:null;
 if(qs(id)?.classList.contains('view')) openView(id,filter,{history:false});
 else openView('home',null,{history:false});
}
function openView(id,filter=null,options={}){
 // Authenticated users never enter the public Home/Join experience.
 // Public marketing and role-selection remain available only to logged-out visitors.
 if((id==='home'||id==='join') && localSession()){id='dashboard';filter=null;}
 document.querySelectorAll('.view').forEach(v=>v.classList.remove('active'));
 const v=qs(id);if(v)v.classList.add('active');
 window.scrollTo({top:0,behavior:'auto'});closeMenu();
 if(options.history!==false){
   const nextHash='#'+id;
   const same=location.hash===nextHash && history.state?.view===id && history.state?.filter===filter;
   if(!same) history.pushState({view:id,filter:filter||null},'',nextHash);
 }
 if(id==='find'){if(filter)currentFilter=filter;refreshProfiles().then(renderStaff)}
 if(id==='dashboard')renderDashboard();
}
window.addEventListener('popstate',routeFromLocation);
window.addEventListener('hashchange',()=>{
 const id=(location.hash||'#home').slice(1);
 if(qs(id)?.classList.contains('view') && history.state?.view!==id) routeFromLocation();
});

async function openJoin(role){
 const existing=await getMe();
 if(existing){
   const current=existing.user.role;
   if(current===role){openView('dashboard');return}
   show(`<div class="notice-icon">✓</div><h2>You are already signed in</h2><p>Your current EveFind role is <b>${esc(current)}</b>. A single account has one role, so your dashboard stays focused on that role.</p><div class="modal-actions"><button class="btn btn-primary" onclick="closeModal();openView('dashboard')">Open my dashboard</button><button class="btn btn-ghost" onclick="logout();closeModal()">Logout & switch role</button></div>`);return;
 }
 const m=ROLE_META[role]||ROLE_META.Customer;pendingRole=role;
 show(`<div class="role-modal-visual"><img src="${m.image}" alt="${esc(m.label)}"></div><div class="eyebrow">${esc(m.kind)}</div><h2>Join EveFind as ${esc(m.label)}</h2><p>${esc(m.desc)} Mobile verification creates your account and keeps your workspace role-specific.</p><div class="role-mini-grid">${['Customer',...STAFF_ROLES,'Agency'].map(r=>{const x=ROLE_META[r];return `<button class="role-mini ${r===role?'selected':''}" onclick="openJoin('${r}')"><img src="${x.image}"><span>${esc(x.label)}</span></button>`}).join('')}</div><label>Name / agency name<input id="joinName" maxlength="120" placeholder="Your full name" value="${esc(localStorage.getItem('evefindName')||'')}"></label>${STAFF_ROLES.includes(role)?`<label>Age<input id="joinAge" type="number" min="18" max="100" inputmode="numeric" placeholder="18 or above"></label><label class="check-row"><input id="joinAgeConfirmed" type="checkbox"> I confirm that I am 18 years or older.</label>`:''}<label>Mobile number<input id="joinMobile" inputmode="numeric" maxlength="10" placeholder="10-digit mobile number"></label><label class="check-row"><input id="agreeTerms" type="checkbox"> I agree to the <a href="#terms" onclick="event.preventDefault();openView(\'terms\')">Terms & Conditions</a></label>
<label class="check-row"><input id="agreePrivacy" type="checkbox"> I agree to the <a href="#privacy" onclick="event.preventDefault();openView(\'privacy\')">Privacy Policy</a></label>
<button class="btn btn-primary btn-wide" onclick="startJoinOtp()">Continue to verification</button>`);
}
async function openLogin(){
 const existing=await getMe(); if(existing){openView('dashboard');return}
 show(`<div class="eyebrow">WELCOME BACK</div><h2>Login to EveFind</h2><p>Public browsing is open. Login is only needed for your own account, booking, profile management or payments.</p><div class="login-role-note"><b>Role stays with your account.</b><span>We won't ask you to become a Customer just because you are a Waiter.</span></div><label>Mobile number<input id="loginMobile" inputmode="numeric" maxlength="10" placeholder="10-digit mobile number"></label><button id="sendOtpBtn" class="btn btn-primary btn-wide" onclick="sendLoginOtp()">Send OTP</button><p id="otpStatus" class="status"></p><p class="form-note">New here? <button class="text-link" onclick="openJoin('Customer')">Create an account</button></p>`);
}

function resetMsg91(){msg91Ready=false;msg91InitPromise=null}
function loadMsg91Sdk(){
 return new Promise((resolve,reject)=>{
  if(typeof window.initSendOTP==='function'){resolve();return}
  const existing=document.querySelector('script[data-msg91-sdk="1"]');
  if(existing){
   existing.addEventListener('load',()=>resolve(),{once:true});
   existing.addEventListener('error',()=>reject(new Error('MSG91 SDK failed to load')),{once:true});
   return;
  }
  const s=document.createElement('script');
  s.type='text/javascript';
  s.async=true;
  s.dataset.msg91Sdk='1';
  s.src='https://verify.msg91.com/otp-provider.js';
  s.onload=()=>resolve();
  s.onerror=()=>reject(new Error('MSG91 SDK failed to load'));
  document.head.appendChild(s);
 });
}
async function initMsg91(){
 if(msg91Ready)return true;if(msg91InitPromise)return msg91InitPromise;
 msg91InitPromise=(async()=>{try{
   await loadMsg91Sdk();
   if(typeof window.initSendOTP!=='function')throw new Error('MSG91 OTP SDK is unavailable');
   const configuration={
     widgetId:"366c44746875333130393436",
     tokenAuth:"605738TFkvv79uyVt6b3564f6P1",
     exposeMethods:true,
     identifier:'',
     success:(data)=>{ window.__evefindMsg91Success=data; },
     failure:(error)=>{ window.__evefindMsg91Failure=error; }
   };
   window.initSendOTP(configuration);
   // MSG91 exposes sendOtp/retryOtp/verifyOtp asynchronously after initSendOTP.
   // Wait briefly instead of calling sendOtp before the SDK has finished wiring them.
   const started=Date.now();
   while(typeof window.sendOtp!=='function' || typeof window.verifyOtp!=='function' || typeof window.retryOtp!=='function'){
    if(Date.now()-started>8000)throw new Error('MSG91 OTP methods did not initialize');
    await new Promise(r=>setTimeout(r,100));
   }
   msg91Ready=true;
   return true;
 }catch(e){msg91InitPromise=null;msg91Ready=false;throw e}})();
 return msg91InitPromise
}
function stopResendTimer(){if(resendTimer){clearInterval(resendTimer);resendTimer=null}}
function startResendTimer(){stopResendTimer();resendSeconds=30;const b=qs('resendOtpBtn');if(b){b.disabled=true;b.textContent='Resend OTP (30s)'}resendTimer=setInterval(()=>{resendSeconds--;const x=qs('resendOtpBtn');if(!x){stopResendTimer();return}if(resendSeconds>0)x.textContent=`Resend OTP (${resendSeconds}s)`;else{stopResendTimer();x.disabled=false;x.textContent='Resend OTP'}},1000)}
function showOtp(){show(`<div class="eyebrow">MOBILE VERIFICATION</div><h2>Enter your OTP</h2><p>OTP sent to <b>+91 ${esc((otpIdentifier||'').slice(-10))}</b>.</p><label>6-digit OTP<input id="otp" inputmode="numeric" maxlength="6" placeholder="123456"></label><button class="btn btn-primary btn-wide" onclick="verifyOtpNow()">Verify OTP</button><button id="resendOtpBtn" class="btn btn-ghost btn-wide" onclick="retryOtpNow()" disabled>Resend OTP (30s)</button><p id="otpStatus" class="status"></p>`);startResendTimer()}
async function sendLoginOtp(){const mobile=qs('loginMobile')?.value.trim();if(!/^\d{10}$/.test(mobile)){qs('otpStatus').textContent='Enter a valid 10-digit mobile number.';return}pendingMobile=mobile;pendingRole=localStorage.getItem('evefindVerifiedRole')||'Customer';pendingName=localStorage.getItem('evefindName')||'';await sendOtpCommon(mobile)}
async function startJoinOtp(){const name=qs('joinName')?.value.trim();const mobile=qs('joinMobile')?.value.trim();if(!qs('agreeTerms')?.checked||!qs('agreePrivacy')?.checked){alert('Please accept Terms & Conditions and Privacy Policy.');return}if(!name){alert('Please enter your name.');return}if(STAFF_ROLES.includes(pendingRole)){const age=Number(qs('joinAge')?.value||0);const confirmed=Boolean(qs('joinAgeConfirmed')?.checked);if(age<18||age>100){alert('Staff registration requires age 18 or above.');return}if(!confirmed){alert('Please confirm that you are 18 years or older.');return}localStorage.setItem('evefindPendingAge',String(age));localStorage.setItem('evefindPendingAgeConfirmed','1')}if(!/^\d{10}$/.test(mobile)){alert('Please enter a valid 10-digit mobile number.');return}pendingName=name;pendingMobile=mobile;localStorage.setItem('evefindName',name);await sendOtpCommon(mobile)}
async function sendOtpCommon(mobile){
 const st=qs('otpStatus');if(st)st.textContent='Preparing secure OTP…';
 try{
  await initMsg91();
  otpIdentifier='91'+mobile;
  window.sendOtp(otpIdentifier,
   ()=>{showOtp()},
   (error)=>{if(st)st.textContent=error?.message||error?.description||'MSG91 OTP send failed'}
  );
 }catch(e){if(st)st.textContent=e.message||'OTP service failed';}
}
async function verifyOtpNow(){
 const otp=qs('otp')?.value.trim();const st=qs('otpStatus');
 if(!/^\d{6}$/.test(otp)){st.textContent='Enter the 6-digit OTP.';return}
 st.textContent='Verifying…';
 try{
  if(typeof window.verifyOtp!=='function')throw new Error('MSG91 OTP verification is not ready');
  window.verifyOtp(otp,
   async(data)=>{
    try{
     localStorage.setItem('evefindLoggedIn','1');
     localStorage.setItem('evefindVerifiedId','user_'+Date.now());
     localStorage.setItem('evefindVerifiedRole',pendingRole||'Customer');
     localStorage.setItem('evefindName',pendingName||'User');
     localStorage.setItem('evefindMobile',pendingMobile||'');
     await updateAuthUI();
     localStorage.removeItem('evefindPendingAge');
     localStorage.removeItem('evefindPendingAgeConfirmed');
     show(`<div class="success-mark">✓</div><h2>Welcome to EveFind</h2><p>Your <b>${esc(pendingRole||'Customer')}</b> workspace is ready.</p><button class="btn btn-primary btn-wide" onclick="closeModal();openView('dashboard')">Open my dashboard</button>`);
    }catch(e){st.textContent=e.message||'Verification failed'}
   },
   (error)=>{st.textContent=error?.message||error?.description||'OTP verification failed'}
  );
 }catch(e){st.textContent=e.message||'Verification failed'}
}
async function retryOtpNow(){
 const st=qs('otpStatus');if(st)st.textContent='Resending OTP…';
 try{
  if(typeof window.retryOtp!=='function')throw new Error('MSG91 OTP resend is not ready');
  window.retryOtp(null,()=>{if(st)st.textContent='OTP resent successfully.'},(error)=>{if(st)st.textContent=error?.message||error?.description||'OTP resend failed'});
  startResendTimer();
 }catch(e){if(st)st.textContent=e.message||'OTP resend failed'}
}
function openMapsForArea(){window.open('https://www.google.com/maps/search/?api=1&query=Delhi%20NCR%20event%20staff','_blank','noopener');}
function renderStaff(){
 const grid=qs('staffGrid');
 if(!grid)return;
 const all=Array.isArray(window.eveFindProfiles)?window.eveFindProfiles:[];
 const q=(qs('staffSearch')?.value||'').trim().toLowerCase();
 const filter=currentFilter||'all';
 const profiles=all.filter(s=>{
  const type=String(s.type||'').toLowerCase();
  const typeMatch=filter==='all'||type===filter;
  const specialtyMatch=!currentChefSpecialty || (type==='chef' && Array.isArray(s.chefSpecialties) && s.chefSpecialties.includes(currentChefSpecialty));
  const hay=[s.name,s.role,s.location,s.skills,s.services,s.experience,(s.chefSpecialties||[]).join(' ')].map(v=>String(v||'').toLowerCase()).join(' ');
  return typeMatch&&specialtyMatch&&(!q||hay.includes(q));
 });
 if(!profiles.length){
  grid.innerHTML='<div class="empty-state"><b>No matching professionals found.</b><span>Try another name, service or category.</span></div>';
  return;
 }
 grid.innerHTML=profiles.map(s=>{
  const image=s.profilePhoto||`assets/role/${s.type==='agency'?'agency':'staff'}.svg`;
  const verified=s.verified?'<span class="verified-chip">✓ Verified</span>':'';
  const rating=s.ratingCount?`<span class="rating-chip">★ ${Number(s.rating).toFixed(1)} · ${Number(s.ratingCount)}</span>`:'';
  const rate=s.rate?`₹${Number(s.rate).toLocaleString('en-IN')}/day`:'Rate on profile';
  const label=s.role||({waiter:'Event Waiter',captain:'Service Captain',butler:'Premium Butler',manager:'Event Manager',chefhelper:'Chef Helper',chef:'Chef',housekeeping:'Housekeeping Professional',agency:'Event Staff Agency'}[String(s.type||'').toLowerCase()]||'Event Professional');
  const services=s.services||s.skills||'Professional event service';
  return `<article class="staff-card">
   <div class="staff-image"><img src="${esc(image)}" alt="${esc(s.name||label)}"><span class="image-tag">${esc(label)}</span></div>
   <div class="staff-card-body">
    <div class="profile-badges"><span class="role-chip">${esc(label)}</span>${verified}${rating}</div>
    <h3>${esc(s.name||label)}</h3>
    <p>${esc(s.experience||services)}</p>
    <div class="staff-meta"><span>📍 ${esc(s.location||'Service area not added')}</span><span>✓ ${esc(services)}</span></div>
    <div class="staff-card-bottom"><b>${rate}</b><button class="btn btn-primary" onclick='viewStaff(${JSON.stringify(s).replace(/'/g,"&#39;")})'>View & Hire</button></div>
   </div>
  </article>`;
 }).join('');
}
function setFilter(type,btn){currentFilter=type;document.querySelectorAll('.filter').forEach(x=>x.classList.remove('active'));btn?.classList.add('active');if(type!=='chef'&&qs('chefSpecialtyFilter'))qs('chefSpecialtyFilter').value='';currentChefSpecialty='';renderStaff()}
function setChefSpecialty(value){currentChefSpecialty=value||'';if(currentChefSpecialty){currentFilter='chef';document.querySelectorAll('.filter').forEach(x=>x.classList.toggle('active',x.textContent.trim()==='Chefs'));}renderStaff()}
function viewStaff(s){
 const photos=Array.isArray(s.portfolioPhotos)?s.portfolioPhotos.slice(0,4):[];
 const image=s.profilePhoto||`assets/role/${s.type==='agency'?'agency':'staff'}.svg`;
 const gallery=photos.length?`<div class="gallery">${photos.map(x=>`<img src="${esc(x)}" alt="Portfolio photo">`).join('')}</div>`:'<div class="gallery-empty">Portfolio photos will appear here when the professional adds them.</div>';
 const mapQuery=s.location?encodeURIComponent(s.location):'';
 const agency=s.type==='agency';
 const verified=s.verified?'<span class="verified-chip">✓ Aadhaar verified</span>':'';
 const rating=s.ratingCount?`<span class="rating-chip">★ ${Number(s.rating).toFixed(1)} · ${Number(s.ratingCount)} reviews</span>`:'';
 const rate=s.rate?`₹${Number(s.rate).toLocaleString('en-IN')}/day`:'Set by professional';
 const mapLink=mapQuery?`<a class="btn btn-ghost" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${mapQuery}">Open in Google Maps</a>`:'';
 const action=s.demo?`<button class="btn btn-primary" onclick="showDemoBookingNotice()">Hire / Request</button>`:`<button class="btn btn-primary" onclick='startBooking(${JSON.stringify(s)})'>Hire / Request</button>`;
 show(`<div class="profile-modal"><div class="profile-cover"><img src="${esc(image)}" alt="${esc(s.name||s.role)}"><div><div class="profile-badges"><span class="role-chip">${esc(s.role)}</span>${verified}${rating}</div><h2>${esc(s.name||s.role)}</h2><p>📍 ${esc(s.location||'Service area not added')}</p></div></div><div class="profile-stats">${!agency&&s.age?`<div><b>${esc(s.age)}</b><small>Age</small></div>`:''}<div><b>${esc(s.experience||'—')}</b><small>Experience</small></div><div><b>${s.ratingCount?Number(s.rating).toFixed(1)+'/5':'—'}</b><small>Rating</small></div><div><b>${agency?'Team':(s.available===false?'Off':'Available')}</b><small>Status</small></div></div><div class="profile-copy"><div><h3>About</h3><p>${esc(s.experience||'Professional event-service profile. Add more experience details from your dashboard.')}</p><h3>Skills & services</h3><p>${esc(s.skills||s.services||'Professional event service')}</p>${s.type==='chef'&&Array.isArray(s.chefSpecialties)&&s.chefSpecialties.length?`<h3>Chef specializations</h3><p>${esc(s.chefSpecialties.join(' · '))}</p>`:''}</div><div class="map-card"><b>🧭 Service area</b><span>${esc(s.location||'Location not added')}</span>${mapLink}<small>Exact private addresses are not shown publicly.</small></div></div>${gallery}<div class="profile-footer"><div><small>Daily rate</small><strong>${rate}</strong></div>${action}</div><p class="form-note">EveFind booking commission: 10% of the staff service amount.</p></div>`);
}

async function openAadhaarVerification(required=false){const me=await getMe();if(!me){openLogin();return}if(!isAadhaarRequiredRole(me.user.role)){show('<h2>Aadhaar verification</h2><p>Aadhaar e-KYC is required only for Staff and Agency accounts.</p>');return}show(`<div class="eyebrow">VERIFICATION</div><h2>${required?'Aadhaar verification is required':'Aadhaar Offline e-KYC'}</h2><p>${required?'Staff and Agency accounts must submit UIDAI Offline e-KYC before the professional profile can be used on EveFind.':'Upload your UIDAI Paperless Offline e-KYC <b>XML or ZIP</b>. EveFind uses it only for verification and never displays the full Aadhaar number publicly.'}</p><div class="upload-box"><label>Offline e-KYC XML / ZIP <span class="required-mark">*</span><input id="aadhaarFile" type="file" accept=".xml,.zip,application/xml,application/zip" required></label><label>Reference ID (optional)<input id="aadhaarReferenceId" maxlength="120" placeholder="Reference ID is read when available"></label><p id="aadhaarStatus" class="status"></p><button class="btn btn-primary btn-wide" onclick="submitAadhaar()">Submit Aadhaar for verification</button></div>`);if(required)modal.dataset.requiredAadhaar='1'}
async function submitAadhaar(){const file=qs('aadhaarFile')?.files?.[0],st=qs('aadhaarStatus');if(!file){st.textContent='Aadhaar XML or ZIP is mandatory.';return}try{st.textContent='Reading document…';let xml;if(file.name.toLowerCase().endsWith('.xml'))xml=await file.text();else{if(!window.JSZip)throw new Error('ZIP reader unavailable');const z=await JSZip.loadAsync(await file.arrayBuffer());const entry=Object.values(z.files).find(x=>!x.dir&&/\.xml$/i.test(x.name));if(!entry)throw new Error('No XML file found inside ZIP');xml=await entry.async('string')}const x=await apiJSON('/api/verification/aadhaar-offline',{method:'POST',body:JSON.stringify({xml,referenceId:qs('aadhaarReferenceId')?.value.trim()||''})});st.textContent=x.message||'Verification request submitted.';modal.dataset.requiredAadhaar='0';setTimeout(()=>{closeModal();renderDashboard()},900)}catch(e){st.textContent=e.message||'Verification failed.'}}

function profileForm(role,p){
 const isCustomer=role==='Customer',isAgency=role==='Agency',isStaff=!isCustomer&&!isAgency;
 const tc=p.teamCounts||{},tr=p.teamRates||{};
 const basic=`<label>Profile photo<input id="profilePhotoFile" type="file" accept="image/*"></label><label>${isAgency?'Agency name':'Display name'}<input id="profileName" value="${esc(p.name||localStorage.getItem('evefindName')||'')}"></label><label>Email<input id="profileEmail" type="email" value="${esc(p.email||'')}"></label><label>City / service area<input id="profileLocation" value="${esc(p.location||'')}" placeholder="Delhi NCR / Gurugram"></label>`;
 if(isCustomer){
  return `<div class="profile-editor"><div class="editor-photo"><img src="${esc(p.profilePhoto||'assets/role/customer.svg')}" alt="Customer profile"><div><b>${esc(p.name||'Customer')}</b><span>Customer</span></div></div>${basic}<label>Preferred services<input id="profileServices" value="${esc(p.services||'')}" placeholder="Wedding, birthday, corporate…"></label><button class="btn btn-primary btn-wide" onclick="saveProfile('Customer')">Save profile</button></div>`;
 }
 const professional=`${isStaff?`<div class="two-col"><label>Age<input id="profileAge" type="number" min="18" max="100" value="${Number(p.age||0)||''}" placeholder="18 or above"></label><label class="check-row"><input id="profileAgeConfirmed" type="checkbox" ${p.ageConfirmed?'checked':''}> I confirm I am 18 years or older.</label></div><div class="two-col"><label>Daily rate (₹) <span class="required-mark">*</span><input id="profileRate" type="number" min="1" required value="${Number(p.rate||0)||''}" placeholder="Enter your daily rate"></label><div class="inline-note">You choose your own rate. EveFind keeps 10% commission on completed bookings.</div></div>${role!=='Chef'?`<div class="uniform-requirement"><h3>Mandatory Personal Uniform</h3><p>For all Staff roles except Chef, personal uniform is compulsory: black pant, white or black shirt, black shoes and black socks. Grooming must include a clean casual haircut, trimmed/clean nails and a clean-shaven beard.</p><label class="check-row"><input id="profileUniformConfirmed" type="checkbox" ${p.personalUniformConfirmed?'checked':''}> I confirm I have this personal uniform and will maintain the required professional grooming.</label></div>`:`<div class="uniform-requirement chef-uniform"><h3>Chef Uniform</h3><p>Chef is exempt from the general staff personal-uniform rule. A clean, professional kitchen/chef uniform is required for Chef assignments.</p></div>`}`:''}${isAgency?`<h3>Team & rates</h3><div class="team-grid">${[['waiter','Waiter'],['captain','Captain'],['butler','Butler'],['manager','Manager'],['chefhelper','Chef Helper'],['chef','Chef'],['housekeeping','Housekeeping']].map(([k,l])=>`<label>${l} count<input id="${k}Count" type="number" min="0" value="${Number(tc[k]||0)}"></label><label>${l} rate/day<input id="${k}Rate" type="number" min="0" value="${Number(tr[k]||0)}"></label>`).join('')}</div>`:''}${role==='Chef'?`<h3>Chef Specializations</h3><div class="specialty-grid">${['Chinese','Mongolian','Indian','Mughlai','Continental','Italian','Bakery / Pastry','BBQ / Grill','North Indian','South Indian','Multi-Cuisine','Other'].map(x=>`<label class="check-row"><input type="checkbox" name="chefSpecialty" value="${esc(x)}" ${Array.isArray(p.chefSpecialties)&&p.chefSpecialties.includes(x)?'checked':''}> ${esc(x)}</label>`).join('')}</div>`:''}<label>Skills<input id="profileSkills" value="${esc(p.skills||'')}" placeholder="Banquet service, guest handling…"></label><label>Services<input id="profileServices" value="${esc(p.services||'')}" placeholder="Wedding, corporate, birthday…"></label><label>Experience<textarea id="profileExperience" rows="4" placeholder="Years, venues, specialties…">${esc(p.experience||'')}</textarea></label><label>Availability<textarea id="profileAvailability" rows="2" placeholder="Weekends, evenings…">${esc(p.availability||'')}</textarea></label><label class="check-row"><input id="profileAvailable" type="checkbox" ${p.available!==false?'checked':''}> Available for booking</label><h3>Portfolio photos</h3><p class="form-note">Add up to 4 real event/service photos. These appear on your public professional profile.</p><input id="portfolioFiles" type="file" accept="image/*" multiple><div id="portfolioPreview" class="gallery"></div><div class="verification-box"><div class="verification-title">🛡 Aadhaar Verification <span class="required-mark">*</span></div><div>${p.verificationStatus==='VERIFIED'?'<span class="verified-chip">✓ Verified</span>':'<span class="role-chip">Not verified</span>'}</div><p>${p.verificationStatus==='VERIFIED'?'Your Offline e-KYC has been verified.':'Aadhaar XML/ZIP submission is mandatory for Staff and Agency accounts.'}</p><button class="btn btn-ghost" onclick="openAadhaarVerification()">Upload XML / ZIP</button></div>`;
 return `<div class="profile-editor"><div class="editor-photo"><img src="${esc(p.profilePhoto||`assets/role/${isAgency?'agency':'staff'}.svg`)}" alt="Profile"><div><b>${esc(p.name||role)}</b><span>${esc(ROLE_META[role]?.label||role)}</span></div></div>${basic}${professional}<button class="btn btn-primary btn-wide" onclick="saveProfile('${esc(role)}')">Save profile</button></div>`;
}

function compressImage(file,maxW=800,quality=.58,targetBytes=150000){return new Promise((resolve,reject)=>{const r=new FileReader();r.onerror=()=>reject(new Error('Could not read image'));r.onload=()=>{const img=new Image();img.onload=()=>{let scale=Math.min(1,maxW/img.width),w=Math.max(1,Math.round(img.width*scale)),h=Math.max(1,Math.round(img.height*scale));const c=document.createElement('canvas'),ctx=c.getContext('2d');let q=quality,data='';for(let pass=0;pass<7;pass++){c.width=w;c.height=h;ctx.clearRect(0,0,w,h);ctx.drawImage(img,0,0,w,h);data=c.toDataURL('image/jpeg',q);if((data.length*0.75)<=targetBytes)break;q=Math.max(.35,q-.05);w=Math.max(420,Math.round(w*.88));h=Math.max(420,Math.round(h*.88));}resolve(data)};img.onerror=()=>reject(new Error('Invalid image'));img.src=r.result};r.readAsDataURL(file)})}
async function openProfileEditor(role){const me=await getMe();if(!me){openLogin();return}role=me.user.role;show(`<div class="eyebrow">MY PROFILE</div><h2>${esc(ROLE_META[role]?.label||role)}</h2><p>This profile is yours. Public marketplace users only see information you intentionally publish.</p>${profileForm(role,me.profile)}`);qs('portfolioFiles')?.addEventListener('change',async()=>{const out=qs('portfolioPreview');out.innerHTML='';for(const f of [...qs('portfolioFiles').files].slice(0,4)){const img=document.createElement('img');img.src=await compressImage(f,900,.65);out.appendChild(img)}})}
async function saveProfile(role){try{
 const payload={name:qs('profileName').value.trim(),email:qs('profileEmail').value.trim(),location:qs('profileLocation').value.trim()};
 if(role==='Customer'){payload.services=qs('profileServices').value.trim();}
 else{payload.skills=qs('profileSkills').value.trim(); if(role==='Chef') payload.chefSpecialties=[...document.querySelectorAll('input[name=chefSpecialty]:checked')].map(x=>x.value); else payload.chefSpecialties=[];payload.services=qs('profileServices').value.trim();payload.experience=qs('profileExperience').value.trim();payload.availability=qs('profileAvailability').value.trim();payload.available=qs('profileAvailable').checked;if(STAFF_ROLES.includes(role)){
  const rate=Number(qs('profileRate')?.value||0); if(!Number.isFinite(rate)||rate<=0) throw new Error('Daily rate is mandatory for every Staff profile.'); payload.rate=rate;const age=Number(qs('profileAge')?.value||0);const confirmed=Boolean(qs('profileAgeConfirmed')?.checked);if(age<18||age>100)throw new Error('Staff profile requires age 18 or above.');if(!confirmed)throw new Error('Please confirm that you are 18 years or older.');payload.age=age;payload.ageConfirmed=true;if(role!=='Chef'){const uniformConfirmed=Boolean(qs('profileUniformConfirmed')?.checked);if(!uniformConfirmed)throw new Error('Personal uniform is mandatory for this Staff role: black pant, white/black shirt, black shoes and black socks.');payload.personalUniformConfirmed=true;}}}
 const photo=qs('profilePhotoFile')?.files?.[0];if(photo)payload.profilePhoto=await compressImage(photo,900,.62,180000);
 if(role!=='Customer'){const pf=[...(qs('portfolioFiles')?.files||[])].slice(0,4);payload.portfolioPhotos=pf.length?await Promise.all(pf.map(f=>compressImage(f,800,.55,125000))):(await getMe()).profile.portfolioPhotos||[];}
 if(STAFF_ROLES.includes(role))payload.rate=Math.max(1,Number(qs('profileRate').value||0));
 if(role==='Agency'){for(const k of ['waiter','captain','butler','manager','chefhelper','chef','housekeeping']){payload[k+'Count']=Math.max(0,Number(qs(k+'Count').value||0));payload[k+'Rate']=Math.max(0,Number(qs(k+'Rate').value||0));}}
 await apiJSON('/api/profile',{method:'PUT',body:JSON.stringify(payload)});
 closeModal();await refreshProfiles();renderDashboard();
 }catch(e){show(`<h2>Profile could not be saved</h2><p>${esc(e.message)}</p>`);}}

function showDemoBookingNotice(){
 show(`<div class="notice-icon">✓</div><div class="eyebrow">SAMPLE PROFILE</div><h2>You're viewing a demo professional</h2><p>This sample profile is for preview only. When real EveFind professionals publish their profiles, their live rates, photos, verification and booking actions will appear here.</p><div class="modal-actions"><button class="btn btn-primary" onclick="closeModal();openJoin('Customer')">Continue as Customer</button><button class="btn btn-ghost" onclick="closeModal();openView('find')">Back to staff</button></div>`)
}
function startBooking(s){if(s.demo){openJoin('Customer');return}hasLiveSession().then(ok=>{if(!ok){openLogin();return}const role=localStorage.getItem('evefindVerifiedRole');if(!['Customer','Agency'].includes(role)){show(`<div class="notice-icon">i</div><h2>Booking is for Customers & Agencies</h2><p>Your ${esc(role)} account receives booking requests. To hire staff, use a Customer or Agency account.</p></div>`);return}openBooking(s)})}
function openBooking(s){bookingState={staff:s,category:s.type==='agency'?'waiter':null};const agency=s.type==='agency';const cats=agency?['waiter','captain','butler','manager','chefhelper','chef','housekeeping'].filter(k=>Number(s.teamCounts?.[k]||0)>0&&Number(s.teamRates?.[k]||0)>0):[];if(agency&&!cats.length){show('<h2>Agency has not published rates yet</h2><p>Please choose another agency or try later.</p>');return}const initial=agency?Number(s.teamRates[cats[0]]||0):Number(s.rate||0);show(`<div class="eyebrow">BOOKING</div><h2>Book ${esc(s.name||s.role)}</h2><p>Choose the event details. The staff professional sets the daily rate.</p>${agency?`<label>Staff category<select id="bookStaffCategory">${cats.map(k=>{const labels={waiter:'Waiter',captain:'Captain',butler:'Butler',manager:'Manager',chefhelper:'Chef Helper',chef:'Chef',housekeeping:'Housekeeping'};return `<option value="${k}">${labels[k]} · ₹${Number(s.teamRates[k]).toLocaleString('en-IN')}/day</option>`}).join('')}</select></label>`:''}<div class="two-col"><label>Event date<input id="bookDate" type="date"></label><label>Event type<select id="bookType"><option>Wedding</option><option>Birthday</option><option>Corporate</option><option>Private party</option><option>Exhibition</option><option>Other</option></select></label></div><div class="two-col"><label>Staff count<input id="bookCount" type="number" min="1" value="1"></label><label>Days<input id="bookDays" type="number" min="1" value="1"></label></div><label>Event location<input id="bookLocation" placeholder="Venue / area / Maps link"></label><div class="location-actions"><button class="btn btn-ghost" onclick="captureLocation()">Use current location</button><button class="btn btn-ghost" onclick="pasteMapLink()">Add Maps link</button></div><p id="locationStatus" class="status"></p><div class="estimate-box"><div><span>Staff service amount</span><b id="baseEstimate">₹${initial.toLocaleString('en-IN')}</b></div><div><span>EveFind commission · 10%</span><b id="commissionEstimate">₹${Math.round(initial*.1).toLocaleString('en-IN')}</b></div><div class="total"><span>Total payable</span><b id="totalEstimate">₹${Math.round(initial*1.1).toLocaleString('en-IN')}</b></div></div><button class="btn btn-primary btn-wide" onclick="submitBooking()">Pay & confirm booking</button><p class="form-note">Customer/Agency membership is free. Booking payment includes the staff service amount plus EveFind's 10% commission.</p>`);['bookStaffCategory','bookCount','bookDays'].forEach(id=>qs(id)?.addEventListener('input',updateEstimate));updateEstimate()}
function getRate(){const s=bookingState.staff;if(s.type==='agency'){const k=qs('bookStaffCategory').value;return Number(s.teamRates?.[k]||0)}return Number(s.rate||0)}
function updateEstimate(){if(!bookingState)return;const rate=getRate(),count=Math.max(1,Number(qs('bookCount')?.value||1)),days=Math.max(1,Number(qs('bookDays')?.value||1)),base=rate*count*days,commission=Math.round(base*.1),total=base+commission;qs('baseEstimate').textContent='₹'+base.toLocaleString('en-IN');qs('commissionEstimate').textContent='₹'+commission.toLocaleString('en-IN');qs('totalEstimate').textContent='₹'+total.toLocaleString('en-IN')}
function captureLocation(){if(!navigator.geolocation){qs('locationStatus').textContent='Location is not supported.';return}qs('locationStatus').textContent='Getting your location…';navigator.geolocation.getCurrentPosition(p=>{const lat=p.coords.latitude,lng=p.coords.longitude;const url=`https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=16/${lat}/${lng}`;const input=qs('bookLocation');input.value=`${lat.toFixed(6)}, ${lng.toFixed(6)}`;input.dataset.lat=lat;input.dataset.lng=lng;input.dataset.mapUrl=url;qs('locationStatus').innerHTML=`Location added · <a target="_blank" rel="noopener" href="${url}">Open street map →</a>`},()=>qs('locationStatus').textContent='Location permission was not granted.')}
function pasteMapLink(){const v=prompt('Paste Google Maps/OpenStreetMap link or enter latitude, longitude:','');if(v===null)return;const m=v.match(/(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)/);const input=qs('bookLocation');if(m){input.value=`${m[1]}, ${m[2]}`;input.dataset.lat=m[1];input.dataset.lng=m[2];input.dataset.mapUrl=v;qs('locationStatus').textContent='Map location added.'}else{input.value=v;input.dataset.mapUrl=v;qs('locationStatus').textContent='Location link added.'}}
async function submitBooking(){try{const s=bookingState.staff;const role=localStorage.getItem('evefindVerifiedRole');if(!['Customer','Agency'].includes(role))throw new Error('Only Customer or Agency accounts can book staff.');const payload={staffId:s.id,staffCategory:s.type==='agency'?qs('bookStaffCategory').value:s.type,date:qs('bookDate').value,type:qs('bookType').value,count:Number(qs('bookCount').value),days:Number(qs('bookDays').value),location:qs('bookLocation').value,latitude:Number(qs('bookLocation').dataset.lat),longitude:Number(qs('bookLocation').dataset.lng),mapUrl:qs('bookLocation').dataset.mapUrl||''};const order=await apiJSON('/api/bookings/order',{method:'POST',body:JSON.stringify(payload)});if(!window.Razorpay)throw new Error('Payment checkout is unavailable.');const rzp=new Razorpay({key:order.keyId,amount:order.amount,currency:order.currency,name:'EveFind',description:'EveFind booking',order_id:order.orderId,prefill:{name:localStorage.getItem('evefindName')||''},theme:{color:'#0d2b22'},handler:async response=>{try{const x=await apiJSON('/api/bookings/verify-payment',{method:'POST',body:JSON.stringify({orderId:response.razorpay_order_id,paymentId:response.razorpay_payment_id,signature:response.razorpay_signature})});show(`<div class="success-mark">✓</div><h2>Booking confirmed</h2><p>Your request has been sent to <b>${esc(s.name||s.role)}</b>.</p><p>Staff amount: ₹${Number(x.booking?.baseAmount||order.baseAmount).toLocaleString('en-IN')} · EveFind commission: ₹${Number(x.commissionAmount||order.commissionAmount).toLocaleString('en-IN')}</p><button class="btn btn-primary btn-wide" onclick="closeModal();openView('dashboard')">View my bookings</button>`)}catch(e){show(`<h2>Payment received but booking needs attention</h2><p>${esc(e.message)}</p>`)}}});rzp.on('payment.failed',e=>show(`<h2>Payment failed</h2><p>${esc(e?.error?.description||'Payment failed. Please try again.')}</p>`));rzp.open()}catch(e){show(`<h2>Booking could not start</h2><p>${esc(e.message)}</p>`)} }

function openTips(){
 const role=localStorage.getItem('evefindVerifiedRole');
 if(!STAFF_ROLES.includes(role)){return openView('dashboard');}
 const tips={
  'Waiter':{
   title:'Waiter Tips & Tricks',
   intro:'A professional waiter profile should make customers confident about your service, presentation and reliability.',
   tips:[
    ['📸 Professional profile photo','Use a clear, recent photo in clean professional attire. Your face should be clearly visible.'],
    ['✂️ Well-groomed appearance','Stay well groomed. Keep a clean, casual haircut, trimmed/clean nails and a clean-shaven beard.'],
    ['👔 Personal uniform — compulsory','For Waiters, personal uniform is mandatory: black pant, white or black shirt, black casual/formal shoes and black socks. Uniform and shoes should be clean and presentable.'],
    ['📅 Keep availability updated','Mark your genuine availability regularly, especially for weddings, banquets, birthdays and corporate events.'],
    ['💰 Set a realistic daily rate','Choose a rate that matches your experience, skills and local market.'],
    ['⭐ Build reviews','After a completed event, politely encourage the customer to leave an honest rating/review.'],
    ['⚡ Respond quickly','Fast, professional replies can improve customer confidence and booking opportunities.'],
    ['📷 Add event photos','Add genuine portfolio/event-service photos so customers can understand your work.'],
    ['🧼 Event-day presentation','Arrive on time, keep your uniform clean and maintain professional behaviour throughout the event.']
   ]
  },
  'Captain':{title:'Captain Tips & Tricks',intro:'Show that you can lead service operations and coordinate a professional event floor.',tips:[['👔 Personal uniform — compulsory','Black pant, white or black shirt, black shoes and black socks. Keep the complete uniform clean and ready for every event.'],['✂️ Professional grooming','Clean, casual haircut, trimmed/clean nails and clean-shaven beard are required for professional presentation.'],['🎯 Show leadership','Mention floor management, team coordination, guest handling and buffet/service supervision.'],['👥 Add team experience','State the team size you have handled and the type/scale of events you have managed.'],['📸 Build a strong portfolio','Use genuine wedding, banquet and large-event photos where appropriate.'],['📅 Keep peak-date availability updated','Update availability early for weddings and large events.'],['⭐ Collect honest reviews','Strong reviews help customers understand your coordination quality.'],['💬 Clarify responsibilities','Before accepting a booking, confirm the event scope, team size and responsibilities.']]},
  'Butler':{title:'Butler Tips & Tricks',intro:'Present premium hospitality, etiquette and guest-service skills clearly.',tips:[['👔 Personal uniform — compulsory','Black pant, white or black shirt, black shoes and black socks. Keep the outfit spotless and professional.'],['✂️ Professional grooming','Clean, casual haircut, trimmed/clean nails and clean-shaven beard are required.'],['🥂 Highlight premium skills','Add guest assistance, table service, beverage service, VIP guest handling and hospitality skills.'],['🌐 Add languages','Mention languages you genuinely speak and can use professionally.'],['📸 Show premium-event experience','Add genuine private, luxury, wedding or corporate hospitality portfolio photos.'],['🤝 Communication & etiquette','Highlight calm communication, discretion, punctuality and professional etiquette.'],['⭐ Build trust','Collect honest customer reviews after completed assignments.']]},
  'Manager':{title:'Manager Tips & Tricks',intro:'Make your profile communicate planning, coordination and responsibility for larger events.',tips:[['👔 Personal uniform — compulsory','Black pant, white or black shirt, black shoes and black socks. Keep the complete outfit clean and event-ready.'],['✂️ Professional grooming','Clean, casual haircut, trimmed/clean nails and clean-shaven beard are required.'],['📋 Show coordination experience','Mention event planning, staff management, guest management, vendor coordination and problem solving.'],['👥 State team size','Tell customers how many staff members you have managed when relevant.'],['📸 Add successful-event photos','Use genuine portfolio photos from weddings, corporate events and large functions.'],['📅 Keep availability current','Advance availability helps customers plan large events.'],['⭐ Collect reviews','Honest reviews can strengthen confidence in your management experience.']]},
  'Chef':{title:'Chef Tips & Tricks',intro:'Chef profiles should make cuisine expertise and cooking capability easy to understand.',tips:[['👨‍🍳 Use proper chef presentation','Chef is exempt from the general staff personal-uniform rule, but should use a clean, professional kitchen/chef uniform.'],['🍽️ Select specializations','Choose only genuine specializations: Chinese, Mongolian, Indian, Mughlai, Continental, Italian, Bakery/Pastry, BBQ/Grill, North Indian, South Indian, Multi-Cuisine or Other.'],['⭐ Show signature dishes','Mention genuine signature dishes and areas of expertise.'],['📸 Add food portfolio photos','Use clear, genuine food-preparation and event/catering photos.'],['👥 Mention kitchen/team capability','Add relevant kitchen setup, team-handling and event-capacity experience.'],['🥗 Clarify cuisine capability','Mention genuine Veg/Non-Veg and special-cuisine capabilities.'],['📝 Add menu-planning experience','Show if you can plan menus for weddings, parties or corporate events.'],['⭐ Build reviews','Collect honest customer reviews after completed assignments.']]},
  'Chef Helper':{title:'Chef Helper Tips & Tricks',intro:'Show that you are reliable kitchen support who can work cleanly and efficiently.',tips:[['👔 Personal uniform — compulsory','Black pant, white or black shirt, black shoes and black socks. Keep the uniform clean and kitchen/event ready.'],['✂️ Professional grooming','Clean, casual haircut, trimmed/clean nails and clean-shaven beard are required.'],['🔪 Show kitchen skills','Add food preparation, chopping, cleaning, kitchen support, basic cooking and ingredient preparation skills.'],['👨‍🍳 Add chef/team experience','Mention genuine experience working with chefs, caterers or kitchen teams.'],['🧼 Hygiene matters','Keep your uniform, hands, nails and work area clean and follow kitchen hygiene practices.'],['📅 Update availability','Early availability for weddings and large catering events can help customers and agencies plan.'],['⭐ Build reviews','Ask for honest feedback after completed work.']]},
  'Housekeeping':{title:'Housekeeping Tips & Tricks',intro:'Show practical cleaning, venue setup and event-cleanup capability.',tips:[['👔 Personal uniform — compulsory','Black pant, white or black shirt, black shoes and black socks. Keep the uniform clean and ready for service.'],['✂️ Professional grooming','Clean, casual haircut, trimmed/clean nails and clean-shaven beard are required.'],['🧹 Show practical skills','Add wiper use, jhadu, mopping, towel handling, room setup, cleaning and event cleanup skills.'],['📸 Add genuine work photos','Before/after or venue-setup photos can demonstrate your work when appropriate.'],['🏨 Mention venue experience','Add genuine wedding, banquet, hotel or corporate venue experience.'],['⏰ Be reliable','Timely arrival and dependable availability matter strongly for event cleanup and setup.'],['⭐ Build reviews','Honest reviews can help customers understand your reliability and work quality.']]}
 }[role];
 const common=`<div class="tips-common"><b>More-work basics</b><span>Complete your profile with a genuine photo, experience, skills, languages, service area, availability and your daily rate.</span><span>Keep your profile and availability updated, respond professionally and add only genuine skills/photos.</span><small>Following these tips may improve profile visibility, customer trust and booking opportunities; results are not guaranteed.</small></div>`;
 show(`<div class="tips-modal"><div class="eyebrow">STAFF GROWTH GUIDE</div><h2>${esc(tips.title)}</h2><p>${esc(tips.intro)}</p><div class="tips-list">${tips.tips.map(([h,d])=>`<article class="tip-card"><h3>${h}</h3><p>${esc(d)}</p></article>`).join('')}</div>${common}<button class="btn btn-primary btn-wide" onclick="closeModal()">Done</button></div>`);
}

async function renderDashboard(){
 const me=await getMe();if(!me){openLogin();return}const role=me.user.role;if(me.requiresAadhaar){await openAadhaarVerification(true);return}const p=me.profile;const bookings=await getBookings();qs('dashTitle').textContent=`${role} Dashboard`;qs('dashSubtitle').textContent=`${me.user.name||'EveFind user'} · ${me.user.evefindId||''}`;
 let html='';
 html+=`<div class="dashboard-head"><div><div class="profile-badges"><span class="role-chip">${esc(ROLE_META[role]?.label||role)}</span>${p.verified?'<span class="verified-chip">✓ Aadhaar verified</span>':''}</div><h2>${esc(p.name||me.user.name)}</h2><p>${esc(p.location||'Add your location')}</p></div><div class="dash-actions"><button class="btn btn-primary" onclick="openProfileEditor('${esc(role)}')">Edit my profile</button><button class="btn btn-ghost" onclick="logout()">Logout</button></div></div>`;
 if(role==='Customer'){
  const mine=bookings;html+=`<div class="dashboard-grid"><article class="dash-card dash-visual-card"><img class="dash-visual" src="${esc(p.profilePhoto||'assets/profiles/event-wedding.svg')}" alt="EveFind event staffing"><div class="card-kicker">MY PROFILE</div><h3>Customer workspace</h3><p>Private account profile. It is not listed in the public marketplace.</p><div class="info-list"><span>Preferred services <b>${esc(p.services||'Not added')}</b></span><span>Location <b>${esc(p.location||'Not added')}</b></span></div><button class="btn btn-ghost" onclick="openProfileEditor('Customer')">Edit details</button></article><article class="dash-card"><div class="card-kicker">MY BOOKINGS</div><h3>${mine.length} request${mine.length===1?'':'s'}</h3>${mine.length?mine.map(renderBooking).join(''):'<div class="empty-state small"><b>No bookings yet.</b><span>Browse professionals when you are ready.</span></div>'}<button class="btn btn-primary" onclick="openView('find')">Find staff</button></article></div>`;
 }else if(role==='Agency'){
  html+=`<div class="dashboard-grid"><article class="dash-card"><div class="card-kicker">AGENCY PROFILE</div><h3>Your agency is your public listing.</h3><p>Customers can see only the information you publish here.</p><div class="team-summary">${[['waiter','Waiters'],['captain','Captains'],['butler','Butlers'],['manager','Managers'],['chefhelper','Chef Helpers'],['chef','Chefs'],['housekeeping','Housekeeping']].map(([k,l])=>`<span><b>${Number(p.teamCounts?.[k]||0)}</b>${l}</span>`).join('')}</div><button class="btn btn-ghost" onclick="openProfileEditor('Agency')">Manage agency</button></article><article class="dash-card"><div class="card-kicker">CUSTOMER REQUESTS</div><h3>${bookings.length} request${bookings.length===1?'':'s'}</h3>${bookings.length?bookings.map(renderIncoming).join(''):'<div class="empty-state small"><b>No requests yet.</b><span>Your agency requests will appear here.</span></div>'}</article></div>`;
 }else{
  html+=`<div class="dashboard-grid"><article class="dash-card"><div class="card-kicker">MY PROFESSIONAL PROFILE</div><h3>Your public profile</h3><div class="pro-summary"><img src="${esc(p.profilePhoto||'assets/role/staff.svg')}" alt="Profile"><div><b>${esc(p.name||role)}</b><span>${esc(p.role||ROLE_META[role].label)}</span><span>${p.rate?`₹${Number(p.rate).toLocaleString('en-IN')}/day`:'Rate not set'}</span></div></div><button class="btn btn-ghost" onclick="openProfileEditor('${esc(role)}')">Edit profile</button><button class="btn btn-ghost" onclick="openAadhaarVerification()">${p.verified?'View verification':'Upload Aadhaar XML / ZIP'}</button></article><article class="dash-card"><div class="card-kicker">BOOKING REQUESTS</div><h3>${bookings.length} incoming</h3>${bookings.length?bookings.map(renderIncoming).join(''):'<div class="empty-state small"><b>No customer or agency requests yet.</b><span>Keep your profile complete and available.</span></div>'}</article><article class="dash-card"><div class="card-kicker">STAFF PRO</div><h3>₹199 / 3 months</h3><p>Optional membership. Verification is separate from membership.</p><button class="btn btn-primary" onclick="buyStaffPro()">Get Staff Pro</button></article></div>`;
 }
 html+=`<div class="dash-footer-note"><span>🔒 Public marketplace separation is active.</span><span>Customers see staff/agency listings. Staff see their own profile and booking requests.</span></div>`;qs('dashboardContent').innerHTML=html;
}
async function getBookings(){if(!backendReady)return[];try{const x=await apiJSON('/api/bookings',{method:'GET'});return x.bookings||[]}catch(_){return[]}}
function renderBooking(b){return `<div class="booking-row"><div><b>${esc(b.staffName||'Staff')}</b><span>${esc(b.date||'Date')} · ${esc(b.type||'Event')} · ${b.count||1} staff · ${b.days||1} day(s)</span></div><strong>₹${Number(b.total||b.totalAmount||0).toLocaleString('en-IN')}</strong><small class="status-pill">${esc(b.status||'Pending')}</small>${b.paymentStatus==='captured'&&b.refundStatus!=='FULL_REFUNDED'?`<button class="text-link" onclick="refundBooking('${esc(b.id)}')">Refund</button>`:''}</div>`}
function renderIncoming(b){return `<div class="booking-row"><div><b>${esc(b.customerName||'Customer')} → ${esc(b.staffName||'Staff')}</b><span>${esc(b.date||'Date')} · ${esc(b.type||'Event')} · ${b.count||1} staff · ${b.days||1} day(s)}</span><span>📍 ${esc(b.location||'Location not added')}</span></div><small class="status-pill">${esc(b.status||'Pending')}</small>${b.status==='Pending'?`<div class="row-actions"><button class="btn btn-ghost" onclick="bookingStatus('${esc(b.id)}','Accepted')">Accept</button><button class="btn btn-ghost" onclick="bookingStatus('${esc(b.id)}','Declined')">Decline</button><button class="text-link" onclick="viewCustomer('${esc(b.id)}')">View customer</button></div>`:''}</div>`}
async function bookingStatus(id,status){try{await apiJSON(`/api/bookings/${encodeURIComponent(id)}/status`,{method:'PATCH',body:JSON.stringify({status})});renderDashboard()}catch(e){show(`<h2>Request update failed</h2><p>${esc(e.message)}</p>`)}}
async function viewCustomer(id){try{const x=await apiJSON(`/api/bookings/${encodeURIComponent(id)}/customer`,{method:'GET'});show(`<div class="eyebrow">CUSTOMER</div><h2>${esc(x.customer.name)}</h2><p>${esc(x.customer.location||'Location not added')}</p><div class="info-list"><span>Preferred service <b>${esc(x.customer.services||'Event staff')}</b></span><span>About <b>${esc(x.customer.experience||'Customer profile')}</b></span></div>`)}catch(e){show(`<h2>Customer profile unavailable</h2><p>${esc(e.message)}</p>`)}}
async function refundBooking(id){const reason=prompt('Reason for refund:','');if(reason===null)return;try{const x=await apiJSON(`/api/bookings/${encodeURIComponent(id)}/refund`,{method:'POST',body:JSON.stringify({reason})});show(`<h2>Refund request</h2><p>${esc(x.message||'Refund request processed.')}</p>`)}catch(e){show(`<h2>Refund failed</h2><p>${esc(e.message)}</p>`)}}
async function buyStaffPro(){const me=await getMe();if(!me){openLogin();return}if(!STAFF_ROLES.includes(me.user.role)){show('<h2>Staff Pro</h2><p>Staff Pro is available for all professional Staff accounts.</p>');return}try{const order=await apiJSON('/api/subscription/order',{method:'POST',body:JSON.stringify({planId:'staff_pro'})});if(order.testMode){await getMe();show('<div class="success-mark">✓</div><h2>Staff Pro activated</h2><p>Your optional membership is active.</p>');return}if(!window.Razorpay)throw new Error('Payment checkout unavailable');const r=new Razorpay({key:order.keyId,amount:order.amount,currency:order.currency,name:'EveFind',description:'EveFind Staff Pro',order_id:order.orderId,prefill:{name:me.user.name||''},theme:{color:'#0d2b22'},handler:async resp=>{try{const x=await apiJSON('/api/subscription/verify',{method:'POST',body:JSON.stringify({orderId:resp.razorpay_order_id,paymentId:resp.razorpay_payment_id,signature:resp.razorpay_signature,planId:'staff_pro'})});show(`<div class="success-mark">✓</div><h2>Staff Pro activated</h2><p>Valid until ${new Date(x.subscription.expiresAt).toLocaleDateString('en-IN')}.</p>`)}catch(e){show(`<h2>Payment received</h2><p>${esc(e.message)}</p>`)}}});r.on('payment.failed',e=>show(`<h2>Payment failed</h2><p>${esc(e?.error?.description||'Payment failed')}</p>`));r.open()}catch(e){show(`<h2>Staff Pro unavailable</h2><p>${esc(e.message)}</p>`)}}

function showSupport(topic=''){openView('support');if(topic)qs('supportMessage').value=`Issue category: ${topic}\n\n`;const meName=localStorage.getItem('evefindName')||'';if(qs('supportName')&&!qs('supportName').value)qs('supportName').value=meName}
async function submitSupport(e){e.preventDefault();const st=qs('supportStatus');try{const x=await apiJSON('/api/support',{method:'POST',body:JSON.stringify({name:qs('supportName').value.trim(),mobile:qs('supportMobile').value.trim(),message:qs('supportMessage').value.trim()})});st.textContent=`${x.message||'Request sent.'} Reference: ${x.requestId||'—'}`}catch(err){st.textContent=err.message}}

// Start cleanly. Public browsing remains available when logged out.
(async()=>{const me=await initBackend();const hash=(location.hash||'#home').slice(1);const requested=(me && (hash==='home'||hash==='join'))?'dashboard':hash;if(qs(requested)?.classList.contains('view'))openView(requested,null,{history:false});else openView(me?'dashboard':'home',null,{history:false});})();
