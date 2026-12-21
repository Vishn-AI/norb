const $ = selector => document.querySelector(selector);
const sample = {
  asOf: "2026-12-21",
  invoices: [
    {id:"INV-1042",customerId:"CUS-001",customerName:"Northstar Components",amountMinor:1850000,currency:"INR",dueDate:"2026-12-05"},
    {id:"INV-1048",customerId:"CUS-002",customerName:"Meridian Labs",amountMinor:740000,currency:"INR",dueDate:"2026-12-14"},
    {id:"INV-1051",customerId:"CUS-003",customerName:"Atlas Retail",amountMinor:920000,currency:"INR",dueDate:"2026-12-19"},
    {id:"INV-1055",customerId:"CUS-004",customerName:"Helix Systems",amountMinor:1260000,currency:"INR",dueDate:"2027-01-08"},
    {id:"INV-1058",customerId:"CUS-005",customerName:"Cedar Health",amountMinor:460000,currency:"INR",dueDate:"2026-11-28"},
    {id:"INV-1060",customerId:"CUS-006",customerName:"Aster Logistics",amountMinor:2150000,currency:"INR",dueDate:"2026-12-10"}
  ],
  payments: [
    {id:"PAY-2101",invoiceId:"INV-1042",customerId:"CUS-001",amountMinor:500000,currency:"INR",paidAt:"2026-12-12"},
    {id:"PAY-2102",invoiceId:"INV-1058",customerId:"CUS-005",amountMinor:460000,currency:"INR",paidAt:"2026-12-02"},
    {id:"PAY-2103",customerId:"CUS-003",amountMinor:920000,currency:"INR",paidAt:"2026-12-18"},
    {id:"PAY-2104",invoiceId:"INV-1060",customerId:"CUS-006",amountMinor:700000,currency:"INR",paidAt:"2026-12-17"},
    {id:"PAY-2105",invoiceId:"INV-1048",customerId:"CUS-099",amountMinor:250000,currency:"INR",paidAt:"2026-12-19"}
  ]
};
let latest = null;
let invoiceRows = null;
let paymentRows = null;
let customImportStarted = false;
let reviewed = new Set();
let currentActions = [];

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}
function validDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0,10) === value;
}
function dayDifference(later, earlier) {
  return Math.max(0, Math.floor((Date.parse(later+"T00:00:00Z")-Date.parse(earlier+"T00:00:00Z"))/86400000));
}
function currencyDigits(currency) {
  try { return new Intl.NumberFormat("en", {style:"currency",currency}).resolvedOptions().maximumFractionDigits; }
  catch { throw new Error("Unsupported currency code: "+currency); }
}
function money(minor, currency) {
  const digits = currencyDigits(currency);
  return new Intl.NumberFormat("en", {style:"currency",currency,maximumFractionDigits:digits}).format(minor/(10**digits));
}
function parseCsv(text) {
  const rows=[]; let row=[], field="", quoted=false;
  const source=String(text).replace(/^\uFEFF/,"");
  for(let i=0;i<source.length;i++){
    const c=source[i], next=source[i+1];
    if(quoted){
      if(c==='"'&&next==='"'){field+='"';i++;}
      else if(c==='"') quoted=false;
      else field+=c;
    } else if(c==='"') quoted=true;
    else if(c===","){row.push(field.trim());field="";}
    else if(c==="\n"){row.push(field.trim());if(row.some(Boolean))rows.push(row);row=[];field="";}
    else if(c!=="\r") field+=c;
  }
  if(quoted) throw new Error("CSV contains an unclosed quoted field.");
  row.push(field.trim());if(row.some(Boolean))rows.push(row);
  if(rows.length<1) throw new Error("CSV must contain a header row.");
  const headers=rows[0].map(x=>x.replace(/^\uFEFF/,"").trim());
  if(new Set(headers).size!==headers.length) throw new Error("CSV contains duplicate column names.");
  return rows.slice(1).map((values,index)=>{
    if(values.length>headers.length) throw new Error("CSV row "+(index+2)+" has more values than the header.");
    return Object.fromEntries(headers.map((key,i)=>[key,values[i]??""]));
  });
}
function parseAmount(value,label) {
  const parsed=Number(value);
  if(!Number.isSafeInteger(parsed)||parsed<0) throw new Error(label+" must be a non-negative integer in minor units.");
  return parsed;
}
function normaliseInvoices(rows) {
  const seen=new Set();
  return rows.map((r,i)=>{
    const id=String(r.id||"").trim(),customerId=String(r.customerId||"").trim(),currency=String(r.currency||"").trim().toUpperCase(),dueDate=String(r.dueDate||"").trim();
    if(!id||!customerId) throw new Error("Invoice row "+(i+1)+" requires id and customerId.");
    if(seen.has(id)) throw new Error("Duplicate invoice id: "+id);seen.add(id);
    if(!validDate(dueDate)) throw new Error(id+" has an invalid dueDate.");
    if(!/^[A-Z]{3}$/.test(currency)) throw new Error(id+" requires a three-letter currency.");
    currencyDigits(currency);
    return {id,customerId,customerName:String(r.customerName||r.customer||customerId).trim(),amountMinor:parseAmount(r.amountMinor,id+" amountMinor"),currency,dueDate};
  });
}
function normalisePayments(rows) {
  const seen=new Set();
  return rows.map((r,i)=>{
    const id=String(r.id||"").trim(),customerId=String(r.customerId||"").trim(),currency=String(r.currency||"").trim().toUpperCase(),paidAt=String(r.paidAt||"").trim();
    if(!id||!customerId) throw new Error("Payment row "+(i+1)+" requires id and customerId.");
    if(seen.has(id)) throw new Error("Duplicate payment id: "+id);seen.add(id);
    if(!validDate(paidAt)) throw new Error(id+" has an invalid paidAt date.");
    if(!/^[A-Z]{3}$/.test(currency)) throw new Error(id+" requires a three-letter currency.");
    currencyDigits(currency);
    return {id,invoiceId:String(r.invoiceId||"").trim()||null,customerId,amountMinor:parseAmount(r.amountMinor,id+" amountMinor"),currency,paidAt};
  });
}
function assess(invoicesInput,paymentsInput,asOf) {
  if(!validDate(asOf)) throw new Error("Choose a valid assessment date.");
  if(!Array.isArray(invoicesInput)||!invoicesInput.length) throw new Error("At least one invoice is required.");
  if(!Array.isArray(paymentsInput)) throw new Error("Payments must be a list.");
  const invoices=normaliseInvoices(invoicesInput),payments=normalisePayments(paymentsInput);
  const byId=new Map(invoices.map(invoice=>[invoice.id,invoice]));
  const allocations=new Map(invoices.map(invoice=>[invoice.id,[]]));
  const unmatched=[],exceptions=[];
  for(const payment of payments){
    if(payment.paidAt>asOf){exceptions.push({type:"payment_after_assessment_date",paymentId:payment.id,evidence:["payment:"+payment.id],detail:"Payment date is after the assessment date. It was excluded from allocation."});continue;}
    if(!payment.invoiceId){unmatched.push({type:"invoice_reference_missing",paymentId:payment.id,evidence:["payment:"+payment.id],detail:"No invoice reference was supplied. Allocation was not inferred."});continue;}
    const invoice=byId.get(payment.invoiceId);
    if(!invoice){unmatched.push({type:"invoice_not_found",paymentId:payment.id,evidence:["payment:"+payment.id],detail:"The referenced invoice is absent from the supplied invoice file."});continue;}
    if(invoice.customerId!==payment.customerId||invoice.currency!==payment.currency){
      exceptions.push({type:"payment_identity_or_currency_mismatch",invoiceId:invoice.id,paymentId:payment.id,evidence:["invoice:"+invoice.id,"payment:"+payment.id],detail:"Customer identity or currency differs. Payment was not allocated."});continue;
    }
    allocations.get(invoice.id).push(payment);
  }
  const assessed=invoices.map(invoice=>{
    const matched=allocations.get(invoice.id),paid=matched.reduce((sum,p)=>sum+p.amountMinor,0),outstanding=Math.max(0,invoice.amountMinor-paid);
    const status=paid>invoice.amountMinor?"overpaid":paid===invoice.amountMinor?"paid":paid>0?(invoice.dueDate<asOf?"partially_paid_overdue":"partially_paid"):invoice.dueDate<asOf?"overdue":"open";
    if(status==="overpaid")exceptions.push({type:"overpayment",invoiceId:invoice.id,evidence:["invoice:"+invoice.id,...matched.map(p=>"payment:"+p.id)],detail:"Matched payments exceed the invoice amount. Review the excess before changing the ledger."});
    return {...invoice,paidMinor:paid,outstandingMinor:outstanding,status,paymentIds:matched.map(p=>p.id),evidence:["invoice:"+invoice.id,...matched.map(p=>"payment:"+p.id)],daysOverdue:invoice.dueDate<asOf?dayDifference(asOf,invoice.dueDate):0};
  });
  const totals={};
  for(const item of assessed){
    const t=totals[item.currency]??(totals[item.currency]={outstandingMinor:0,overdueMinor:0,invoiceCount:0,overdueCount:0});
    t.outstandingMinor+=item.outstandingMinor;t.invoiceCount++;
    if(item.daysOverdue>0&&item.outstandingMinor>0){t.overdueMinor+=item.outstandingMinor;t.overdueCount++;}
  }
  const overdue=assessed.filter(x=>x.daysOverdue>0&&x.outstandingMinor>0);
  const totalOutstanding=Object.values(totals).reduce((s,t)=>s+t.outstandingMinor,0);
  const totalOverdue=Object.values(totals).reduce((s,t)=>s+t.overdueMinor,0);
  return {asOf,sourceCounts:{invoices:invoices.length,payments:payments.length},invoices:assessed,unmatchedPayments:unmatched,exceptions,totals,totalOutstanding,totalOverdue,overdueCount:overdue.length,exceptionCount:unmatched.length+exceptions.length};
}
function actionQueue(a) {
  const actions=[];
  for(const item of [...a.unmatchedPayments,...a.exceptions]){
    actions.push({id:"EXC-"+(item.paymentId||item.invoiceId||actions.length),kind:"exception",title:label(item.type),subtitle:item.detail,evidence:item.evidence||[],amount:null,sortGroup:0,sortDate:"",target:item});
  }
  for(const invoice of a.invoices.filter(x=>x.daysOverdue>0&&x.outstandingMinor>0)){
    actions.push({id:"INV-"+invoice.id,kind:"invoice",title:"Review overdue balance · "+invoice.customerName,subtitle:invoice.invoiceId+" is "+invoice.daysOverdue+" days overdue. Confirm the balance and check for unrecorded remittance before contacting the customer.",evidence:invoice.evidence,amount:invoice.outstandingMinor,currency:invoice.currency,sortGroup:1,sortDate:invoice.dueDate,target:invoice});
  }
  actions.sort((x,y)=>x.sortGroup-y.sortGroup||x.sortDate.localeCompare(y.sortDate)||(y.amount||0)-(x.amount||0));
  return actions;
}
function label(type) {
  return ({invoice_reference_missing:"Unallocated payment",invoice_not_found:"Payment references unknown invoice",payment_identity_or_currency_mismatch:"Payment identity mismatch",payment_after_assessment_date:"Payment outside assessment period",overpayment:"Possible overpayment"})[type]||type.replaceAll("_"," ");
}
function draftFor(invoice,asOf) {
  return "Subject: Payment status confirmation — "+invoice.id+"\n\nHello "+invoice.customerName+",\n\nWe are reviewing our receivables records and currently show an outstanding balance of "+money(invoice.outstandingMinor,invoice.currency)+" against invoice "+invoice.id+", originally due on "+invoice.dueDate+".\n\nIf payment has already been initiated, please share the remittance date and reference so we can reconcile our records. If the balance differs from your records, please let us know and we will investigate.\n\nRegards,\nAccounts Receivable";
}
function aggregateMoney(totalKey) {
  const entries=Object.entries(latest.totals).filter(([,v])=>v[totalKey]>0);
  if(!entries.length)return "—";
  if(entries.length===1)return money(entries[0][1][totalKey],entries[0][0]);
  return entries.length+" currencies";
}
function render(a) {
  latest=a;reviewed=new Set();currentActions=actionQueue(a);
  $("#empty-state").classList.add("hidden");$("#results").classList.remove("hidden");
  $("#result-title").textContent="Assessment complete.";
  $("#run-state").textContent="ASSESSMENT COMPLETE";$("#run-state").classList.add("ready");
  $("#metrics").innerHTML=[
    ["Outstanding",aggregateMoney("outstandingMinor")],
    ["Overdue",aggregateMoney("overdueMinor")],
    ["Overdue invoices",String(a.overdueCount)],
    ["Exceptions",String(a.exceptionCount)]
  ].map(([label,value])=>'<div class="metric"><strong>'+escapeHtml(value)+'</strong><span>'+escapeHtml(label)+'</span></div>').join("");
  $("#source-note").textContent=a.sourceCounts.invoices+" invoices · "+a.sourceCounts.payments+" payments · "+a.asOf;
  $("#generated-at").textContent="COMPUTED IN THIS BROWSER";
  $("#queue-count").textContent=currentActions.length+" ITEMS";
  $("#exception-count").textContent=a.exceptionCount+" RECORDS";
  $("#queue").innerHTML=currentActions.length?currentActions.map((item,index)=>'<article class="queue-item" data-action="'+escapeHtml(item.id)+'"><div class="queue-number">'+String(index+1).padStart(2,"0")+'</div><div class="queue-main"><strong>'+escapeHtml(item.title)+'</strong><p>'+escapeHtml(item.subtitle)+'</p></div><div class="queue-meta">'+(item.amount!==null?'<b>'+escapeHtml(money(item.amount,item.currency))+'</b><span>OUTSTANDING</span>':'<b>REVIEW</b><span>EXCEPTION</span>')+'</div><div class="queue-actions"><button class="small-button review-button" data-id="'+escapeHtml(item.id)+'">Mark reviewed</button>'+(item.kind==="invoice"?'<button class="small-button draft-button" data-id="'+escapeHtml(item.id)+'">Prepare follow-up draft</button>':'')+'<span class="action-state" id="state-'+escapeHtml(item.id)+'"></span></div></article>').join(""):'<p class="muted">No outstanding work was identified in the supplied records.</p>';
  $("#invoice-rows").innerHTML=a.invoices.map(item=>'<tr><td><strong>'+escapeHtml(item.id)+'</strong><small>'+escapeHtml(item.customerName)+' · '+escapeHtml(item.customerId)+'</small></td><td>'+escapeHtml(item.dueDate)+'</td><td>'+escapeHtml(money(item.paidMinor,item.currency))+'</td><td>'+escapeHtml(money(item.outstandingMinor,item.currency))+'</td><td><span class="position '+escapeHtml(item.status)+'">'+escapeHtml(item.status.replaceAll("_"," "))+'</span></td></tr>').join("");
  const allExceptions=[...a.unmatchedPayments,...a.exceptions];
  $("#exceptions").innerHTML=allExceptions.length?allExceptions.map(item=>'<article class="exception"><strong>'+escapeHtml(label(item.type))+'</strong><p>'+escapeHtml(item.detail)+' Evidence: '+escapeHtml((item.evidence||[]).join(", "))+'</p></article>').join(""):'<p class="muted">No exceptions identified in the supplied records.</p>';
  $("#audit-trail").innerHTML=[
    "<strong>Input validation</strong> — checked required fields, dates, currency codes, integer amounts and duplicate identifiers.",
    "<strong>Payment allocation</strong> — matched only explicit invoice references with matching customer identity and currency.",
    "<strong>Balance calculation</strong> — calculated paid and outstanding amounts without inferring missing allocations.",
    "<strong>Exception isolation</strong> — separated unmatched and inconsistent records for human review.",
    "<strong>Work ordering</strong> — placed exceptions first, then overdue balances by age and amount."
  ].map(x=>"<li>"+x+"</li>").join("");
  document.querySelectorAll(".review-button").forEach(button=>button.addEventListener("click",()=>markReviewed(button.dataset.id)));
  document.querySelectorAll(".draft-button").forEach(button=>button.addEventListener("click",()=>copyDraft(button.dataset.id)));
}
function markReviewed(id) {
  reviewed.add(id);
  const button=document.querySelector('.review-button[data-id="'+CSS.escape(id)+'"]');
  if(button){button.textContent="Reviewed";button.classList.add("done");button.disabled=true;}
  const state=$("#state-"+CSS.escape(id));if(state)state.textContent="REVIEW RECORDED IN THIS SESSION";
}
async function copyDraft(id) {
  const action=currentActions.find(x=>x.id===id);if(!action||action.kind!=="invoice")return;
  const text=draftFor(action.target,latest.asOf);
  try{await navigator.clipboard.writeText(text);const state=$("#state-"+CSS.escape(id));if(state)state.textContent="DRAFT COPIED — NOT SENT";}
  catch{window.prompt("Copy this draft. It has not been sent.",text);}
}
function csvCell(value) {const text=String(value??"");return '"'+text.replaceAll('"','""')+'"';}
function exportQueue() {
  if(!latest)return;
  const rows=[["actionId","actionType","recommendedAction","description","amountMinor","currency","evidence","reviewStatus"]];
  for(const item of currentActions)rows.push([item.id,item.kind,item.title,item.subtitle,item.amount??"",item.currency??"",item.evidence.join("|"),reviewed.has(item.id)?"reviewed_in_session":"pending_review"]);
  const csv="\uFEFF"+rows.map(row=>row.map(csvCell).join(",")).join("\r\n");
  const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));const link=document.createElement("a");link.href=url;link.download="sesha-operational-work-queue.csv";link.click();URL.revokeObjectURL(url);
}
function exportReport() {
  if(!latest)return;
  const rows=[["invoiceId","customerId","customerName","currency","invoiceAmountMinor","paidMinor","outstandingMinor","dueDate","status","paymentIds","evidence"]];
  for(const x of latest.invoices)rows.push([x.id,x.customerId,x.customerName,x.currency,x.amountMinor,x.paidMinor,x.outstandingMinor,x.dueDate,x.status,x.paymentIds.join("|"),x.evidence.join("|")]);
  const csv="\uFEFF"+rows.map(row=>row.map(csvCell).join(",")).join("\r\n");
  const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));const link=document.createElement("a");link.href=url;link.download="sesha-receivables-assessment.csv";link.click();URL.revokeObjectURL(url);
}
function runAssessment(invoices,payments,asOf) {
  $("#run-state").textContent="PROCESSING";$("#run-state").classList.remove("ready");
  try{render(assess(invoices,payments,asOf));}
  catch(error){$("#run-state").textContent="INPUT ERROR";$("#run-state").classList.remove("ready");$("#result-title").textContent="Assessment could not run.";$("#results").classList.add("hidden");$("#empty-state").classList.remove("hidden");$("#empty-state").innerHTML='<div class="empty-mark">!</div><h3>Records need attention first.</h3><p>'+escapeHtml(error.message)+'</p>';}
}
function addMessage(role,text) {
  const node=document.createElement("div");
  node.className="chat-message "+role;
  if(role==="user") node.innerHTML='<div class="user-bubble">'+escapeHtml(text)+'</div>';
  else node.innerHTML='<div class="message-avatar">s</div><div class="message-body"><div class="assistant-label">SESHA</div><p>'+escapeHtml(text)+'</p></div>';
  $("#chat-messages").append(node);
  $("#conversation").scrollTop=$("#conversation").scrollHeight;
}
function beginConversation() {
  $("#empty-state").classList.add("hidden");
  $("#chat-messages").classList.remove("hidden");
}
function showSources(open=true) {
  $("#source-dock").classList.toggle("open",open);
}
function runSample() {
  beginConversation();
  addMessage("user","Review the sample company's receivables and identify what needs attention.");
  customImportStarted=false;invoiceRows=sample.invoices;paymentRows=sample.payments;
  $("#as-of").value=sample.asOf;
  $("#invoice-file-name").textContent="Sample company records loaded";
  $("#payment-file-name").textContent="Sample company records loaded";
  $("#run-import").disabled=false;
  addMessage("assistant","I have the sample invoice and payment records. I am checking explicit payment matches, outstanding balances and exceptions.");
  runAssessment(invoiceRows,paymentRows,sample.asOf);
  $("#conversation").scrollTop=$("#conversation").scrollHeight;
}
$("#sample-run").addEventListener("click",runSample);
$("#suggest-upload").addEventListener("click",()=>showSources(true));
$("#attach-files").addEventListener("click",()=>showSources(!$("#source-dock").classList.contains("open")));
$("#open-files").addEventListener("click",()=>showSources(true));
$("#close-sources").addEventListener("click",()=>showSources(false));
$("#new-task").addEventListener("click",()=>{
  latest=null;invoiceRows=null;paymentRows=null;customImportStarted=false;reviewed=new Set();currentActions=[];
  $("#results").classList.add("hidden");$("#chat-messages").innerHTML="";$("#chat-messages").classList.add("hidden");
  $("#empty-state").classList.remove("hidden");$("#source-dock").classList.remove("open");
  $("#prompt").value="";$("#invoice-file").value="";$("#payment-file").value="";
  $("#invoice-file-name").textContent="Choose invoice CSV";$("#payment-file-name").textContent="Choose payment CSV";$("#run-import").disabled=true;
});
$("#composer").addEventListener("submit",event=>{
  event.preventDefault();
  const message=$("#prompt").value.trim();if(!message)return;
  $("#prompt").value="";$("#prompt").style.height="auto";beginConversation();addMessage("user",message);
  const lower=message.toLowerCase();
  if(lower.includes("sample")){runSample();return;}
  if(invoiceRows&&paymentRows){
    addMessage("assistant","I will assess the invoice and payment files you attached. Matching will use explicit invoice references, customer IDs and currency; ambiguous records will remain exceptions.");
    runAssessment(invoiceRows,paymentRows,$("#as-of").value);
  } else {
    addMessage("assistant","I can currently take responsibility for a defined receivables workflow: assess invoice and payment CSV records, reconcile explicit matches, identify overdue balances and exceptions, and prepare an evidence-linked work queue. Attach both source files using the + button, or choose “Review sample receivables” to inspect the workflow. I will not claim to have performed actions outside this workspace.");
  }
});
$("#prompt").addEventListener("input",()=>{
  const field=$("#prompt");field.style.height="auto";field.style.height=Math.min(field.scrollHeight,140)+"px";
});
$("#prompt").addEventListener("keydown",event=>{
  if(event.key==="Enter"&&!event.shiftKey){event.preventDefault();$("#composer").requestSubmit();}
});
$("#open-sidebar").addEventListener("click",()=>$("#sidebar").classList.add("open"));
$("#close-sidebar").addEventListener("click",()=>$("#sidebar").classList.remove("open"));

