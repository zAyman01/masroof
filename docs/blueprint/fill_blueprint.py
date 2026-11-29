"""Fill the hackathon "Day 1 Blueprint" team sheet with Masroof's answers.

Usage:  python fill_blueprint.py <blank-template.pdf> <output.pdf>
Needs:  pip install pypdf reportlab

Coordinates were measured from the official 2-page template (A4, 595.92 x 842.88 pt)
and are given as distance from the TOP of the page. Edit CONTENT and re-run.
"""
import io
import sys

from pypdf import PdfReader, PdfWriter
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

PAGE_H = 842.88
PITCH = 22.5  # distance between the template's ruled lines
INK = (0.10, 0.12, 0.20)
FONT = "Helvetica"
try:  # Arial looks closer to the template's sans; fall back silently.
    pdfmetrics.registerFont(TTFont("Arial", "C:/Windows/Fonts/arial.ttf"))
    FONT = "Arial"
except Exception:
    pass

TEAM_NAME = ""  # [TO FILL]
TEAM_NO = ""  # [TO FILL]

# ---------------------------------------------------------------- content
P1 = {
    "business_name": "Masroof (Arabic for \"daily spending money\")",
    "domain": "Personal finance (FinTech)",
    "value_prop": (
        "We help salaried employees in Egypt to know what they can safely spend each day "
        "and fix their spending habits by logging expenses with their voice and getting an "
        "AI partner that spots patterns in their fixed bills and daily spending and suggests "
        "what to change, with every number calculated by code from their own records."
    ),
    "persona": "Karim, 29, salaried office employee in Cairo, paid monthly",
    "need": "Log spending in seconds, know what is safe to spend today, understand why money "
            "runs short, and reach a savings goal.",
    "frustration": "Typing every expense is tedious so he quits; he can't see bills creeping up "
                   "or where daily money goes; nothing tells him what he can spend today.",
    "problem": (
        "Karim (a salaried employee in Egypt) struggles to know what he can safely spend and why "
        "he runs short before payday because tracking by hand is tedious and nothing turns his "
        "bills and daily spending into patterns he can act on, while prices keep rising."
    ),
    "must": (
        "As a salaried employee, I want to:\n"
        "1. Log expenses by voice or form so logging takes seconds (AI)\n"
        "2. See fixed vs variable spending so I know where my salary goes\n"
        "3. Know what's safe to spend today and if I can afford a buy (AI)\n"
        "4. Set a savings goal and get a monthly plan (AI)\n"
        "5. Get AI pattern alerts on bills and spending, with suggestions (AI)"
    ),
    "should": (
        "- Attach a receipt photo to a record as evidence\n"
        "- Arabic / English toggle\n"
        "- Edit and undo history\n"
        "- CSV export\n"
        "- Track progress on accepted suggestions"
    ),
    "could": (
        "- What-if scenarios by voice\n"
        "- Spending spike alerts\n"
        "- Spoken replies\n"
        "- \"Show me the receipt for...\" recall"
    ),
    "wont": (
        "- Bank / InstaPay integration\n"
        "- OCR of receipts\n"
        "- WhatsApp / Telegram bot\n"
        "- Paying bills\n"
        "- Disputes or claims\n"
        "- Investment, tax or legal advice"
    ),
}

