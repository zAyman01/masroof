import { describe, expect, it } from "vitest";
import { safeUrl, safeWindowUrl } from "./safe-url";

describe("safeUrl", () => {
  it("allows ordinary http and https links", () => {
    expect(safeUrl("https://masroof.app/ledger")).toBe("https://masroof.app/ledger");
    expect(safeUrl("http://127.0.0.1:3001/api/evidence")).toBe("http://127.0.0.1:3001/api/evidence");
    expect(safeUrl("https://t.me/MasroofBot?start=abc")).toBe("https://t.me/MasroofBot?start=abc");
  });

  it("allows site-relative paths", () => {
    expect(safeUrl("/ledger")).toBe("/ledger");
    expect(safeUrl("/ledger#txn-12")).toBe("/ledger#txn-12");
  });

  it("drops a javascript: url", () => {
    expect(safeUrl("javascript:alert(document.cookie)")).toBeUndefined();
    expect(safeUrl("JavaScript:alert(1)")).toBeUndefined();
    expect(safeUrl("  javascript:alert(1)  ")).toBeUndefined();
  });

  it("drops other dangerous schemes", () => {
    expect(safeUrl("data:text/html;base64,PHNjcmlwdD4=")).toBeUndefined();
    expect(safeUrl("vbscript:msgbox(1)")).toBeUndefined();
    expect(safeUrl("file:///etc/passwd")).toBeUndefined();
  });

  it("drops a protocol-relative url, which is not a path", () => {
    expect(safeUrl("//evil.example/x")).toBeUndefined();
  });

  it("drops empty and missing values", () => {
    expect(safeUrl("")).toBeUndefined();
    expect(safeUrl("   ")).toBeUndefined();
    expect(safeUrl(null)).toBeUndefined();
    expect(safeUrl(undefined)).toBeUndefined();
  });

  it("allows blob and data only for image sources", () => {
    expect(safeUrl("blob:https://masroof.app/abc", { image: true })).toBe("blob:https://masroof.app/abc");
    expect(safeUrl("data:image/png;base64,iVBOR", { image: true })).toBe("data:image/png;base64,iVBOR");
    expect(safeUrl("blob:https://masroof.app/abc")).toBeUndefined();
  });

  it("applies the same rule to a window URL", () => {
    expect(safeWindowUrl("https://t.me/MasroofBot")).toBe("https://t.me/MasroofBot");
    expect(safeWindowUrl("javascript:alert(1)")).toBeUndefined();
  });
});
