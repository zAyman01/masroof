"use client";

// Throwaway: which ?variant=A/B/C makes the next payment and finish line easiest to find?
import { Suspense, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { PrototypeSwitcher } from "@/components/PrototypeSwitcher";
import "./prototype.css";

export default function Page() {
  return <Suspense><Daftar /></Suspense>;
}

function Daftar() {
  const variant = useSearchParams().get("variant") ?? "A";
  const [ar, language] = useState(true);
  const [empty, blank] = useState(false);
  const [screen, go] = useState("plans");
  const [selected, select] = useState(0);
  const [paid, update] = useState([0,0,0,0]);
  const [editing, edit] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const t = (arabic: string, english: string) => ar ? arabic : english;
  const money = (n: number) => <bdi>{n.toLocaleString("en-US", {maximumFractionDigits:2})} {t("ج.م","EGP")}</bdi>;
  const date = (day: number, month: number) => new Date(2027,month,day)
    .toLocaleDateString(t("ar-EG-u-nu-latn","en-GB"), {day:"numeric", month:"short",year:"numeric"});
  const plans = [
    {name:t("الموبايل","Phone"), day:8, amount:750, total:6, left:3, kind:t("قسط","Installment")},
    {name:t("جمعية الشغل","Work Gam’eya"), day:12, amount:1000, total:10, left:4, kind:t("قبضت دوري","Payout received")},
    {name:t("العربية","Car"), day:18, amount:4200, total:60, left:48, kind:t("قسط","Installment")},
    {name:t("سلفة من منى","Borrowed from Mona"), day:0, amount:2500, total:1, left:1, kind:t("دين مرن","Flexible debt")},
  ].map((p,i) => {
    const balance = Math.round((p.left*p.amount-paid[i])*100)/100;
    const left = Math.ceil(balance/p.amount);
    const due = Math.round((balance - Math.max(0,left-1)*p.amount)*100)/100;
    return {...p,i,balance,left,due,month:p.left-left};
  });
  const ordered = [...plans].sort((a,b) =>
    (a.left && a.day ? a.month*31+a.day : Infinity) - (b.left && b.day ? b.month*31+b.day : Infinity));
  const thisCycle = ordered.filter(p=>p.day && !p.month && p.left);
  const total = empty ? 0 : thisCycle.reduce((n,p)=>n+p.due,0);
  const current = plans[selected];
  const target = plans[editing];
  const title = t("أقساط وجمعيات","Installments & Gam’eya");
  const payday = t("قبل مرتب 25 يناير","Before payday · 25 Jan");
  const remaining = t("باقي","Remaining");
  type Plan = typeof current;
  function pay(p: Plan) {
    return p.left ? <button className="pay" onClick={()=>{
      edit(p.i);
      dialog.current?.showModal();
    }}>{t("سجّل دفعة","Record payment")}</button> : null;
  }
  function next(p: Plan) {
    if (!p.left) return t("خلصت","Settled");
    return p.day ? <>{date(p.day,p.month)} · {money(p.due)}</> : t("مفيش ميعاد محدد","No agreed date");
  }
  function finish(p: Plan) {
    return p.day && p.left ? <>{ar ? `باقي ${p.left} من ${p.total} · آخر دفعة` : `${p.left} of ${p.total} left · Last`} {date(p.day,p.month+p.left-1)}</> : null;
  }
  function VariantA() {
    return ordered.map(p=><article key={p.i}>
      <strong>{next(p)}</strong>
      <div className="line"><div><b>{p.name}</b><p>{p.kind}</p></div>{pay(p)}</div>
      <p>{remaining} {money(p.balance)}</p><p>{finish(p)}</p>
    </article>);
  }
  function VariantB() {
    return [[0,2],[3],[1]].map((ids,i)=><section key={i}>
      <h2>{[t("الأقساط","Installments"),t("ديون مرنة","Flexible debts"),t("الجمعيات","Gam’eya")][i]}</h2>
      {ids.map(id=>{
        const p=plans[id];
        return <article key={id} className="card handwritten">
          <div className="line"><b>{p.name}</b><small>{p.kind}</small></div>
          <strong>{remaining} {money(p.balance)}</strong>
          {!!p.day && <><progress max={p.total} value={p.total-p.left}/><p>{finish(p)}</p></>}
          <div className="line"><b>{next(p)}</b>{pay(p)}</div>
        </article>;
      })}
    </section>);
  }
  function VariantC() {
    return <>
      <div className="grid grid-cols-2 gap-2 py-4">{plans.map(p=>
        <button key={p.i} aria-pressed={selected===p.i} onClick={()=>select(p.i)}>{p.name}</button>)}</div>
      <section className="text-center">
        <p>{current.kind}</p><h2>{current.name}</h2>
        <p>{t("الدفعة الجاية","Next payment")}</p>
        <strong>{next(current)}</strong>
        <article>{remaining}<strong>{money(current.balance)}</strong>{finish(current)}</article>
      </section>
      <div className="fixed inset-x-4 bottom-20 mx-auto max-w-sm [&>button]:w-full">{pay(current)}</div>
    </>;
  }
  return <main id="main" className="daftar-demo" dir={t("rtl","ltr")} lang={t("ar","en")}>
    <header className="line">
      <small>{t("تجربة · ٥ يناير ٢٠٢٧","Demo · 5 Jan 2027")}</small>
      <button onClick={()=>blank(!empty)}>{empty?t("أمثلة","Samples"):t("فاضي","Empty")}</button>
      <button onClick={()=>language(!ar)}>{t("English","عربي")}</button>
    </header>
    <nav className="line">{[t("الرئيسية","Home"),t("وسائل الصرف","Channels"),t("الدفتر","Daftar")].map((label,i)=>{
      const key=["home","fixed","plans"][i];
      return <button key={key} aria-pressed={screen===key} onClick={()=>go(key)}>{label}</button>;
    })}</nav>
    {screen==="fixed" && <><h1>{t("وسائل الصرف","Spending Channels")}</h1>
      <h2>{t("المصاريف الثابتة","Fixed Costs")}</h2>
      <article className="line">{t("الإيجار","Rent")}{money(3500)}</article>
      <article className="line">{t("النت","Internet")}{money(400)}</article>
      <button className="pay w-full" onClick={()=>go("plans")}>{title} {t("←","→")}</button></>}
    {screen==="home" && <><h1>{t("الرئيسية","Home")}</h1>
      <button className="card w-full text-start" onClick={()=>go("plans")}>
        {title} {t("←","→")}<strong>{money(total)}</strong>{payday}
        {!empty && thisCycle.length>0 && <p>{thisCycle[0].name} · {next(thisCycle[0])}</p>}
      </button></>}
    {screen==="plans" && <><h1>{title}</h1>
      {empty ? <article><h2>{t("لسه مفيش أقساط أو جمعيات","No plans or circles yet")}</h2>
        <button className="pay" onClick={()=>blank(false)}>{t("جرّب بأمثلة","Try sample plans")}</button></article> :
        <><div className="line summary">{payday}<b>{money(total)}</b></div>
          {variant==="B"? <VariantB/>:variant==="C"? <VariantC/>:<VariantA/>}</>}
    </>}
    {paid.some(Boolean) && !empty && <button onClick={()=>update([0,0,0,0])}>{t("صفّر دفعات التجربة","Reset demo payments")}</button>}
    <dialog ref={dialog} className="sheet" onClose={e=>e.currentTarget.querySelector("form")?.reset()}>
      <form onSubmit={e=>{
        e.preventDefault();
        const amount=Number(new FormData(e.currentTarget).get("amount"));
        update(paid.map((n,i)=>i===editing?n+amount:n));
        dialog.current?.close();
      }}>
        <h2>{target.name}</h2><p>{next(target)}</p>
        <label>{t("دفعت كام بالجنيه؟","Amount paid in EGP")}
          <input key={`${target.i}-${target.balance}`} name="amount" type="number" inputMode="decimal" min=".01" max={target.due} required step=".01" defaultValue={target.day?target.due:""}/>
        </label>
        <div className="line"><button type="button" onClick={()=>dialog.current?.close()}>{t("إلغاء","Cancel")}</button>
          <button className="pay">{t("تأكيد الدفعة","Confirm payment")}</button></div>
      </form>
    </dialog>
    <PrototypeSwitcher labels={[t("A · بالمواعيد","A · By date"),t("B · التقدم","B · Progress"),t("C · خطة واحدة","C · One plan")]}/>
  </main>;
}
