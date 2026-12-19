"use client";

// Throwaway copy review: ?variant=A labels, B everyday questions, C labels with examples.
import { useState } from "react";
import { PrototypeSwitcher } from "@/components/PrototypeSwitcher";

export function Terms({variant,ar,toggle}:{variant:string;ar:boolean;toggle:()=>void}) {
  const [kind, choose] = useState(0);
  const [repeat, setRepeat] = useState(false);
  const hybrid = variant==="D";
  const compact = hybrid && repeat;
  const [action, setAction] = useState("");
  function confirm(value:string) {
    setAction(value);
    window.scrollTo(0,0);
  }
  const [net, withhold] = useState(false);
  const t = (a:string,e:string)=>ar?a:e;
  const short = variant==="A";
  const chat = variant==="B";
  const money = (v:number)=><bdi dir={ar?"rtl":"ltr"}><bdi dir="ltr">{v.toLocaleString("en-US")}</bdi> {t("ج.م","EGP")}</bdi>;
  const date = <bdi>{t("12 أبريل 2027","12 Apr 2027")}</bdi>;
  const options = [
    [t("قسط","Installment"),t("اشتريت حاجة بالتقسيط؟","Bought something in installments?"),t("موبايل بتسدّده على 6 شهور","A phone paid off over 6 months")],
    [t("دين عليّا","Money I owe"),t("استلفت من حد؟","Borrowed from someone?"),t("سلفة من منى من غير ميعاد ثابت","Money borrowed from Mona, no fixed dates")],
    [short||compact?t("جمعية","Gam’eya"):t("جمعية","Gam’eya · Savings circle"),t("داخل جمعية؟","Joined a savings circle?"),t("كل واحد بيدفع كل شهر، وكل شهر واحد بيقبض المبلغ كله بالدور.","Everyone contributes monthly. Each month one member takes the whole pot, in turn.")],
    [t("فاتورة متكررة","Recurring bill"),t("بتدفعها كل شهر؟","Ongoing household bill?"),t("زي فاتورة النت، طول ما الخدمة شغالة","An internet bill for as long as you use the service")],
  ];
  const circle=kind===2, debt=kind===1;
  const incoming=action==="receive";
  const due=circle?2000:debt?500:750;
  const left=circle?8000:debt?2500:2250;
  const title=[t("الموبايل","Phone"),t("سلفة من منى","Borrowed from Mona"),t("جمعية الشغل","Work Gam’eya"),t("فاتورة النت","Internet bill")][kind];
  const pay=short?t("سجّل دفعة","Record payment"):chat?t("دفعت كام؟","How much did you pay?"):
    circle?t("سجّل دفع الاشتراك","Record contribution"):debt?t("سجّل سداد الدين","Record repayment"):t("سجّل دفع القسط","Record installment payment");
  const receive=short?t("القبض","Payout"):chat?t("قبضت الجمعية؟","Got your payout?"):t("سجّل قبض الجمعية","Record payout received");
  return <main id="main" className="daftar-demo ruled terms" dir={ar?"rtl":"ltr"} lang={ar?"ar":"en"}>
    <header className="page-head">
      <div className="line"><span className="kicker">{t("مثال للتجربة","Example only")}</span><button onClick={toggle}>{ar?"English":"عربي"}</button></div>
      <h1 className="page-title">{action?t("تأكيد التسجيل","Confirm entry"):chat?t("عايز تسجّل إيه؟","What are you tracking?"):t("أقساط وجمعيات","Installments & Gam’eya")}</h1>
    </header>
    {!action ? <>
      {hybrid && <button className="show-marks" onClick={()=>setRepeat(!repeat)}>
        {repeat?t("اعرض الأمثلة","Show examples"):t("اختصر المرة الجاية","Preview repeat visit")}
      </button>}
      <section className={short||compact?"compact":""}>
        {options.map(([name,question,example],i)=><button key={i} aria-pressed={kind===i} onClick={()=>{
          choose(i);
          requestAnimationFrame(()=>document.querySelector(".terms article")?.scrollIntoView({block:"center"}));
        }}>
          <b>{chat?question:name}</b>
          {(variant==="C" || (hybrid&&!compact)) && <small>{example}</small>}
        </button>)}
      </section>
      <article>
        <h2>{title}</h2>
        {chat && <p>{options[kind][2]}</p>}
        {kind===3?<p>{t("سجّلها في وسائل الصرف ← المصاريف الثابتة. مفيش آخر قسط.","Use Spending Channels → Fixed costs. There’s no final installment.")}</p>:<>
          {kind===0 && <>
            <div className="line">{short?t("مقدم","Down payment"):chat?t("دفعت كام مقدّم؟","How much did you pay upfront?"):t("المقدّم وقت الشراء","Down payment at purchase")}<b>{money(1500)}</b></div>
            {!short && !compact && <small>{t("المقدّم غير أول قسط.","The down payment is separate from the first installment.")}</small>}
          </>}
          {circle && <>
            {(short||compact) && <details><summary>{t("يعني إيه جمعية؟","What’s a Gam’eya?")}</summary>{options[2][2]}</details>}
            <div className="line">{short?t("دوري","My turn"):chat?t("هقبض إمتى؟","When do I get paid out?"):t("دوري في القبض","My payout date")}<b>{date}</b></div>
            <div className="line">{t("المبلغ المتوقع قبل الخصم","Expected gross payout")}<b>{money(20000)}</b></div>
          </>}
          <div className="line">{compact?t("فاضل عليّا","Left to pay"):short?t("المتبقي","Remaining"):chat?t("فاضل كام؟","How much is left?"):circle?t("فاضل عليّا في الجمعية","Contributions left to pay"):debt?t("فاضل عليّا لمنى","Still owed to Mona"):t("فاضل عليّا في الأقساط","Left to pay in installments")}<strong>{money(left)}</strong></div>
          {debt?<p>{t("مفيش ميعاد متفق عليه","No agreed due date")}</p>:<>
            <p>{circle?t("فاضل 4 اشتراكات من 10","4 of 10 contributions left"):t("فاضل 3 أقساط من 6","3 of 6 installments left")}</p>
            <div className="line">{circle?t("الاشتراك الجاي","Next contribution"):t("القسط الجاي","Next installment")}<b>{money(due)}</b></div>
            <p>{date}</p>
          </>}
          <button className="pay" onClick={()=>confirm("pay")}>{pay}</button>
          {circle && <button className="receipt" onClick={()=>{withhold(false);confirm("receive")}}>{receive}</button>}
        </>}
      </article>
    </>:<article>
      <h2>{title}</h2><p>{date}</p>
      {incoming && <button className="receipt" aria-pressed={net} onClick={()=>withhold(!net)}>{net?"☑ ":"☐ "}{t("خصموا اشتراكي من القبض","My contribution was withheld")}</button>}
      <p>{short ? (incoming?t("قبض","Received"):t("دفع","Paid")) :
        chat ? (incoming?t("قبضت كام في إيدك؟","How much did you actually receive?"):t("دفعت كام؟","How much did you pay?")) :
        incoming?t("اللي قبضته فعلاً من الجمعية","Payout actually received"):circle?t("الاشتراك اللي دفعته","Contribution paid"):debt?t("اللي رجّعته لمنى","Repaid to Mona"):t("اللي دفعته من القسط","Installment paid")}</p>
      <strong>{money(incoming?(net?18000:20000):due)}</strong>
      {incoming && net && <p>{t("اتخصم اشتراك أبريل","April contribution withheld")} · {money(2000)}. {t("مش هنسجّله تاني.","It won’t be charged again.")}</p>}
      {circle && <p>{incoming&&!net?t("لسه عليك اشتراك أبريل. فاضل 4 اشتراكات.","April is still due. 4 contributions left."):t("اشتراك أبريل اتسدّد. فاضل 3 اشتراكات.","April is covered. 3 contributions left.")}</p>}
      <div className="line">{t("هيفضل عليّا","Left to pay after this")}<b>{money(left-(incoming&&!net?0:due))}</b></div>
      <p>{t("مثال بس، مفيش حركة هتتسجّل.","Preview only. No transaction will be recorded.")}</p>
      <button className="pay" onClick={()=>confirm("")}>{t("رجوع للمثال","Back to example")}</button>
    </article>}
    <PrototypeSwitcher labels={[t("A · مختصر","A · Short"),t("B · أسئلة","B · Questions"),t("C · أمثلة","C · Examples"),t("D · أول مرة وتكرار","D · First / repeat")]}/>
  </main>;
}
