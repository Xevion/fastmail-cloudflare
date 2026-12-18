import { describe, expect, test } from "bun:test";
import { buildDmarc, buildRecords, parseMx } from "./records";

describe("parseMx", () => {
  test("accepts a preset name", () => {
    expect(parseMx("us")).toEqual([
      "us1-smtp.messagingengine.com",
      "us2-smtp.messagingengine.com",
    ]);
  });

  test("accepts two comma-separated custom hosts", () => {
    expect(parseMx("mx1.example.net, MX2.example.net.")).toEqual([
      "mx1.example.net",
      "mx2.example.net",
    ]);
  });

  test("rejects anything else", () => {
    expect(() => parseMx("us1-smtp.messagingengine.com")).toThrow(/two hosts/);
    expect(() => parseMx("")).toThrow();
  });
});

describe("buildDmarc", () => {
  test("policy only", () => {
    expect(buildDmarc("none")).toBe("v=DMARC1; p=none;");
  });

  test("with a reporting address", () => {
    expect(buildDmarc("quarantine", "dmarc@example.com")).toBe(
      "v=DMARC1; p=quarantine; rua=mailto:dmarc@example.com;",
    );
  });
});

describe("buildRecords", () => {
  const mx = parseMx("global");

  test("always emits MX, three DKIM CNAMEs and SPF", () => {
    const records = buildRecords("example.com", { mx });
    expect(records.map((r) => `${r.type} ${r.name}`)).toEqual([
      "MX example.com",
      "MX example.com",
      "CNAME fm1._domainkey.example.com",
      "CNAME fm2._domainkey.example.com",
      "CNAME fm3._domainkey.example.com",
      "TXT example.com",
    ]);
  });

  test("DKIM targets embed the domain", () => {
    const dkim = buildRecords("example.com", { mx }).filter(
      (r) => r.type === "CNAME",
    );
    expect(dkim.map((r) => r.content)).toEqual([
      "fm1.example.com.dkim.fmhosted.com",
      "fm2.example.com.dkim.fmhosted.com",
      "fm3.example.com.dkim.fmhosted.com",
    ]);
  });

  test("optional groups appear only when requested", () => {
    const names = (opts: Parameters<typeof buildRecords>[1]) =>
      buildRecords("example.com", opts).map((r) => r.name);

    expect(names({ mx, dmarc: "v=DMARC1; p=none;" })).toContain(
      "_dmarc.example.com",
    );
    expect(names({ mx, srv: true })).toContain("_imaps._tcp.example.com");
    expect(names({ mx, webmail: true })).toContain("mail.example.com");
    expect(names({ mx })).not.toContain("_dmarc.example.com");
  });

  test("disabled SRV services use the null target", () => {
    const srv = buildRecords("example.com", { mx, srv: true }).find(
      (r) => r.type === "SRV" && r.name === "_imap._tcp.example.com",
    );
    expect(srv).toMatchObject({ port: 0, target: "." });
  });
});
