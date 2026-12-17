import { describe, expect, it } from "vitest";
import { DEFAULT_EMAIL_FROM, DEFAULT_EMAIL_REPLY_TO, EmailDeliveryError, resendSender } from "./send";

describe("resendSender", () => {
  it("fails with EmailDeliveryError when RESEND_API_KEY is missing", async () => {
    const send = resendSender({});
    await expect(
      send({ to: "a@example.com", subject: "s", html: "<p>x</p>", text: "x" }),
    ).rejects.toBeInstanceOf(EmailDeliveryError);
  });

  it("defaults the from and reply-to addresses", () => {
    expect(DEFAULT_EMAIL_FROM).toBe("Masroof <no-reply@send.masroof-ai.com>");
    expect(DEFAULT_EMAIL_REPLY_TO).toBe("support@masroof-ai.com");
  });
});
