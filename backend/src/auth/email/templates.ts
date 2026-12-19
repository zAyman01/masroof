export type EmailLang = "ar" | "en";

export type AuthEmailKind = "verify_email" | "reset_password";

export type BuiltAuthEmail = {
  subject: string;
  html: string;
  text: string;
};

export type BuildAuthEmailInput = {
  kind: AuthEmailKind;
  lang?: string | null;
  /** The full link the button opens (our `/auth/confirm` page with `token_hash` + `type`). */
  url: string;
  /** Origin used for the logo, footer link and brand copy (defaults to production). */
  origin?: string;
};

export const DEFAULT_PRODUCT_ORIGIN = "https://masroof-ai.com";
export const SUPPORT_ADDRESS = "support@masroof-ai.com";

/** Arabic is the default; English only when the cookie explicitly says `en`. */
export function normalizeEmailLang(raw: string | null | undefined): EmailLang {
  return raw?.trim().toLowerCase() === "en" ? "en" : "ar";
}

type Copy = {
  subject: string;
  preheader: string;
  kicker: string;
  heading: string;
  body: string;
  button: string;
  expiry: string;
  fallback: string;
  footer: string;
  support: string;
};

const COPY: Record<AuthEmailKind, Record<EmailLang, Copy>> = {
  verify_email: {
    ar: {
      subject: "أكّد بريدك الإلكتروني في مصروف",
      preheader: "خطوة واحدة وتفتح دفترك.",
      kicker: "تأكيد البريد الإلكتروني",
      heading: "أهلاً بك في مصروف",
      body: "اضغط على الزر اللي تحت عشان تأكّد بريدك الإلكتروني وتفعّل حسابك.",
      button: "تأكيد البريد الإلكتروني",
      expiry: "الرابط صالح لمدة ٢٤ ساعة، ويشتغل مرة واحدة بس.",
      fallback: "لو الزر مش شغال، انسخ الرابط ده وحطه في المتصفح:",
      footer:
        "وصلك الإيميل ده لأن حد أنشأ حساب في مصروف بالبريد ده. لو مش إنت، تجاهل الرسالة.",
      support: `لأي مساعدة، ردّ على الإيميل ده أو راسلنا على ${SUPPORT_ADDRESS}`,
    },
    en: {
      subject: "Confirm your email for Masroof",
      preheader: "One tap and your ledger is open.",
      kicker: "Email confirmation",
      heading: "Welcome to Masroof",
      body: "Tap the button below to confirm your email address and activate your account.",
      button: "Confirm email",
      expiry: "This link is valid for 24 hours and works once.",
      fallback: "If the button doesn't work, copy this link into your browser:",
      footer:
        "You received this email because someone created a Masroof account with this address. If that wasn't you, you can ignore it.",
      support: `Need help? Reply to this email or write to ${SUPPORT_ADDRESS}`,
    },
  },
  reset_password: {
    ar: {
      subject: "إعادة تعيين كلمة السر في مصروف",
      preheader: "رابط جديد لاختيار كلمة سر.",
      kicker: "استعادة كلمة السر",
      heading: "إعادة تعيين كلمة السر",
      body: "وصلنا طلب لإعادة تعيين كلمة السر لحسابك في مصروف. اضغط على الزر اللي تحت عشان تختار كلمة سر جديدة.",
      button: "اختيار كلمة سر جديدة",
      expiry: "الرابط صالح لمدة ٣٠ دقيقة، ويشتغل مرة واحدة بس.",
      fallback: "لو الزر مش شغال، انسخ الرابط ده وحطه في المتصفح:",
      footer:
        "وصلك الإيميل ده لأن حد طلب إعادة تعيين كلمة السر. لو مش إنت، تجاهل الرسالة وكلمة السر هتفضل زي ما هي.",
      support: `لأي مساعدة، ردّ على الإيميل ده أو راسلنا على ${SUPPORT_ADDRESS}`,
    },
    en: {
      subject: "Reset your Masroof password",
      preheader: "A fresh link to choose a new password.",
      kicker: "Password recovery",
      heading: "Reset your password",
      body: "We received a request to reset the password for your Masroof account. Tap the button below to choose a new password.",
      button: "Choose a new password",
      expiry: "This link is valid for 30 minutes and works once.",
      fallback: "If the button doesn't work, copy this link into your browser:",
      footer:
        "You received this email because someone requested a password reset. If that wasn't you, ignore it and your password will stay the same.",
      support: `Need help? Reply to this email or write to ${SUPPORT_ADDRESS}`,
    },
  },
};

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function normalizeOrigin(origin: string | undefined): string {
  const raw = origin?.trim() || DEFAULT_PRODUCT_ORIGIN;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") return parsed.origin;
  } catch {
    // fall through to production origin
  }
  return DEFAULT_PRODUCT_ORIGIN;
}

const FONT_STACK = "Alexandria,'Segoe UI',Tahoma,Arial,sans-serif";

