"use client";

import { type ChangeEvent, useEffect, useMemo, useRef, useState } from "react";
import * as XLSX from "xlsx";

type Loan = { id:string; date:string; monthYear:string; year:string; month:string; gender:string; employment:string; income:number; incomeCategory:string; credit:number; creditCategory:string; amount:number; loanCategory:string; rate:number; purpose:string; area:string; status:string; defaultStatus:string; dti:number };
type FilterKey = "status"|"purpose"|"gender"|"employment"|"creditCategory"|"incomeCategory"|"area"|"defaultStatus"|"year"|"month";
type Filters = Record<FilterKey,string>;
type Row = { label:string; value:number; value2?:number; color?:string };

const BLUE="#1f6f8b", GREEN="#1f9d72", RED="#d64b4b", AMBER="#e39a2d";
const months=["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const purposes=["Home","Education","Vehicle","Business","Personal","Medical","Debt Consolidation"];
const jobs=["Salaried","Self-Employed","Government","Business Owner","Unemployed"];
const creditBands=["Poor","Fair","Good","Very Good","Excellent"];
const incomeBands=["Low Income","Lower-Middle Income","Middle Income","Upper-Middle Income","High Income"];

function randomSource(seed=20260719){let v=seed>>>0;return()=>{v+=0x6d2b79f5;let t=v;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return((t^(t>>>14))>>>0)/4294967296}}
function creditBand(v:number){return v<580?"Poor":v<670?"Fair":v<740?"Good":v<800?"Very Good":"Excellent"}
function incomeBand(v:number){return v<300000?"Low Income":v<600000?"Lower-Middle Income":v<1000000?"Middle Income":v<1500000?"Upper-Middle Income":"High Income"}
function loanBand(v:number){return v<200000?"Small":v<750000?"Medium":v<1500000?"Large":"Very Large"}
function makeLoans():Loan[]{
  const rnd=randomSource(), pick=<T,>(a:T[])=>a[Math.floor(rnd()*a.length)], clamp=(n:number,a:number,b:number)=>Math.max(a,Math.min(b,n));
  const weighted=(a:[string,number][])=>{const n=rnd();let x=0;for(const [v,w] of a){x+=w;if(n<=x)return v}return a[a.length-1][0]};
  const bases:Record<string,number>={Home:1800000,Education:650000,Vehicle:700000,Business:1200000,Personal:400000,Medical:300000,"Debt Consolidation":650000};
  return Array.from({length:1200},(_,i)=>{
    const employment=weighted([["Salaried",.46],["Self-Employed",.2],["Government",.14],["Business Owner",.14],["Unemployed",.06]]);
    const base=employment==="Unemployed"?100000:employment==="Government"?450000:employment==="Business Owner"?520000:300000;
    const spread=employment==="Business Owner"?2900000:employment==="Unemployed"?280000:1800000;
    const income=Math.round((base+rnd()*spread)/5000)*5000, prior=rnd()<(employment==="Unemployed"?.25:.08);
    const credit=Math.round(clamp(700+(income-800000)/20000-(prior?95:0)+(rnd()-.5)*160,320,880));
    const dti=clamp(.05+rnd()*.55+(prior?.08:0)+(employment==="Unemployed"?.1:0),.03,.86), purpose=pick(purposes);
    const amount=Math.round(clamp(bases[purpose]*(.35+rnd()*1.45)+income*rnd()*.25,50000,4500000)/5000)*5000;
    const score=(credit-655)/42+(income-500000)/700000-dti*4.1-(amount/income)*.32-(prior?1.4:0)-(employment==="Unemployed"?1.4:0)+.95;
    const status=rnd()<.06?"Pending":rnd()<1/(1+Math.exp(-score))?"Approved":"Rejected";
    const rate=clamp(.075+(760-credit)*.00013+dti*.03+(prior?.02:0)+rnd()*.015,.069,.225);
    let defaultStatus="Not Applicable";if(status==="Approved"){const risk=clamp(.025+Math.max(0,680-credit)*.0011+Math.max(0,dti-.35)*.34+Math.max(0,rate-.12)*1.3+(prior?.15:0),.015,.48);defaultStatus=rnd()<risk?"Default":"No Default"}
    const year=String(2023+Math.floor(rnd()*3)),month=months[Math.floor(rnd()*12)];
    return{id:`LN${String(i+1).padStart(6,"0")}`,date:`${String(1+Math.floor(rnd()*28)).padStart(2,"0")}-${month}-${year}`,monthYear:`${month} ${year}`,year,month,gender:weighted([["Male",.49],["Female",.49],["Other",.02]]),employment,income,incomeCategory:incomeBand(income),credit,creditCategory:creditBand(credit),amount,loanCategory:loanBand(amount),rate,purpose,area:weighted([["Urban",.48],["Semi-Urban",.31],["Rural",.21]]),status,defaultStatus,dti};
  })
}

const sampleLoans=makeLoans(), inr=new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR",maximumFractionDigits:0}), num=new Intl.NumberFormat("en-IN",{maximumFractionDigits:0});
const avg=(a:number[])=>a.length?a.reduce((x,y)=>x+y,0)/a.length:0, pct=(v:number)=>`${(v*100).toFixed(1)}%`, compact=(v:number)=>v>=1e7?`₹${(v/1e7).toFixed(1)} Cr`:v>=1e5?`₹${(v/1e5).toFixed(1)} L`:num.format(v);

const cleanKey=(value:string)=>value.toLowerCase().replace(/[^a-z0-9]/g,"");
const numberValue=(value:unknown)=>{if(typeof value==="number")return Number.isFinite(value)?value:0;const text=String(value??"").trim();if(!text)return 0;const negative=/^\(.*\)$/.test(text);const parsed=Number(text.replace(/[^0-9.-]/g,""));return Number.isFinite(parsed)?(negative?-Math.abs(parsed):parsed):0};
const ratioValue=(value:unknown)=>{const text=String(value??"");const parsed=numberValue(value);return text.includes("%")||parsed>1?parsed/100:parsed};
const titleValue=(value:unknown,fallback:string)=>{const text=String(value??"").trim();if(!text)return fallback;return text.toLowerCase().replace(/\b\w/g,char=>char.toUpperCase()).replace("Self Employed","Self-Employed").replace("Semi Urban","Semi-Urban")};

function parseWorkbook(buffer:ArrayBuffer):Loan[]{
  const workbook=XLSX.read(buffer,{type:"array",cellDates:true});
  const sheet=workbook.Sheets[workbook.SheetNames[0]];
  if(!sheet)throw new Error("The workbook does not contain a readable worksheet.");
  const rows=XLSX.utils.sheet_to_json<Record<string,unknown>>(sheet,{defval:"",raw:true});
  return rows.map((original,index)=>{
    const row:Record<string,unknown>={};Object.entries(original).forEach(([key,value])=>row[cleanKey(key)]=value);
    const get=(...aliases:string[])=>{for(const alias of aliases){const value=row[cleanKey(alias)];if(value!==undefined&&value!=="")return value}return""};
    const income=numberValue(get("Annual_Income","Annual Income","ApplicantIncome","Income"));
    const amount=numberValue(get("Loan_Amount","Loan Amount","LoanAmount","Requested Amount"));
    const credit=Math.round(numberValue(get("Credit_Score","Credit Score","CreditScore","CIBIL Score")));
    const existingDebt=numberValue(get("Existing_Debt","Existing Debt","Debt"));
    const statusRaw=String(get("Application_Status","Application Status","Loan_Status","Status")||"Pending").toLowerCase();
    const status=statusRaw.includes("approv")?"Approved":statusRaw.includes("reject")||statusRaw.includes("declin")?"Rejected":"Pending";
    const defaultRaw=String(get("Default_Status","Default Status","Default")||"No Default").toLowerCase();
    const defaultStatus=status==="Approved"?(defaultRaw.includes("default")&&!defaultRaw.includes("no")?"Default":"No Default"):"Not Applicable";
    const dateRaw=get("Application_Date","Application Date","Date");
    const dateObject=dateRaw instanceof Date?dateRaw:new Date(String(dateRaw));
    const yearRaw=String(get("Application_Year","Application Year","Year")||"");
    const year=/20\d{2}/.exec(yearRaw)?.[0]||(!Number.isNaN(dateObject.getTime())?String(dateObject.getFullYear()):"Unknown");
    const monthRaw=String(get("Application_Month","Application Month","Month")||"");
    const month=months.find(item=>monthRaw.toLowerCase().startsWith(item.toLowerCase()))||(!Number.isNaN(dateObject.getTime())?months[dateObject.getMonth()]:"Unknown");
    const date=!Number.isNaN(dateObject.getTime())?`${String(dateObject.getDate()).padStart(2,"0")}-${months[dateObject.getMonth()]}-${dateObject.getFullYear()}`:String(dateRaw||"Not provided");
    const dtiRaw=get("Debt_to_Income_Ratio","Debt to Income Ratio","DTI","Debt Income Ratio");
    const dti=dtiRaw!==""?ratioValue(dtiRaw):(income?existingDebt/income:0);
    const rate=ratioValue(get("Interest_Rate","Interest Rate","Rate"));
    return{id:String(get("Loan_ID","Loan ID","LoanID","Application ID")||`UP${String(index+1).padStart(6,"0")}`),date,monthYear:`${month} ${year}`,year,month,gender:titleValue(get("Gender","Sex"),"Unknown"),employment:titleValue(get("Employment_Type","Employment Type","Employment","Occupation"),"Unknown"),income,incomeCategory:String(get("Income_Category","Income Category")||incomeBand(income)),credit,creditCategory:String(get("Credit_Score_Category","Credit Score Category","Credit Category")||creditBand(credit)),amount,loanCategory:String(get("Loan_Amount_Category","Loan Amount Category","Loan Category")||loanBand(amount)),rate,purpose:titleValue(get("Loan_Purpose","Loan Purpose","Purpose"),"Unknown"),area:titleValue(get("Property_Area","Property Area","Area"),"Unknown"),status,defaultStatus,dti};
  }).filter(row=>row.id&&row.amount>=0);
}

function BarChart({rows,percentage=false,currency=false,vertical=false}:{rows:Row[];percentage?:boolean;currency?:boolean;vertical?:boolean}){
  const max=Math.max(1,...rows.flatMap(r=>[r.value,r.value2??0])),format=(v:number)=>percentage?pct(v):currency?compact(v):num.format(v);
  if(vertical)return <div className="vertical-chart">{rows.map(r=><div className="v-group" key={r.label}><div className="v-bars"><div className="v-bar" style={{height:`${Math.max(2,r.value/max*100)}%`,background:r.color||BLUE}} title={`${r.label}: ${format(r.value)}`}/>{r.value2!==undefined&&<div className="v-bar secondary" style={{height:`${Math.max(2,r.value2/max*100)}%`}}/>}</div><span>{r.label}</span></div>)}</div>;
  return <div className="bar-chart">{rows.map(r=><div className="bar-row" key={r.label}><span>{r.label}</span><div className="bar-track"><i style={{width:`${r.value/max*100}%`,background:r.color||BLUE}}/></div><b>{format(r.value)}</b></div>)}</div>
}
function LineChart({rows}:{rows:Row[]}){
  const ref=useRef<HTMLCanvasElement>(null);
  useEffect(()=>{const c=ref.current;if(!c)return;const w=c.clientWidth||600,h=220,d=window.devicePixelRatio||1;c.width=w*d;c.height=h*d;const x=c.getContext("2d");if(!x)return;x.scale(d,d);const max=Math.max(1,...rows.map(r=>r.value)),min=Math.min(...rows.map(r=>r.value));x.clearRect(0,0,w,h);x.strokeStyle="#d9e3ea";x.lineWidth=1;for(let i=0;i<4;i++){const y=18+i*52;x.beginPath();x.moveTo(28,y);x.lineTo(w-12,y);x.stroke()}x.strokeStyle=BLUE;x.lineWidth=3;x.beginPath();rows.forEach((r,i)=>{const px=30+i*(w-48)/Math.max(1,rows.length-1),py=190-(r.value-min)/Math.max(1,max-min)*155;i?x.lineTo(px,py):x.moveTo(px,py)});x.stroke();x.fillStyle="#0b2342";x.font="10px sans-serif";rows.forEach((r,i)=>{if(i%6===0)x.fillText(r.label,24+i*(w-48)/Math.max(1,rows.length-1),214)})},[rows]);
  return <canvas className="line-chart" ref={ref} aria-label="Monthly applications trend"/>
}
function Card({title,note,children}:{title:string;note:string;children:React.ReactNode}){return <article className="chart-card"><header><h3>{title}</h3><span>{note}</span></header>{children}</article>}

export default function Home(){
  const initial:Filters={status:"All",purpose:"All",gender:"All",employment:"All",creditCategory:"All",incomeCategory:"All",area:"All",defaultStatus:"All",year:"All",month:"All"};
  const [dataset,setDataset]=useState<Loan[]>(sampleLoans);
  const [sourceName,setSourceName]=useState("Built-in synthetic dataset");
  const [uploadMessage,setUploadMessage]=useState("Upload your own Excel file to replace the sample data.");
  const [uploadError,setUploadError]=useState("");
  const [filters,setFilters]=useState(initial);
  const filtered=useMemo(()=>dataset.filter(l=>(Object.keys(filters) as FilterKey[]).every(k=>filters[k]==="All"||l[k]===filters[k])),[dataset,filters]);
  const uploadExcel=async(event:ChangeEvent<HTMLInputElement>)=>{const file=event.target.files?.[0];event.target.value="";if(!file)return;setUploadError("");setUploadMessage(`Reading ${file.name}…`);try{const parsed=parseWorkbook(await file.arrayBuffer());if(!parsed.length)throw new Error("No usable loan records were found. Check that the first worksheet has column headers and data rows.");setDataset(parsed);setSourceName(file.name);setFilters(initial);setUploadMessage(`${num.format(parsed.length)} records loaded from ${file.name}. All analyses have been refreshed.`)}catch(error){setUploadError(error instanceof Error?error.message:"The selected file could not be read.");setUploadMessage("Upload failed. The sample data is still available.")}};
  const restoreSample=()=>{setDataset(sampleLoans);setSourceName("Built-in synthetic dataset");setFilters(initial);setUploadError("");setUploadMessage("Sample dataset restored.")};
  const approved=filtered.filter(l=>l.status==="Approved"),rejected=filtered.filter(l=>l.status==="Rejected"),defaults=approved.filter(l=>l.defaultStatus==="Default");
  const group=(field:keyof Loan,values:string[],metric:"count"|"sum"|"avg"|"approval"|"default",approvedOnly=false):Row[]=>values.map(label=>{const rows=filtered.filter(l=>l[field]===label&&(!approvedOnly||l.status==="Approved"));let value=rows.length;if(metric==="sum")value=rows.reduce((s,l)=>s+l.amount,0);if(metric==="avg")value=avg(rows.map(l=>l.amount));if(metric==="approval")value=rows.filter(l=>l.status==="Approved").length/Math.max(1,rows.length);if(metric==="default")value=rows.filter(l=>l.defaultStatus==="Default").length/Math.max(1,rows.filter(l=>l.status==="Approved").length);return{label,value}});
  const statusRows=["Approved","Rejected","Pending"].map((label,i)=>({label,value:filtered.filter(l=>l.status===label).length,color:[GREEN,RED,AMBER][i]}));
  const purposeRows=group("purpose",purposes,"count"),creditRows=group("creditCategory",creditBands,"approval"),creditDefault=group("creditCategory",creditBands,"default"),incomeRows=group("incomeCategory",incomeBands,"sum",true);
  const monthRows=["2023","2024","2025"].flatMap(year=>months.map(month=>({label:`${month} ${year.slice(2)}`,value:filtered.filter(l=>l.year===year&&l.month===month).length})));
  const genderRows=["Male","Female","Other"].map(label=>({label,value:filtered.filter(l=>l.gender===label&&l.status==="Approved").length,value2:filtered.filter(l=>l.gender===label&&l.status==="Rejected").length}));
  const dtiRows=["Approved","Rejected","Pending"].map((label,i)=>({label,value:avg(filtered.filter(l=>l.status===label).map(l=>l.dti)),color:[GREEN,RED,AMBER][i]}));
  const top=(rows:Row[])=>rows.reduce((a,b)=>b.value>a.value?b:a,rows[0]);
  const optionsFor=(field:keyof Loan,preferred:string[])=>Array.from(new Set([...preferred,...dataset.map(row=>String(row[field])).filter(value=>value&&value!=="Unknown")])).filter(value=>dataset.some(row=>String(row[field])===value));
  const configs:[FilterKey,string,string[]][]=[["status","Status",optionsFor("status",["Approved","Rejected","Pending"])],["purpose","Purpose",optionsFor("purpose",purposes)],["gender","Gender",optionsFor("gender",["Male","Female","Other"])],["employment","Employment",optionsFor("employment",jobs)],["creditCategory","Credit band",optionsFor("creditCategory",creditBands)],["incomeCategory","Income band",optionsFor("incomeCategory",incomeBands)],["area","Area",optionsFor("area",["Urban","Semi-Urban","Rural"])],["defaultStatus","Default",optionsFor("defaultStatus",["Default","No Default","Not Applicable"])],["year","Year",optionsFor("year",[])],["month","Month",optionsFor("month",months)]];
  const kpis:[[string,string,string]]|[string,string,string][]=[["Total applications",num.format(filtered.length),"neutral"],["Loan amount requested",inr.format(filtered.reduce((s,l)=>s+l.amount,0)),"neutral"],["Approved loan amount",inr.format(approved.reduce((s,l)=>s+l.amount,0)),"positive"],["Approved applications",num.format(approved.length),"positive"],["Rejected applications",num.format(rejected.length),"negative"],["Approval rate",pct(approved.length/Math.max(1,filtered.length)),"positive"],["Rejection rate",pct(rejected.length/Math.max(1,filtered.length)),"negative"],["Average applicant income",inr.format(avg(filtered.map(l=>l.income))),"neutral"],["Average credit score",num.format(avg(filtered.map(l=>l.credit))),"neutral"],["Average interest rate",pct(avg(approved.map(l=>l.rate))),"warning"],["Defaulted loan amount",inr.format(defaults.reduce((s,l)=>s+l.amount,0)),"negative"],["Default rate",pct(defaults.length/Math.max(1,approved.length)),"negative"]];
  return <main>
    <section className="hero"><div><p className="eyebrow">Portfolio analytics · {num.format(dataset.length)} records</p><h1>Bank Loan Analysis Dashboard</h1><p>Upload an Excel workbook and instantly explore approval performance, borrower quality and default risk.</p></div><a className="download" href="/Bank_Loan_Analysis_Dashboard.xlsx" download>Download sample workbook <span>↓</span></a></section>
    <section className="upload-panel" aria-label="Excel data upload"><div className="upload-copy"><span>Current data source</span><strong>{sourceName}</strong><p>{uploadMessage}</p>{uploadError&&<p className="upload-error" role="alert">{uploadError}</p>}</div><div className="upload-actions"><label className="upload-button">Upload Excel or CSV<input data-testid="excel-upload" type="file" accept=".xlsx,.xls,.csv" onChange={uploadExcel}/></label>{dataset!==sampleLoans&&<button onClick={restoreSample}>Use sample data</button>}</div><div className="upload-help"><b>Flexible columns</b><span>Headers may use spaces or underscores. The dashboard recognises Loan ID, Application Date, Status, Loan Amount, Income, Credit Score, Purpose, Employment, Gender, Area, DTI and Default fields. Missing categories are derived automatically.</span></div></section>
    <section className="sample-datasets" aria-label="Synthetic sample datasets"><div><span>Test different portfolio profiles</span><strong>Download a synthetic dataset, then upload it above</strong></div><nav><a href="/sample-datasets/Prime_Retail_Loans.xlsx" download><b>Prime</b><small>1,000 rows · high approval</small></a><a href="/sample-datasets/Balanced_Loan_Portfolio.xlsx" download><b>Balanced</b><small>1,000 rows · mixed portfolio</small></a><a href="/sample-datasets/Higher_Risk_Loans.xlsx" download><b>Higher risk</b><small>1,000 rows · low approval</small></a></nav></section>
    <section className="filter-panel"><div className="filter-heading"><div><span>Reporting controls</span><strong>{num.format(filtered.length)} matching applications</strong></div><button onClick={()=>setFilters(initial)}>Reset filters</button></div><div className="filters">{configs.map(([key,label,options])=><label key={key}>{label}<select data-testid={`filter-${key}`} aria-label={label} value={filters[key]} onChange={e=>setFilters(v=>({...v,[key]:e.target.value}))}><option>All</option>{options.map(v=><option key={v}>{v}</option>)}</select></label>)}</div></section>
    <section className="kpi-grid">{kpis.map(([label,value,tone])=><article className={`kpi ${tone}`} key={label}><span>{label}</span><strong>{value}</strong></article>)}</section>
    <section className="section-head"><div><span>Portfolio performance</span><h2>Applications, approvals and risk</h2></div><p>Every view responds instantly to the reporting controls above.</p></section>
    <section className="chart-grid">
      <Card title="Approved vs rejected" note="Application mix"><div className="donut-wrap"><div className="donut" style={{background:`conic-gradient(${GREEN} 0 ${approved.length/Math.max(1,filtered.length)*360}deg,${RED} 0 ${(approved.length+rejected.length)/Math.max(1,filtered.length)*360}deg,${AMBER} 0)`}}><span>{pct(approved.length/Math.max(1,filtered.length))}<small>approved</small></span></div><div className="legend">{statusRows.map(r=><span key={r.label}><i style={{background:r.color}}/>{r.label}<b>{r.value}</b></span>)}</div></div></Card>
      <Card title="Loan amount by status" note="Requested amount"><BarChart rows={group("status",["Approved","Rejected","Pending"],"sum")} currency/></Card>
      <Card title="Applications by purpose" note="Demand profile"><BarChart rows={purposeRows}/></Card>
      <Card title="Approval rate by credit band" note="Underwriting quality"><BarChart rows={creditRows} percentage vertical/></Card>
      <Card title="Approved amount by income band" note="Funded amount"><BarChart rows={incomeRows} currency/></Card>
      <Card title="Default rate by credit band" note="Approved loans only"><BarChart rows={creditDefault} percentage vertical/></Card>
      <Card title="Average loan by employment" note="Requested ticket size"><BarChart rows={group("employment",jobs,"avg")} currency/></Card>
      <Card title="Monthly application trend" note="Jan 2023 – Dec 2025"><LineChart rows={monthRows}/></Card>
      <Card title="Approval by gender" note="Approved vs rejected"><BarChart rows={genderRows} vertical/></Card>
      <Card title="Default rate by purpose" note="Approved loans only"><BarChart rows={group("purpose",purposes,"default")} percentage/></Card>
      <Card title="Loan amount distribution" note="Application count"><BarChart rows={group("loanCategory",["Small","Medium","Large","Very Large"],"count")} vertical/></Card>
      <Card title="Debt-to-income vs status" note="Average borrower DTI"><BarChart rows={dtiRows} percentage vertical/></Card>
    </section>
    <section className="insights"><div className="insight-intro"><span>Key insights</span><h2>What stands out</h2><p>Automatically recalculated from the current filter selection.</p></div><div className="insight-list"><article><span>01</span><div><small>Best approval rate</small><strong>{top(creditRows).label} · {pct(top(creditRows).value)}</strong></div></article><article><span>02</span><div><small>Top loan purpose</small><strong>{top(purposeRows).label} · {num.format(top(purposeRows).value)} applications</strong></div></article><article><span>03</span><div><small>Largest approved income segment</small><strong>{top(incomeRows).label} · {compact(top(incomeRows).value)}</strong></div></article><article><span>04</span><div><small>Highest-risk credit segment</small><strong>{top(creditDefault).label} · {pct(top(creditDefault).value)}</strong></div></article><article><span>05</span><div><small>Peak application month</small><strong>{top(monthRows).label} · {num.format(top(monthRows).value)}</strong></div></article></div></section>
    <section className="records"><div className="records-head"><div><span>Record preview</span><h2>Filtered applications</h2></div><p>Showing the first 8 of {num.format(filtered.length)} records.</p></div><div className="table-wrap"><table><thead><tr><th>Loan ID</th><th>Date</th><th>Purpose</th><th>Employment</th><th>Income</th><th>Credit</th><th>Amount</th><th>Status</th><th>Default</th></tr></thead><tbody>{filtered.slice(0,8).map(l=><tr key={l.id}><td>{l.id}</td><td>{l.date}</td><td>{l.purpose}</td><td>{l.employment}</td><td>{inr.format(l.income)}</td><td>{l.credit}</td><td>{inr.format(l.amount)}</td><td><span className={`pill ${l.status.toLowerCase()}`}>{l.status}</span></td><td>{l.defaultStatus}</td></tr>)}</tbody></table></div></section>
    <footer><strong>Bank Loan Analysis Dashboard</strong><span>All records are synthetic and intended for learning and portfolio use.</span></footer>
  </main>
}