async function loadFile(inputSelector,nameSelector,kind) {
  const file=$(inputSelector).files?.[0];if(!file)return;
  if(!customImportStarted){invoiceRows=null;paymentRows=null;customImportStarted=true;}
  if(file.size>2*1024*1024){alert("CSV files must be 2 MB or smaller.");return;}
  try{
    const rows=parseCsv(await file.text());
    if(kind==="invoice"){invoiceRows=rows;$("#invoice-file-name").textContent=file.name+" · "+rows.length+" rows";}
    else{paymentRows=rows;$("#payment-file-name").textContent=file.name+" · "+rows.length+" rows";}
    $("#run-import").disabled=!(invoiceRows&&paymentRows);
  }catch(error){alert(error.message);$(inputSelector).value="";}
}
$("#invoice-file").addEventListener("change",()=>loadFile("#invoice-file","#invoice-file-name","invoice"));
$("#payment-file").addEventListener("change",()=>loadFile("#payment-file","#payment-file-name","payment"));
$("#run-import").addEventListener("click",()=>{if(invoiceRows&&paymentRows){beginConversation();addMessage("user","Assess the invoice and payment records I attached.");addMessage("assistant","I am validating and reconciling the supplied records.");runAssessment(invoiceRows,paymentRows,$("#as-of").value);showSources(false);}});
$("#export-report").addEventListener("click",exportReport);
$("#export-queue").addEventListener("click",exportQueue);