export function buildAuthEmail(input: BuildAuthEmailInput): BuiltAuthEmail {
  const lang = normalizeEmailLang(input.lang);
  const dir = lang === "ar" ? "rtl" : "ltr";
  const start = lang === "ar" ? "right" : "left";
  const origin = normalizeOrigin(input.origin);
  const copy = COPY[input.kind][lang];
  const safeUrl = escapeHtml(input.url);
  const logoUrl = `${origin}/brand/mark-day-160.png`;
  const wordmark = lang === "ar" ? "مصروف" : "Masroof";
  // The Arabic wordmark is followed by the Latin name; the English one already is it.
  const wordmarkSuffix =
    lang === "ar" ? `<span style="color:#737985;font-weight:400;font-size:15px;"> — Masroof</span>` : "";
  const brandAlt = "Masroof — مصروف";

  const html = `<!DOCTYPE html>
<html lang="${lang}" dir="${dir}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light">
  <meta name="supported-color-schemes" content="light">
  <title>${escapeHtml(copy.subject)}</title>
  <style>
    @import url('https://fonts.googleapis.com/css2?family=Alexandria:wght@400;600;700&display=swap');
    body { margin: 0; padding: 0; }
    a { color: #0d6150; }
    @media (max-width: 600px) {
      .container { width: 100% !important; }
      .px { padding-left: 20px !important; padding-right: 20px !important; }
      .heading { font-size: 24px !important; }
    }
  </style>
</head>
<body dir="${dir}" style="margin:0;padding:0;background-color:#f1f0eb;color:#1d2128;font-family:${FONT_STACK};">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">${escapeHtml(copy.preheader)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f1f0eb;padding:32px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" class="container" width="560" cellpadding="0" cellspacing="0" border="0" style="width:560px;max-width:560px;background-color:#fcfbf8;border:1px solid #c6d1e1;border-radius:6px;overflow:hidden;">
          <tr>
            <td style="height:6px;line-height:6px;font-size:0;background-color:#0d6150;">&nbsp;</td>
          </tr>
          <tr>
            <td class="px" align="${start}" style="padding:24px 36px 18px 36px;border-bottom:1px solid #c6d1e1;">
              <img src="${escapeHtml(logoUrl)}" width="40" height="40" alt="${escapeHtml(brandAlt)}" style="display:inline-block;vertical-align:middle;border:0;border-radius:6px;">
              <span style="display:inline-block;vertical-align:middle;margin-${start}:12px;font-family:${FONT_STACK};font-size:20px;font-weight:700;color:#1d2128;">${wordmark}${wordmarkSuffix}</span>
            </td>
          </tr>
          <tr>
            <td class="px" align="${start}" style="padding:32px 36px 6px 36px;text-align:${start};">
              <p style="margin:0 0 10px 0;font-family:${FONT_STACK};font-size:12px;font-weight:700;letter-spacing:0.06em;color:#0d6150;">${escapeHtml(copy.kicker)}</p>
              <h1 class="heading" style="margin:0 0 16px 0;font-family:${FONT_STACK};font-size:28px;line-height:1.35;font-weight:700;color:#1d2128;">${escapeHtml(copy.heading)}</h1>
              <p style="margin:0 0 26px 0;font-family:${FONT_STACK};font-size:16px;line-height:1.8;color:#4a505b;">${escapeHtml(copy.body)}</p>
            </td>
          </tr>
          <tr>
            <td class="px" align="${start}" style="padding:0 36px 26px 36px;">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td align="center" bgcolor="#0d6150" style="border-radius:6px;background-color:#0d6150;">
                    <a href="${safeUrl}" target="_blank" style="display:inline-block;padding:14px 30px;font-family:${FONT_STACK};font-size:16px;font-weight:700;line-height:1.2;color:#fcfbf8;text-decoration:none;border-radius:6px;">${escapeHtml(copy.button)}</a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td class="px" align="${start}" style="padding:0 36px 28px 36px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td style="border-${start}:3px solid #b0353a;background-color:#f1f0eb;border-radius:6px;padding:12px 16px;font-family:${FONT_STACK};font-size:13px;line-height:1.7;color:#1d2128;">
                    ${escapeHtml(copy.expiry)}
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td class="px" align="${start}" style="padding:0 36px 32px 36px;text-align:${start};">
              <p style="margin:0 0 8px 0;font-family:${FONT_STACK};font-size:13px;line-height:1.7;color:#4a505b;">${escapeHtml(copy.fallback)}</p>
              <p style="margin:0;font-family:${FONT_STACK};font-size:13px;line-height:1.6;word-break:break-all;"><a href="${safeUrl}" target="_blank" style="color:#0d6150;text-decoration:underline;">${safeUrl}</a></p>
            </td>
          </tr>
          <tr>
            <td class="px" align="${start}" style="padding:20px 36px 24px 36px;border-top:1px solid #c6d1e1;background-color:#fcfbf8;text-align:${start};">
              <p style="margin:0 0 6px 0;font-family:${FONT_STACK};font-size:12px;line-height:1.7;color:#737985;">${escapeHtml(copy.footer)}</p>
              <p style="margin:0;font-family:${FONT_STACK};font-size:12px;line-height:1.7;color:#737985;"><a href="${escapeHtml(origin)}" target="_blank" style="color:#0d6150;text-decoration:none;font-weight:600;">${escapeHtml(origin.replace(/^https?:\/\//, ""))}</a></p>
            </td>
          </tr>
        </table>
        <p style="margin:16px 0 0 0;font-family:${FONT_STACK};font-size:11px;line-height:1.7;color:#737985;text-align:center;">${escapeHtml(copy.support)}</p>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = [
    copy.kicker,
    "",
    copy.heading,
    "",
    copy.body,
    "",
    `${copy.button}: ${input.url}`,
    "",
    copy.expiry,
    "",
    copy.fallback,
    input.url,
    "",
    copy.footer,
    copy.support,
    origin,
  ].join("\n");

  return { subject: copy.subject, html, text };
}
