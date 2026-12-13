import { describe, expect, it, vi } from "vitest";
import {
  assertSafePublicUrl,
  cleanNumeralFreeHeading,
  countWords,
  extractGutenbergHeaderHints,
  fetchSafePublicBookBuffer,
  formatReadingEstimate,
  htmlToPlainText,
  isPlausibleSequentialNumbering,
  isPrivateOrBlockedIp,
  MAX_SOURCE_BYTES,
  normalizeBookMode,
  parseStrictRomanNumeral,
  resolveGutenbergMirrorFallbackUrl,
  slugifyBookId,
  splitBookTextIntoChaptersWithMeta,
  stripGutenbergBoilerplate,
} from "../server/importSourceFetcher.ts";

describe("importSourceFetcher: IP & URL network safety", () => {
  it("blocks private, loopback, link-local, metadata, and IPv6-mapped IPv4 addresses while allowing public IPs", () => {
    const blocked = [
      "0.0.0.0",
      "10.0.0.1",
      "100.64.0.1",
      "127.0.0.1",
      "127.255.255.254",
      "169.254.169.254",
      "172.16.0.1",
      "172.31.255.255",
      "192.168.1.1",
      "198.18.0.1",
      "224.0.0.1",
      "::",
      "::1",
      "[::1]",
      "0:0:0:0:0:0:0:1",
      "::ffff:127.0.0.1",
      "::ffff:169.254.169.254",
      "::ffff:7f00:1",
      "[::ffff:7f00:1]",
      "::ffff:a9fe:a9fe",
      "0:0:0:0:0:ffff:a9fe:a9fe",
      "64:ff9b::169.254.169.254",
      "64:ff9b::7f00:1",
      "2002:7f00:0001::1",
      "fc00::1",
      "fd12:3456:789a::1",
      "fe80::1",
      "febf::1234",
      "ff02::1",
      "not-an-ip",
    ];
    for (const ip of blocked) {
      expect(isPrivateOrBlockedIp(ip), `Expected ${ip} to be blocked`).toBe(true);
    }

    const allowed = [
      "93.184.216.34",
      "152.19.134.47",
      "1.1.1.1",
      "2606:2800:220:1:248:1893:25c8:1946",
      "::ffff:93.184.216.34",
      "::ffff:5db8:d822",
    ];
    for (const ip of allowed) {
      expect(isPrivateOrBlockedIp(ip), `Expected ${ip} to be allowed`).toBe(false);
    }
  });

  it("rejects non-HTTP schemes, embedded credentials, internal hostnames, bracketed IPv6 loopback, and private DNS resolutions", async () => {
    await expect(assertSafePublicUrl("file:///etc/passwd")).rejects.toThrow(/http/i);
    await expect(assertSafePublicUrl("ftp://gutenberg.org/book.txt")).rejects.toThrow(/http/i);
    await expect(
      assertSafePublicUrl("https://user:secret@www.gutenberg.org/ebooks/1.txt"),
    ).rejects.toThrow(/credentials/i);
    await expect(assertSafePublicUrl("http://localhost:3000/api/health")).rejects.toThrow(
      /not permitted/i,
    );
    await expect(
      assertSafePublicUrl("http://metadata.google.internal/computeMetadata/v1/"),
    ).rejects.toThrow(/not permitted/i);
    await expect(assertSafePublicUrl("http://[::1]/secret")).rejects.toThrow(/not permitted/i);
    await expect(assertSafePublicUrl("http://[::ffff:169.254.169.254]/latest")).rejects.toThrow(
      /not permitted/i,
    );
    await expect(assertSafePublicUrl("http://169.254.169.254/latest")).rejects.toThrow(
      /not permitted/i,
    );

    // DNS rebinding / private A/AAAA resolution blocked
    await expect(
      assertSafePublicUrl("https://evil.example.org/book.txt", {
        lookup: async () => [{ address: "10.0.0.5" }],
      }),
    ).rejects.toThrow(/private or restricted/i);

    // Public hostname resolving to public IP passes
    const ok = await assertSafePublicUrl("https://www.gutenberg.org/cache/epub/1342/pg1342.txt", {
      lookup: async () => [{ address: "152.19.134.47" }],
    });
    expect(ok.hostname).toBe("www.gutenberg.org");
  });

  it("re-validates redirect targets, follows Standard Ebooks meta-refresh interstitials, retries Gutenberg mirror on 503, and enforces size caps", async () => {
    const publicLookup = async () => [{ address: "152.19.134.47" }];

    // 1. Redirect to private IP is blocked before fetching destination
    const redirectFetch = vi.fn().mockResolvedValueOnce(
      new Response(null, {
        status: 302,
        headers: { location: "http://169.254.169.254/latest/meta-data/" },
      }),
    );
    await expect(
      fetchSafePublicBookBuffer("https://example.org/book.txt", 3, {
        fetchImpl: redirectFetch as unknown as typeof fetch,
        lookup: publicLookup,
      }),
    ).rejects.toThrow(/not permitted/i);
    expect(redirectFetch).toHaveBeenCalledTimes(1);

    // 2. Standard Ebooks meta-refresh interstitial hops to token URL
    const seFetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          `<html><head><meta http-equiv="refresh" content="0; url=/ebooks/test/downloads/test.epub?download-token=xyz123" /></head></html>`,
          { status: 200, headers: { "content-type": "text/html; charset=utf-8" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response("PK-MOCK-EPUB-BYTES", {
          status: 200,
          headers: { "content-type": "application/epub+zip" },
        }),
      );
    const seResult = await fetchSafePublicBookBuffer(
      "https://standardebooks.org/ebooks/test/downloads/test.epub?source=download",
      3,
      { fetchImpl: seFetch as unknown as typeof fetch, lookup: publicLookup },
    );
    expect(seResult.buffer.toString("utf8")).toBe("PK-MOCK-EPUB-BYTES");
    expect(seResult.finalUrl).toContain("download-token=xyz123");

    // 3. Gutenberg 503 triggers gutenberg.pglaf.org mirror fallback
    expect(
      resolveGutenbergMirrorFallbackUrl("https://www.gutenberg.org/cache/epub/1342/pg1342.txt"),
    ).toBe("https://gutenberg.pglaf.org/cache/epub/1342/pg1342.txt");
    expect(resolveGutenbergMirrorFallbackUrl("https://standardebooks.org/ebooks/a/b")).toBeNull();

    const mirrorFetch = vi
      .fn()
      .mockResolvedValueOnce(new Response("Service Unavailable", { status: 503 }))
      .mockResolvedValueOnce(
        new Response("Mirror book text", {
          status: 200,
          headers: { "content-type": "text/plain" },
        }),
      );
    const mirrorResult = await fetchSafePublicBookBuffer(
      "https://www.gutenberg.org/ebooks/1342.txt.utf-8",
      3,
      { fetchImpl: mirrorFetch as unknown as typeof fetch, lookup: publicLookup },
    );
    expect(mirrorResult.buffer.toString("utf8")).toBe("Mirror book text");
    expect(mirrorResult.finalUrl).toBe("https://gutenberg.pglaf.org/cache/epub/1342/pg1342.txt");

    // 4. Content-Length over MAX_SOURCE_BYTES is rejected
    const oversizedFetch = vi.fn().mockResolvedValueOnce(
      new Response("tiny", {
        status: 200,
        headers: { "content-length": String(MAX_SOURCE_BYTES + 1) },
      }),
    );
    await expect(
      fetchSafePublicBookBuffer("https://example.org/huge.txt", 3, {
        fetchImpl: oversizedFetch as unknown as typeof fetch,
        lookup: publicLookup,
      }),
    ).rejects.toThrow(/exceeds/i);
  });
});

describe("importSourceFetcher: HTML/Gutenberg extraction & 4-pass chapter splitting", () => {
  const longParagraph = (seed: string) =>
    `${seed} `.repeat(55).trim() + ".";

  it("strips Gutenberg boilerplate, extracts header hints, converts HTML without noterefs, and normalizes helpers", () => {
    const rawGutenberg = [
      "The Project Gutenberg eBook of Pride and Prejudice",
      "Title: Pride and Prejudice",
      "Author: Jane Austen",
      "*** START OF THE PROJECT GUTENBERG EBOOK PRIDE AND PREJUDICE ***",
      "It is a truth universally acknowledged.",
      "*** END OF THE PROJECT GUTENBERG EBOOK PRIDE AND PREJUDICE ***",
      "License footer text.",
    ].join("\n");

    expect(extractGutenbergHeaderHints(rawGutenberg)).toEqual({
      title: "Pride and Prejudice",
      author: "Jane Austen",
    });
    expect(stripGutenbergBoilerplate(rawGutenberg)).toBe(
      "It is a truth universally acknowledged.",
    );

    const html = `<html><head><title>Ignored</title><style>p{color:red}</style></head>
      <body><script>alert(1)</script><p>Hello&mdash;world<a epub:type="noteref" href="#n1">1</a> &amp; friends.</p></body></html>`;
    expect(htmlToPlainText(html)).toBe("Hello—world & friends.");

    expect(slugifyBookId("Les Misérables (Unabridged)!")).toBe("les-miserables-unabridged");
    expect(cleanNumeralFreeHeading("CHAPTER IV: The Storm", 0)).toBe("The Storm");
    expect(cleanNumeralFreeHeading("CHAPTER III", 0)).toBe("Opening Threshold");
    expect(parseStrictRomanNumeral("XIV.")).toBe(14);
    expect(parseStrictRomanNumeral("IIII")).toBeNull();
    expect(isPlausibleSequentialNumbering([1, 2, 3, 4])).toBe(true);
    expect(isPlausibleSequentialNumbering([10, 20, 30])).toBe(false);
    expect(countWords("one  two\nthree")).toBe(3);
    expect(formatReadingEstimate(2250)).toBe("10 min");
    expect(formatReadingEstimate(45000)).toBe("3.5 hours");
    expect(normalizeBookMode("early_modern_verse")).toBe("early_modern_verse");
    expect(normalizeBookMode("unknown_mode")).toBe("public_domain_prose");
  });

  it("splits books across Pass 1 (named), Pass 2 (Roman), Pass 3 (numeric), and Pass 4 (synthetic fallback)", () => {
    // Pass 1: Named chapter headings
    const namedBook = [
      "CHAPTER I",
      "The Arrival",
      longParagraph("First chapter narrative prose describing the harbor at dusk"),
      "",
      "CHAPTER II",
      "The Departure",
      longParagraph("Second chapter narrative prose describing the ship sailing east"),
    ].join("\n");
    const namedResult = splitBookTextIntoChaptersWithMeta(namedBook);
    expect(namedResult.usedSyntheticChunking).toBe(false);
    expect(namedResult.chapters.map((c) => c.title)).toEqual(["The Arrival", "The Departure"]);

    // Pass 2: Standalone uppercase Roman numerals
    const romanBook = [
      "I",
      "",
      longParagraph("Roman one narrative prose in Gatsby style"),
      "",
      "II",
      "",
      longParagraph("Roman two narrative prose continuing across the bay"),
    ].join("\n");
    const romanResult = splitBookTextIntoChaptersWithMeta(romanBook);
    expect(romanResult.usedSyntheticChunking).toBe(false);
    expect(romanResult.chapters).toHaveLength(2);

    // Pass 3: Standalone sequential digits with titles
    const numericBook = [
      "1. Morning Mist",
      "",
      longParagraph("Numeric chapter one prose about morning mist over fields"),
      "",
      "2. Evening Bell",
      "",
      longParagraph("Numeric chapter two prose about bells ringing at twilight"),
    ].join("\n");
    const numericResult = splitBookTextIntoChaptersWithMeta(numericBook);
    expect(numericResult.usedSyntheticChunking).toBe(false);
    expect(numericResult.chapters.map((c) => c.title)).toEqual(["Morning Mist", "Evening Bell"]);

    // Pass 4: No chapter headings -> synthetic chunking
    const unheaded = [
      longParagraph("Continuous paragraph alpha"),
      "",
      longParagraph("Continuous paragraph beta"),
    ].join("\n");
    const syntheticResult = splitBookTextIntoChaptersWithMeta(unheaded);
    expect(syntheticResult.usedSyntheticChunking).toBe(true);
    expect(syntheticResult.chapters.length).toBeGreaterThanOrEqual(1);
  });
});