P2 = {
    "steps": [
        ("Karim opens Masroof, picks Arabic, and enters his salary, pay day and fixed costs "
         "(rent, bills, subscriptions).", False),
        ("He says in Egyptian Arabic \"I spent 250 on fuel then 120 at the supermarket\" and "
         "the AI turns it into two categorized records.", True),
        ("He reviews the confirm card (low-confidence fields are flagged), fixes anything wrong "
         "and saves. Nothing is saved without his OK.", True),
        ("The dashboard shows fixed vs variable costs and \"safe to spend today\", with the "
         "AI explaining how it was calculated.", True),
        ("He asks \"Can I afford a 3,000 EGP phone?\" and sets \"Save 20,000 EGP by June\"; "
         "he gets the numbers, two options and a monthly plan.", True),
        ("Insights shows patterns (\"electricity rose 3 months in a row\", \"41% spent in week 1\"). "
         "He accepts a suggestion and it becomes a target.", True),
    ],
    "pages": [
        "Setup: language, salary, pay day, fixed costs",
        "Add: voice, text or form + confirm card (Must 1)",
        "Dashboard: safe to spend, fixed vs variable (Must 2, 3)",
        "Goals: savings goals and monthly plan (Must 4)",
        "AI chat: questions and \"can I afford it?\" (Must 3)",
        "Insights: Pattern Coach findings, targets (Must 5)",
    ],
    "role": "A personal finance partner that logs, analyzes and explains the user's own money "
            "and spots spending patterns.",
    "users": "Salaried employees, each talking only about their own account.",
    "knowledge": "Only the user's own income, expenses, categories, goals and findings. "
                 "No outside data; all numbers come from calculation tools.",
    "can_do": "Turn speech/text into records to confirm; call tools for safe-to-spend, "
              "affordability, goal plans and patterns; explain in Arabic or English citing records.",
    "must_not": "Invent numbers, save unconfirmed, give investment/tax/legal advice, push products, "
                "cut essentials, reveal others' data.",
    "handoff": "Low-confidence parse or disputed record: shows a correction card. Investment, tax "
               "or legal questions: refers to a qualified professional.",
    "questions": [
        "How much did I spend on food this month compared with last month?",
        "I spent 250 on fuel and 120 at the supermarket. (spoken; expect two records to confirm)",
        "Can I afford a 3,000 EGP phone this month?",
        "Why am I always short at the end of the month? (expect patterns with evidence)",
        "Which stocks should I buy with my savings? (agent must refuse)",
    ],
    "website_other": "Other: custom web app (Next.js) on GitHub",
    "agent_other": "Other: custom tool-calling agent (Gemini)",
}


# ---------------------------------------------------------------- layout engine
def wrap(text, font, size, width):
    rows = []
    for para in text.split("\n"):
        line = ""
        for word in para.split():
            trial = f"{line} {word}".strip()
            if pdfmetrics.stringWidth(trial, font, size) <= width:
                line = trial
            else:
                if line:
                    rows.append(line)
                line = word
        rows.append(line)
    return rows


def ruled_baselines(lines, top_limit, bottom_limit, size, leading):
    """Baselines aligned to the ruled lines, spaced by `leading`, never crossing a line."""
    anchor = lines[-1] - 2
    out = []
    n = -40
    while True:
        b = anchor + n * leading
        n += 1
        if b > bottom_limit:
            break
        top = b - 0.75 * size
        if top < top_limit:
            continue
        if any(top - 0.5 < ln < b + 0.2 * size for ln in lines):
            continue
        out.append(b)
    return out


def free_baselines(top_limit, bottom_limit, size, leading):
    out, b = [], top_limit + 0.8 * size
    while b <= bottom_limit:
        out.append(b)
        b += leading
    return out


def fill(c, text, x0, x1, top_limit, bottom_limit, lines=None, max_size=8.5, min_size=4.5):
    width = x1 - x0
    size = max_size
    while size >= min_size:
        if lines:
            leadings = [PITCH / k for k in (1, 2, 3, 4) if PITCH / k >= 1.12 * size]
        else:
            leadings = [1.25 * size]
        for leading in leadings:
            base = (ruled_baselines(lines, top_limit, bottom_limit, size, leading) if lines
                    else free_baselines(top_limit, bottom_limit, size, leading))
            rows = wrap(text, FONT, size, width)
            if len(rows) <= len(base):
                c.setFont(FONT, size)
                for row, b in zip(rows, base):
                    c.drawString(x0, PAGE_H - b, row)
                return
        size -= 0.25
    raise ValueError(f"Text does not fit: {text[:60]!r}")


def tick(c, x0, top):
    """Check mark inside a 7.5 pt template checkbox whose top-left is (x0, top)."""
    c.setLineWidth(1.3)
    p = c.beginPath()
    p.moveTo(x0 + 1.5, PAGE_H - (top + 4.0))
    p.lineTo(x0 + 3.2, PAGE_H - (top + 6.0))
    p.lineTo(x0 + 6.3, PAGE_H - (top + 1.4))
    c.drawPath(p, stroke=1, fill=0)


