import "./receivables-workspace.js";

const $ = selector => document.querySelector(selector);
let selectedId = null, busy = false, refreshHandle = null, recognition = null;
async function api(path, options = {}) {
  const response = await fetch(path, { ...options, headers: { "content-type": "application/json", ...(options.headers || {}) } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Sesha could not complete that request.");
  return data;
}
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const when = value => value ? new Date(value).toLocaleString([], {dateStyle:"medium",timeStyle:"short"}) : "—";
function message(role, content) {
  const node=document.createElement("div"); node.className="chat-message "+role;
  node.innerHTML=role==="user"?'<div class="user-bubble">'+esc(content)+'</div>':'<div class="message-avatar">v</div><div class="message-body"><div class="assistant-label">VISHN AI</div><p>'+esc(content)+'</p></div>';
  $("#messages").append(node); $("#welcome").classList.add("hidden"); $("#conversation").scrollTop=$("#conversation").scrollHeight;
}
function showVishnReply(reply){const parts=[reply.answer];if(reply.suggested_next_step)parts.push("Next step: "+reply.suggested_next_step);if(reply.evidence?.length)parts.push("Evidence: "+reply.evidence.map(item=>item.ref).join(", "));if(reply.limitations?.length)parts.push("Limits: "+reply.limitations.join("; "));message("assistant",parts.join("\n\n"));}
function setBusy(value){busy=value;$("#send-button").disabled=value;$("#send-button").textContent=value?"…":"↑";}

function setupVoiceInput(){
  const button=$("#voice-button"),status=$("#voice-status"),input=$("#prompt");
  const SpeechRecognition=window.SpeechRecognition||window.webkitSpeechRecognition;
  if(!SpeechRecognition){button.disabled=true;button.title="Speech recognition is not supported by this browser";status.textContent="Voice input unavailable";return;}
  recognition=new SpeechRecognition();recognition.lang=navigator.language||"en-US";recognition.continuous=false;recognition.interimResults=true;
  let finalText="";
  recognition.onstart=()=>{button.classList.add("listening");button.setAttribute("aria-label","Stop speaking");status.textContent="Listening…"};
  recognition.onresult=event=>{let interim="";for(let i=event.resultIndex;i<event.results.length;i++){const text=event.results[i][0].transcript;if(event.results[i].isFinal)finalText+=text;else interim+=text;}input.value=[finalText,interim].filter(Boolean).join(" ");input.dispatchEvent(new Event("input"));};
  recognition.onerror=event=>{status.textContent=event.error==="not-allowed"?"Microphone permission denied":"Voice input interrupted";};
  recognition.onend=()=>{button.classList.remove("listening");button.setAttribute("aria-label","Speak to Vishn");if(finalText.trim()){const spoken=finalText.trim();status.textContent="Sending to Vishn…";submitPrompt(spoken).finally(()=>{status.textContent="Vishn intelligence";});}else if(status.textContent==="Listening…")status.textContent="Vishn intelligence";finalText="";};
  button.addEventListener("click",()=>{if(button.classList.contains("listening"))recognition.stop();else{finalText="";try{recognition.start();}catch{status.textContent="Voice input is already active";}}});
}
\nfunction statusLabel(status){return String(status||"active").replaceAll("_"," ");}
async function refreshRuntime(){
  try{const h=await api("/api/runtime/status");$("#runtime-dot").classList.toggle("online",h.running);$("#runtime-label").textContent=h.running?"Runtime active":"Runtime unavailable";$("#runtime-detail").textContent=h.mode+" · "+h.intervalSeconds+"s cycle";$("#header-state").textContent=h.running?"Runtime active":"Unavailable";}
  catch{$("#runtime-label").textContent="Runtime unavailable";$("#runtime-detail").textContent="Backend connection failed";$("#header-state").textContent="Disconnected";}
}
async function refreshRecent(){
  const data=await api("/api/responsibilities"),items=data.responsibilities||[];
  $("#recent-list").innerHTML=items.length?items.slice(0,18).map(item=>'<button class="recent-link '+(item.id===selectedId?"selected":"")+'" data-id="'+esc(item.id)+'"><span class="recent-dot"></span><span>'+esc(item.title)+'</span></button>').join(""):'<p class="sidebar-empty">No tasks yet.</p>';
  document.querySelectorAll(".recent-link[data-id]").forEach(node=>node.addEventListener("click",()=>openTask(node.dataset.id)));
  return items;
}
function renderTask(item,assets=[]){
  $("#task-panel").classList.remove("hidden");$("#activity-panel").classList.add("hidden");$("#task-title").textContent=item.title;$("#task-objective").textContent=item.objective||"";$("#task-status").textContent=statusLabel(item.status);$("#task-status").className="status-pill "+item.status;
  const order=["intake","requirements_extracted","proposal_prepared","approved_pending_delivery","provider_accepted","completed"],stage=item.currentState?.stage||"intake",index=Math.max(0,order.indexOf(stage));
  $("#task-progress").innerHTML=order.slice(0,5).map((s,i)=>'<span class="progress-step '+(i<index?"done":i===index?"current":"")+'" title="'+esc(s.replaceAll("_"," "))+'"></span>').join("");
  const ops=item.operations||[];
  $("#operations-list").innerHTML=ops.length?ops.map(op=>'<div class="operation-row"><span class="operation-mark '+(op.state==="failed"?"failed":"")+'">'+(op.state==="failed"?"!":"✓")+'</span><div><strong>'+esc(op.workerId.replaceAll("_"," "))+'</strong><small>'+esc(op.state)+' · '+esc(when(op.finishedAt||op.startedAt))+'</small>'+(op.error?'<small>'+esc(op.error)+'</small>':'')+'</div></div>').join(""):'<p class="empty-note">Waiting for the runtime to execute this responsibility.</p>';
  const findings=[],x=item.extraction;
  if(x){findings.push('<p class="finding"><strong>'+x.requirements.length+'</strong> source-grounded requirements extracted.</p>');findings.push('<p class="finding"><strong>Missing information:</strong> '+esc(x.missingInformation.join("; ")||"No missing fields detected by intake checks.")+'</p>');findings.push('<p class="finding"><strong>Analysis:</strong> '+esc(item.inferenceEngine||x.engine||"Vishn deterministic requirement engine")+'</p>');}
  if(item.verification){findings.push('<p class="finding"><strong>Verification:</strong> '+(item.verification.passed?"Passed":"Needs correction")+'</p>');findings.push(...item.verification.checks.map(c=>'<p class="finding">'+(c.passed?"✓":"!")+' '+esc(c.id)+': '+esc(c.detail)+'</p>'));}
  if(item.currentState?.blocker)findings.push('<p class="finding"><strong>Blocker:</strong> '+esc(item.currentState.blocker)+'</p>');
  $("#task-findings").innerHTML=findings.join("")||'<p class="empty-note">Evidence and findings will appear as work progresses.</p>';
  const proposal=assets.find(a=>a.type==="proposal_draft");$("#asset-section").classList.toggle("hidden",!proposal);
  if(proposal)$("#asset-content").innerHTML='<div class="asset-actions"><a class="action-link" href="/api/responsibilities/'+encodeURIComponent(item.id)+'/export/proposal.html">Download document</a><a class="action-link" href="/api/responsibilities/'+encodeURIComponent(item.id)+'/export/requirements.csv">Requirements CSV</a></div><pre class="asset-content">'+esc(proposal.content)+'</pre>';
  const approval=$("#approval-section");
  if(item.status==="awaiting_approval"){
    approval.innerHTML='<div class="section-kicker">HUMAN CONTROL</div><h3>Approve external delivery</h3><p class="finding">Sesha has prepared and checked a proposal. It will not send anything without approval of the exact document and recipient.</p><form class="approval-form" id="approval-form"><label>Recipient email<input name="recipient" type="email" placeholder="client@example.com" required></label><button type="submit">Approve this version</button></form>';
    $("#approval-form").addEventListener("submit",async event=>{event.preventDefault();try{await api("/api/responsibilities/"+item.id+"/approve",{method:"POST",body:JSON.stringify({recipient:new FormData(event.currentTarget).get("recipient")})});message("assistant","Approval recorded. No email has been sent. Delivery remains a separate action.");await openTask(item.id);}catch(error){message("assistant",error.message);}});
  }else if(item.approval&&!item.delivery){
    approval.innerHTML='<div class="section-kicker">APPROVED EXTERNAL ACTION</div><h3>Send approved proposal</h3><p class="finding">The proposal version and recipient were approved. Sending is still a separate action.</p><button class="action-button" id="deliver-approved">Send approved proposal</button>';
    $("#deliver-approved").addEventListener("click",async()=>{try{const result=await api("/api/responsibilities/"+item.id+"/deliver",{method:"POST",body:"{}"});message("assistant",result.message);await openTask(item.id);}catch(error){message("assistant",error.message);}});
  }else if(item.status==="blocked"){
    approval.innerHTML='<div class="section-kicker">NEXT STEP</div><h3>Resolve missing business information</h3><p class="finding">Provide confirmed details. Sesha will rebuild and verify the proposal without inventing commercial terms.</p><form class="revision-form" id="revision-form"><label>Business name<input name="name" value="'+esc(item.input?.businessProfile?.name||"")+'"></label><label>Services you can provide<input name="services" value="'+esc(item.input?.businessProfile?.services||"")+'"></label><label>Approved pricing<input name="approvedPricing" value="'+esc(item.input?.businessProfile?.approvedPricing||"")+'"></label><label>Confirmed delivery schedule<input name="deliveryCapacity" value="'+esc(item.input?.businessProfile?.deliveryCapacity||"")+'"></label><button type="submit">Update and rebuild proposal</button></form>';
    $("#revision-form").addEventListener("submit",async event=>{event.preventDefault();const data=Object.fromEntries(new FormData(event.currentTarget));try{await api("/api/responsibilities/"+item.id+"/revise",{method:"POST",body:JSON.stringify({businessProfile:data})});message("assistant","Confirmed business information saved. Sesha is rebuilding and rechecking the proposal.");await openTask(item.id);}catch(error){message("assistant",error.message);}});
  }else approval.innerHTML="";
}
async function openTask(id){selectedId=id;const d=await api("/api/responsibilities/"+encodeURIComponent(id));renderTask(d.responsibility,d.assets||[]);await refreshRecent();$("#conversation").scrollTop=$("#conversation").scrollHeight;}
async function showActivity(){
  $("#welcome").classList.add("hidden");$("#task-panel").classList.add("hidden");$("#activity-panel").classList.remove("hidden");
  const d=await api("/api/activity");$("#activity-list").innerHTML=(d.activity||[]).length?d.activity.slice(0,60).map(e=>'<div class="activity-row"><strong>'+esc(e.type.replaceAll("_"," "))+'</strong><small>'+esc(e.responsibilityTitle||"Workspace")+' · '+esc(when(e.at))+'</small><p>'+esc(JSON.stringify(e.details||{}))+'</p></div>').join(""):'<p class="empty-note">No operational events have been recorded.</p>';
}
async function reviewWorkspace(){
  const [s,i]=await Promise.all([api("/api/reports/summary"),api("/api/intelligence/review",{method:"POST",body:"{}"})]),c=s.counts;
  message("assistant","Workspace review: "+s.totalResponsibilities+" responsibilities recorded; "+c.active+" active, "+c.awaiting_approval+" awaiting approval, "+c.blocked+" blocked and "+c.completed+" completed. Vishn intelligence selected "+(i.review?.decision?.selected?.length??0)+" priority signals. Prioritisation does not itself resolve blocked work.");
  await showActivity();
}
async function submitPrompt(raw){
  const prompt=raw.trim();if(!prompt||busy)return;message("user",prompt);$("#prompt").value="";$("#prompt").style.height="auto";setBusy(true);
  try{
    if(/\b(receivable|invoice|payment reconciliation|unmatched payment|overdue balance|outstanding balance|accounts receivable)\b/i.test(prompt)){
      const d=await api("/api/intelligence/respond",{method:"POST",body:JSON.stringify({message:prompt})});
      showVishnReply(d.reply);
      if(d.reply.intent==="receivables_unavailable") $("#source-dock").classList.add("open");
      return;
    }
    if(/\b(review (?:the )?(?:workspace|operations|responsibilities)|run (?:an )?operational review|identify .*blocked)\b/i.test(prompt)){await reviewWorkspace();return;}
    const asksForProposal=/\b(prepare|create|draft|build|make|generate|write|produce|i need|we need|please)\b/i.test(prompt) && /\b(proposal|quote|estimate|client request|website|redesign|scope of work)\b/i.test(prompt);
    if(!asksForProposal){
      const d=await api("/api/intelligence/respond",{method:"POST",body:JSON.stringify({message:prompt})});
      showVishnReply(d.reply);
      return;
    }
    const d=await api("/api/responsibilities",{method:"POST",body:JSON.stringify({title:"Client proposal · "+prompt.slice(0,54),clientName:"",clientRequest:prompt,businessProfile:{}})});
    selectedId=d.responsibility.id;message("assistant","Responsibility recorded. The autonomous runtime is analysing the request, preparing a working proposal and checking it against the available evidence.");await refreshRecent();await openTask(selectedId);watchTask(selectedId);
  }catch(error){message("assistant",error.message);}finally{setBusy(false);}
}
function watchTask(id){if(refreshHandle)clearInterval(refreshHandle);let n=0;refreshHandle=setInterval(async()=>{n++;try{await openTask(id);}catch{}if(n>=12){clearInterval(refreshHandle);refreshHandle=null;}},1800);}
function newTask(){selectedId=null;$("#task-panel").classList.add("hidden");$("#activity-panel").classList.add("hidden");$("#messages").innerHTML="";$("#welcome").classList.remove("hidden");$("#prompt").focus();refreshRecent().catch(()=>{});}
$("#composer").addEventListener("submit",e=>{e.preventDefault();submitPrompt($("#prompt").value);});
$("#prompt").addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();$("#composer").requestSubmit();}});
$("#prompt").addEventListener("input",()=>{$("#prompt").style.height="auto";$("#prompt").style.height=Math.min($("#prompt").scrollHeight,140)+"px";});
$("#new-task").addEventListener("click",newTask);$("#activity-link").addEventListener("click",()=>showActivity().catch(e=>message("assistant",e.message)));$("#workspace-link").addEventListener("click",newTask);$("#refresh-link").addEventListener("click",()=>Promise.all([refreshRecent(),refreshRuntime()]));
$("#open-sidebar").addEventListener("click",()=>$("#sidebar").classList.add("open"));$("#close-sidebar").addEventListener("click",()=>$("#sidebar").classList.remove("open"));
document.querySelectorAll(".suggestion").forEach(b=>b.addEventListener("click",()=>submitPrompt(b.dataset.prompt)));
$("#attach-button").addEventListener("click",()=>$("#source-dock").classList.toggle("open"));
document.addEventListener("keydown",e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="k"){e.preventDefault();newTask();}});
setupVoiceInput();refreshRecent().catch(e=>message("assistant",e.message));refreshRuntime();setInterval(()=>{refreshRuntime();refreshRecent().catch(()=>{});},15000);
