import { describe, expect, it, vi } from "vitest";
import { checkPasswordBreached, hibpRange, rangeResponseContainsBreach } from "./hibp";

/** SHA-1("password") = 5BAA61E4C9B93F3F0682250B6CF8331B7EE68FD8 */
const PASSWORD_PREFIX = "5BAA6";
const PASSWORD_SUFFIX = "1E4C9B93F3F0682250B6CF8331B7EE68FD8";

function mockFetch(status: number, body: string) {
  return vi.fn(async () => ({
    ok: status >= 200 && status < 300,
    status,
    text: async () => body,
  })) as unknown as typeof fetch;
}

describe("hibpRange", () => {
  it("splits the SHA-1 digest into a 5-char prefix and 35-char suffix", () => {
    expect(hibpRange("password")).toEqual({ prefix: PASSWORD_PREFIX, suffix: PASSWORD_SUFFIX });
  });
});

describe("rangeResponseContainsBreach", () => {
  it("matches the suffix case-insensitively and ignores zero counts", () => {
    const body = [
      `0000000000000000000000000000000000A:0`,
      `${PASSWORD_SUFFIX.toLowerCase()}:1048576`,
    ].join("\r\n");
    expect(rangeResponseContainsBreach(body, PASSWORD_SUFFIX)).toBe(true);
    expect(rangeResponseContainsBreach(`0000000000000000000000000000000000A:0`, PASSWORD_SUFFIX)).toBe(
      false,
    );
  });
});

describe("checkPasswordBreached", () => {
  it("queries only the 5-char prefix with Add-Padding and reports a hit", async () => {
    const fetchImpl = mockFetch(200, `${PASSWORD_SUFFIX}:1048576\r\nAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA:0`);
    const result = await checkPasswordBreached("password", { fetchImpl });
    expect(result).toBe("breached");
    const [url, init] = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(url).toBe(`https://api.pwnedpasswords.com/range/${PASSWORD_PREFIX}`);
    expect(String(url)).not.toContain(PASSWORD_SUFFIX);
    expect((init.headers as Record<string, string>)["Add-Padding"]).toBe("true");
  });

  it("reports clear when the suffix is not in the range", async () => {
    const fetchImpl = mockFetch(200, "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA:12");
    await expect(checkPasswordBreached("password", { fetchImpl })).resolves.toBe("clear");
  });

  it("reports unavailable on HTTP failure", async () => {
    const fetchImpl = mockFetch(503, "");
    await expect(checkPasswordBreached("password", { fetchImpl })).resolves.toBe("unavailable");
  });

  it("reports unavailable when the network throws", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    await expect(checkPasswordBreached("password", { fetchImpl })).resolves.toBe("unavailable");
  });

  it("treats an empty password as clear without calling the network", async () => {
    const fetchImpl = vi.fn() as unknown as typeof fetch;
    await expect(checkPasswordBreached("", { fetchImpl })).resolves.toBe("clear");
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