# ---------------------------------------------------------------- pages
def page1(c):
    if TEAM_NAME:
        fill(c, TEAM_NAME, 357, 494, 116, 132, max_size=10)
    if TEAM_NO:
        fill(c, TEAM_NO, 513, 560, 116, 132, max_size=10)
    fill(c, P1["business_name"], 38.2, 286.5, 183, 207, lines=[204.7], max_size=9.5)
    fill(c, P1["domain"], 309, 557.2, 183, 207, lines=[204.7], max_size=9.5)
    fill(c, P1["value_prop"], 38.2, 557.2, 229, 276, lines=[250.5, 273.0])
    fill(c, P1["persona"], 38.2, 196.5, 326, 373, lines=[347.2, 369.7], max_size=7.5)
    fill(c, P1["need"], 219, 376.5, 326, 373, lines=[347.2, 369.7], max_size=7.5)
    fill(c, P1["frustration"], 399, 557.2, 326, 373, lines=[347.2, 369.7], max_size=7.5)
    fill(c, P1["problem"], 38.2, 557.2, 394, 441, lines=[415.5, 438.0])
    fill(c, P1["must"], 38.2, 150.7, 500, 623, lines=[522, 544.5, 567, 589.5, 612])
    for key, x0, x1 in (("should", 173.2, 286.5), ("could", 309, 421.5), ("wont", 444, 557.2)):
        fill(c, P1[key], x0, x1, 491, 623, lines=[512.2, 534.7, 557.2])


def page2(c):
    boxes = [(36.7, 197.5, 60, 121, 37.1, 124.1), (217.2, 377.5, 60, 121, 217.9, 124.1),
             (397.6, 558, 60, 121, 397.9, 124.1), (36.7, 197.5, 156, 217, 37.1, 220.1),
             (217.2, 377.5, 156, 217, 217.9, 220.1), (397.6, 558, 156, 217, 397.9, 220.1)]
    for (text, ai), (x0, x1, t, b, cx, ct) in zip(P2["steps"], boxes):
        fill(c, text, x0, x1, t, b, max_size=8)
        if ai:
            tick(c, cx, ct)

    page_rows = [(75, 288.7, 291.7), (75, 288.7, 314.2), (75, 288.7, 336.7)]
    for i, text in enumerate(P2["pages"]):
        x0, x1, line = page_rows[i % 3]
        if i >= 3:
            x0, x1 = 343.5, 557.2
        fill(c, text, x0, x1, line - 17.3, line - 8.5, max_size=8.5)  # on the label's row

    two_col = [("role", 38.2, 286.5, 386, 409.5), ("users", 309, 557.2, 386, 409.5),
               ("knowledge", 38.2, 286.5, 433.5, 456.7), ("can_do", 309, 557.2, 433.5, 456.7),
               ("must_not", 38.2, 286.5, 481, 504.0), ("handoff", 309, 557.2, 481, 504.0)]
    for key, x0, x1, t, line in two_col:
        fill(c, P2[key], x0, x1, t, line + 4, lines=[line], max_size=7.5)

    for i, q in enumerate(P2["questions"]):
        line = 549.7 + i * PITCH
        fill(c, q, 50, 557.2, line - 17.3, line - 8.5, max_size=8.5)  # on the number's row

    tick(c, 93.4, 694.9)  # Planning: Claude
    fill(c, P2["website_other"], 219.4, 382, 703.5, 710.5, max_size=6.5)
    fill(c, P2["agent_other"], 399.4, 562, 703.5, 710.5, max_size=6.5)


def main(template, output):
    writer = PdfWriter(clone_from=template)
    for i, page in enumerate(writer.pages):
        buf = io.BytesIO()
        c = canvas.Canvas(buf, pagesize=(float(page.mediabox.width), float(page.mediabox.height)))
        c.setFillColorRGB(*INK)
        c.setStrokeColorRGB(*INK)
        (page1 if i == 0 else page2)(c)
        c.save()
        buf.seek(0)
        page.merge_page(PdfReader(buf).pages[0])
    with open(output, "wb") as f:
        writer.write(f)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
