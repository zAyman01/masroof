import { describe, expect, it } from "vitest";
import { buildAuthEmail, escapeHtml, normalizeEmailLang } from "./templates";

const URL =
  "https://masroof-ai.com/auth/confirm?token_hash=abc123&type=verify_email&next=%2Fdashboard";

describe("normalizeEmailLang", () => {
  it("defaults to Arabic unless the cookie explicitly says en", () => {
    expect(normalizeEmailLang(undefined)).toBe("ar");
    expect(normalizeEmailLang(null)).toBe("ar");
    expect(normalizeEmailLang("ar")).toBe("ar");
    expect(normalizeEmailLang("fr")).toBe("ar");
    expect(normalizeEmailLang("en")).toBe("en");
    expect(normalizeEmailLang(" EN ")).toBe("en");
  });
});

describe("buildAuthEmail", () => {
  it("defaults to Arabic RTL with the branded theme", () => {
    const email = buildAuthEmail({ kind: "verify_email", url: URL });
    expect(email.subject).toBe("أكّد بريدك الإلكتروني في مصروف");
    expect(email.html).toContain('<html lang="ar" dir="rtl">');
    expect(email.html).toContain('dir="rtl"');
    expect(email.html).toContain("تأكيد البريد الإلكتروني");
    expect(email.html).toContain("٢٤ ساعة");
    // Theme tokens: paper, ink, green CTA, rule, margin, radius 6px, Alexandria, logo.
    expect(email.html).toContain("#fcfbf8");
    expect(email.html).toContain("#1d2128");
    expect(email.html).toContain("#0d6150");
    expect(email.html).toContain("#c6d1e1");
    expect(email.html).toContain("#b0353a");
    expect(email.html).toContain("border-radius:6px");
    expect(email.html).toContain("Alexandria");
    expect(email.html).toContain("https://masroof-ai.com/brand/mark-day-160.png");
    // Plain-text alternative carries the link too.
    expect(email.text).toContain(URL);
    expect(email.text).toContain("٢٤ ساعة");
  });

  it("renders English LTR when the language is en", () => {
    const email = buildAuthEmail({ kind: "verify_email", lang: "en", url: URL });
    expect(email.subject).toBe("Confirm your email for Masroof");
    expect(email.html).toContain('<html lang="en" dir="ltr">');
    expect(email.html).toContain("Confirm email");
    expect(email.html).toContain("24 hours");
    expect(email.text).toContain("24 hours");
  });

  it("builds the password reset email with the 30 minute notice in both languages", () => {
    const ar = buildAuthEmail({ kind: "reset_password", url: URL });
    expect(ar.subject).toBe("إعادة تعيين كلمة السر في مصروف");
    expect(ar.html).toContain("٣٠ دقيقة");
    expect(ar.text).toContain("٣٠ دقيقة");

    const en = buildAuthEmail({ kind: "reset_password", lang: "en", url: URL });
    expect(en.subject).toBe("Reset your Masroof password");
    expect(en.html).toContain("30 minutes");
    expect(en.text).toContain("30 minutes");
  });

  it("escapes the link in HTML attributes but keeps it intact in the text part", () => {
    const email = buildAuthEmail({
      kind: "verify_email",
      lang: "en",
      url: URL,
      origin: "https://masroof-ai.com",
    });
    expect(email.html).toContain("token_hash=abc123&amp;type=verify_email&amp;next=%2Fdashboard");
    expect(email.html).not.toContain('href="https://masroof-ai.com/auth/confirm?token_hash=abc123&type=');
    expect(email.text).toContain(URL);
  });

  it("falls back to the production origin for a bad origin value", () => {
    const email = buildAuthEmail({
      kind: "verify_email",
      lang: "en",
      url: URL,
      origin: "javascript:alert(1)",
    });
    expect(email.html).toContain("https://masroof-ai.com/brand/mark-day-160.png");
    expect(email.html).not.toContain("javascript:");
  });
});

describe("escapeHtml", () => {
  it("escapes markup-significant characters", () => {
    expect(escapeHtml(`<a href="x" title='y'>&</a>`)).toBe(
      "&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;",
    );
  });
});
