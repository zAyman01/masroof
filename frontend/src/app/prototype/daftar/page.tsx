"use client";

// Throwaway mobile review: handwritten progress cards, with sample payments only.
import { Suspense, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Terms } from "./Terms";
import Link from "next/link";
import { CarFront, Check, HandCoins, PencilLine, Smartphone, UsersRound } from "lucide-react";
import "./prototype.css";

const icons = [Smartphone, UsersRound, CarFront, HandCoins];

function PaymentMarks({ total, left, ar }: { total: number; left: number; ar: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const paid = total - left;
  const long = total > 10;
  const count = expanded ? total : Math.min(total, 10);
  // Keep four recent checks in view, filling the row at either end of a plan.
  const start = Math.max(0, Math.min(paid - 4, total - count));
  return <>
    <div className={`marks ${long ? "numbered" : ""}`} aria-hidden="true">
      {Array.from({length:count}, (_,offset) => {
        const index = start + offset;
        return <span key={index} className={long && index === paid ? "upcoming" : ""}>
          {index < paid && <Check strokeWidth={3} size={18}/>}
          {long && <small>{index + 1}</small>}
        </span>;
      })}
    </div>
    {long && <button className="show-marks" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>
      {expanded ? (ar ? "عرض مختصر" : "Show fewer") : (ar ? `عرض الـ ${total} دفعة` : `Show all ${total} payments`)}
    </button>}
  </>;
}

export default function Page() {
  return <Suspense><Daftar /></Suspense>;
}

function Daftar() {
  const params = useSearchParams();
  const [ar, language] = useState(true);
  const [empty, blank] = useState(false);
  const [selected, select] = useState(0);
  const [paid, update] = useState([0,0,0,0]);
  const [editing, edit] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  if(params.has("variant")) return <Terms variant={params.get("variant")!} ar={ar} toggle={()=>language(!ar)}/>;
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
  const thisCycle = plans.filter(p=>p.day && !p.month && p.left);
  const total = empty ? 0 : thisCycle.reduce((n,p)=>n+p.due,0);
  const upcoming = thisCycle[0];
  const groups = [
    {name:t("الأقساط","Installments"), ids:[0,2]},
    {name:t("الجمعيات","Gam’eya"), ids:[1]},
    {name:t("الديون","Debts"), ids:[3]},
  ];
  const target = plans[editing];
  const title = t("أقساط وجمعيات","Installments & Gam’eya");
  const payday = t("قبل مرتب 25 يناير","Before payday · 25 Jan");
  const remaining = t("باقي","Remaining");
  type Plan = typeof target;
  function pay(p: Plan) {
    return p.left ? <button className="pay" aria-label={`${t("سجّل دفعة","Record payment")} · ${p.name}`} onClick={()=>{
      edit(p.i);
      dialog.current?.showModal();
    }}><PencilLine size={17}/>{t("سجّل دفعة","Record payment")}</button> : null;
  }
  function next(p: Plan) {
    if (!p.left) return t("خلصت","Settled");
    return p.day ? <>{date(p.day,p.month)} · {money(p.due)}</> : t("مفيش ميعاد محدد","No agreed date");
  }
  function finish(p: Plan) {
    return p.day && p.left ? <>{ar ? `باقي ${p.left} من ${p.total}` : `${p.left} of ${p.total} left`} · <span className="whitespace-nowrap">{t("آخر دفعة","Last")} {date(p.day,p.month+p.left-1)}</span></> : null;
  }
  return <main id="main" className="daftar-demo ruled" dir={t("rtl","ltr")} lang={t("ar","en")}>
    <header className="page-head">
      <div className="line">
        <span className="kicker">{t("دفتر يناير 2027","January 2027")}</span>
        <button onClick={()=>language(!ar)}>{t("English","عربي")}</button>
      </div>
      <h1 className="page-title">{title}</h1>
    </header>
    {empty ? <h2>{t("لسه مفيش أقساط أو جمعيات","No plans or circles yet")}</h2> : <>
      <section className="summary" aria-live="polite">
        <div>
          <p>{payday}</p>
          <strong>{money(total)}</strong>
        </div>
        {upcoming ? <button className="memo" aria-haspopup="dialog" onClick={()=>{
          select(groups.findIndex(g=>g.ids.includes(upcoming.i)));
          edit(upcoming.i);
          dialog.current?.showModal();
        }}>
          <span className="tape" aria-hidden="true"/>
          <small>{t("أقرب دفعة","Next up")}</small>
          <b>{upcoming.name}</b>
          <span>{upcoming.day} {t("يناير","Jan")} · {money(upcoming.due)}</span>
        </button> : <span className="stamp">{t("مفيش دفعات قبل المرتب","Nothing due before payday")}</span>}
      </section>
      <nav aria-label={title}>
        {groups.map((group,i)=><button key={i} aria-pressed={i===selected} onClick={()=>select(i)}>
          {group.name}
          {selected===i && <svg aria-hidden="true" viewBox="0 0 100 10" preserveAspectRatio="none">
            <path d="M2 7Q41 -1 98 4Q63 4 21 9" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"/>
          </svg>}
        </button>)}
      </nav>
      {selected===0 && <Link className="kicker inline-flex min-h-11 items-center" href={`/prototype/daftar/schedule?lang=${ar?"ar":"en"}`}>{t("+ جدول أقساط جديد","+ New schedule")}</Link>}
      {groups[selected].ids.map(id=>{
        const p=plans[id];
        const Icon=icons[id];
        return <article key={id}>
          <div className="line">
            <h2><Icon size={23} strokeWidth={1.7}/>{p.name}</h2>
            <div className="balance">{remaining} <b>{money(p.balance)}</b></div>
          </div>
          {selected!==0 && <span className="annotation">{p.kind}</span>}
          {!!p.day && p.left>0 && <>
            <PaymentMarks total={p.total} left={p.left} ar={ar}/>
            <p>{finish(p)}</p>
          </>}
          <div className="line due">
            {p.left ? <div>{p.day ? <>{date(p.day,p.month)}<b>{money(p.due)}</b></> : next(p)}</div> :
              <span className="stamp">{next(p)}</span>}
            {pay(p)}
          </div>
        </article>;
      })}
    </>}
    <footer className="line">
      <small>{t("بيانات تجريبية","Sample data")}</small>
      <button onClick={()=>blank(!empty)}>{empty?t("اعرض الأمثلة","Show samples"):t("دفتر فاضي","Empty page")}</button>
      {paid.some(Boolean) && !empty && <button onClick={()=>update([0,0,0,0])}>{t("صفّر الدفعات","Reset payments")}</button>}
    </footer>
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
  </main>;
}
