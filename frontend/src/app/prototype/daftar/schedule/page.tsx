"use client";

// Throwaway: selected hybrid D, with the original A/B/C alternatives for comparison.
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { PrototypeSwitcher } from "@/components/PrototypeSwitcher";
import { egpTextToPiasters } from "@/lib/drafts";
import "../prototype.css";
import "./schedule.css";

export default function Page() {
  return <Suspense><Schedule /></Suspense>;
}

function Schedule() {
  const params = useSearchParams();
  const variant = params.get("variant") ?? "D";
  const inline = variant==="B" || variant==="D";
  const shortcuts = variant==="A" || variant==="D";
  const [ar, language] = useState(params.get("lang") !== "en");
  const [base, setBase] = useState("1000");
  const [count, setCount] = useState("6");
  const [start, setStart] = useState("2027-01-31");
  const [changes, setChanges] = useState<Record<number,string>>({});
  const [picked, pick] = useState<number[]>([]);
  const [single, choose] = useState(0);
  const [amount, setAmount] = useState("");
  const [stage, setStage] = useState("edit");
  const t = (a:string,e:string) => ar ? a : e;
  const money = (value:number) => <bdi>{(value/100).toLocaleString("en-US")} {t("ج.م","EGP")}</bdi>;
  const n = Number(count);
  const ready = !!start && Number.isInteger(n) && n>0 && n<=360 && !!egpTextToPiasters(base);
  const [year,month,day] = start.split("-").map(Number);
  const rows = Array.from({length:ready?n:0},(_,i)=>{
    const last = new Date(year,month+i,0).getDate();
    const date = new Date(year,month-1+i,Math.min(day,last)).toLocaleDateString(
      t("ar-EG-u-nu-latn","en-GB"), {day:"numeric",month:"short",year:"numeric"});
    return {i,date,value:egpTextToPiasters(changes[i] ?? base)};
  });
  const valid = ready && rows.every(r=>r.value);
  const total = rows.reduce((sum,r)=>sum+(r.value??0),0);
  const editing = stage==="edit";
  function apply(ids:number[],text:string) {
    const next = {...changes};
    for(const id of ids) {
      if(text===base) delete next[id];
      else next[id]=text;
    }
    setChanges(next);
  }
  function reset() {
    setChanges({});
    pick([]);
    choose(0);
    setAmount("");
  }
  function move(to:string) {
    setStage(to);
    window.scrollTo(0,0);
  }
  const first = t("أول دفعة","First");
  const last = t("آخر دفعة","Last");
  const focus = single<n ? single : 0;
  const batch = variant==="C";
  const ids = batch ? picked : [focus];
  const canApply = !!ids.length && !!egpTextToPiasters(amount);
  const editor = <div className="change">
    <div className="line">
      <input aria-label={t("المبلغ الجديد","New amount")} inputMode="decimal" placeholder={t("المبلغ بالجنيه","New EGP amount")} value={amount} onChange={e=>setAmount(e.target.value)}/>
      <button className="pay" disabled={!canApply} onClick={()=>{
        apply(ids,amount); pick([]); setAmount("");
      }}>{batch?t(`طبّق على ${ids.length}`,`Apply to ${ids.length}`):t("طبّق","Apply")}</button>
    </div>
    {!batch && focus<n-1 && <button className="ink" disabled={!canApply} onClick={()=>{
      apply(rows.slice(focus).map(r=>r.i),amount); setAmount("");
    }}>{t("من الدفعة دي لآخر الجدول","From here to the end")}</button>}
  </div>;
  return <main className="daftar-demo ruled schedule" lang={ar?"ar":"en"} dir={ar?"rtl":"ltr"}>
    <header className="page-head">
      <div className="line">
        <Link className="kicker" href="/prototype/daftar">{t("دفتر الأقساط","Installments")}</Link>
        <button onClick={()=>language(!ar)}>{ar?"English":"عربي"}</button>
      </div>
      <h1 className="page-title">{editing?t("جدول الأقساط","Payment schedule"):
        stage==="review"?t("راجع الجدول","Review schedule"):t("اتحفظ في التجربة","Saved in this demo")}</h1>
    </header>
    {editing && <>
      <article>
        <div className="fields">
          <label>{t("القسط الشهري بالجنيه","Monthly EGP")}<input inputMode="decimal" value={base} onChange={e=>setBase(e.target.value)}/></label>
          <label>{t("عدد الدفعات الباقية","Payments left")}<input type="number" min="1" max="360" value={count} onChange={e=>{setCount(e.target.value);pick([])}}/></label>
        </div>
        <label>{t("ميعاد الدفعة الجاية","Next due date")}<input type="date" value={start} onChange={e=>setStart(e.target.value)}/></label>
      </article>
      {!ready && <p>{t("اكتب مبلغ وتاريخ وعدد من 1 لـ 360","Enter an amount, date and 1–360 payments")}</p>}
    </>}
    {ready && <>
      <div className="sum line" aria-live="polite">
        <div>{t("إجمالي الدفعات","Schedule total")}<h2>{valid?money(total):"—"}</h2></div>
        <div>{t("آخر دفعة","Final date")}<b>{rows[n-1].date}</b></div>
      </div>
      {editing && <div className="line">
        <button className="ink" onClick={()=>{
          if(n<4) return;
          reset();setChanges({0:"1500",[Math.floor(n/2)]:"1200",[n-1]:"500"});
        }} disabled={n<4}>{t("جرّب ٣ تغييرات","Try 3 changes")}</button>
        <button className="ink" onClick={reset}>{t("دفعات متساوية","Equal payments")}</button>
      </div>}
      {editing && shortcuts && <details className="exception">
        <summary>{t("أول دفعة، آخر دفعة أو من تاريخ","First, last or from a date")}</summary>
        <div className="choose">
          <button aria-pressed={focus===0} onClick={()=>choose(0)}>{first}</button>
          <select aria-label={t("اختار دفعة","Choose payment")} value={focus} onChange={e=>choose(Number(e.target.value))}>
            {rows.map(r=><option key={r.i} value={r.i}>{r.i+1} · {r.date}</option>)}
          </select>
          {n>1 && <button aria-pressed={focus===n-1} onClick={()=>choose(n-1)}>{last}</button>}
        </div>
        {editor}
      </details>}
      {editing && batch && <>
        <p className="kicker">{t("علّم على الدفعات اللي ليها نفس المبلغ","Pick payments with the same amount")}</p>
        <div className="tiles">
          {rows.map(({i,date})=><button key={i} aria-pressed={picked.includes(i)} className={changes[i]!==undefined?"changed":""}
            onClick={()=>pick(picked.includes(i)?picked.filter(id=>id!==i):[...picked,i])}>
            {i+1}<small>{date}</small>
          </button>)}
        </div>
        {editor}
      </>}
      {editing && inline && <p className="kicker">{t("عدّل أي مبلغ في الجدول","Edit any amount below")}</p>}
      <section>
        {rows.map(({i,date,value})=><div className={`entry ${changes[i]!==undefined?"changed":""}`} key={i}>
          <span>{i+1}</span><b>{date}</b>
          {editing && inline ? <input aria-label={date} inputMode="decimal" value={changes[i]??base} onFocus={e=>e.target.select()} onChange={e=>apply([i],e.target.value)}/> :
            <span>{value?money(value):"—"}</span>}
          {editing && changes[i]!==undefined && <button aria-label={`${t("رجّع القسط","Reset")} ${date}`} onClick={()=>apply([i],base)}>↶</button>}
        </div>)}
      </section>
      {editing && !valid && <p>{t("كل دفعة لازم تكون أكبر من صفر","Enter a positive amount for every payment")}</p>}
      {editing && variant!=="B" && amount && <p>{t("طبّق المبلغ أو امسحه قبل المراجعة","Apply or clear the amount before review")}</p>}
      <div className="actions">
        {!editing && <button className="ink" onClick={()=>move("edit")}>{t("تعديل","Edit")}</button>}
        {stage!=="saved" && <button className="pay" disabled={!valid || (variant!=="B" && !!amount)} onClick={()=>move(editing?"review":"saved")}>
          {editing?t("راجع الجدول","Review schedule"):t("احفظ في التجربة","Save in demo")} · {valid?money(total):"—"}
        </button>}
      </div>
    </>}
    <PrototypeSwitcher labels={[t("D · اختصارات وجدول","D · A + B"),t("A · استثناءات","A · Exceptions"),t("B · جدول","B · Ledger"),t("C · تحديد","C · Select")]}/>
  </main>;
}
