import { describe, expect, test } from "bun:test";
import { plan, type ExistingRecord } from "./plan";
import { buildRecords, parseMx, type DesiredRecord } from "./records";

const domain = "example.com";
const mx = parseMx("global");
const desired = buildRecords(domain, { mx });

let nextId = 0;
function existing(
  r: Partial<ExistingRecord> &
    Pick<ExistingRecord, "type" | "name" | "content">,
): ExistingRecord {
  return { id: `id${nextId++}`, ...r };
}

/** The zone as it would look after every desired record was applied. */
function applied(records: DesiredRecord[]): ExistingRecord[] {
  return records.map((r) => {
    if (r.type === "SRV") {
      return existing({
        type: "SRV",
        name: r.name,
        content: `${r.priority} ${r.weight} ${r.port} ${r.target}`,
        priority: r.priority,
        weight: r.weight,
        port: r.port,
        target: r.target,
      });
    }
    return existing({
      type: r.type,
      name: r.name,
      content: r.type === "TXT" ? `"${r.content}"` : r.content,
      priority: r.type === "MX" ? r.priority : undefined,
    });
  });
}

describe("plan", () => {
  test("an empty zone gets every record created", () => {
    const result = plan(domain, desired, []);
    expect(result.actions.map((a) => a.kind)).toEqual(
      desired.map(() => "create"),
    );
  });

  test("a zone that already matches needs nothing, quoted TXT included", () => {
    const result = plan(domain, desired, applied(desired));
    expect(result.actions).toEqual([]);
    expect(result.unchanged).toHaveLength(desired.length);
  });

  test("apex MX with another host is deleted, a wrong priority is updated", () => {
    const result = plan(domain, desired, [
      existing({
        type: "MX",
        name: domain,
        content: "mail.old.net",
        priority: 5,
      }),
      existing({ type: "MX", name: domain, content: mx[0], priority: 99 }),
    ]);
    const kinds = result.actions.map(
      (a) =>
        `${a.kind} ${a.kind === "delete" ? a.existing.content : "content" in a.record ? a.record.content : ""}`,
    );
    expect(kinds).toContain("delete mail.old.net");
    expect(kinds).toContain(`update ${mx[0]}`);
    expect(kinds).toContain(`create ${mx[1]}`);
  });

  test("MX on a subdomain is never touched", () => {
    const sub = existing({
      type: "MX",
      name: `mail.${domain}`,
      content: "other.net",
      priority: 10,
    });
    const result = plan(domain, desired, [sub]);
    expect(result.actions.some((a) => a.kind === "delete")).toBe(false);
  });

  test("a different SPF is rewritten in place, unrelated TXT is left alone", () => {
    const oldSpf = existing({
      type: "TXT",
      name: domain,
      content: '"v=spf1 include:_spf.google.com ~all"',
    });
    const verification = existing({
      type: "TXT",
      name: domain,
      content: '"google-site-verification=abc"',
    });
    const subSpf = existing({
      type: "TXT",
      name: `mail.${domain}`,
      content: '"v=spf1 -all"',
    });
    const result = plan(domain, desired, [oldSpf, verification, subSpf]);
    const touched = result.actions.flatMap((a) =>
      a.kind === "create" ? [] : [a.existing.id],
    );
    expect(touched).toContain(oldSpf.id);
    expect(touched).not.toContain(verification.id);
    expect(touched).not.toContain(subSpf.id);
    expect(result.actions.filter((a) => a.kind === "delete")).toEqual([]);
  });

  test("a DKIM CNAME with the wrong target is updated and not also created", () => {
    const wrong = existing({
      type: "CNAME",
      name: `fm1._domainkey.${domain}`,
      content: "wrong.example.net",
    });
    const result = plan(domain, desired, [wrong]);
    const forFm1 = result.actions.filter(
      (a) => ("record" in a ? a.record.name : a.existing.name) === wrong.name,
    );
    expect(forFm1.map((a) => a.kind)).toEqual(["update"]);
  });

  test("a different record type on a CNAME name is reported as a conflict", () => {
    const a = existing({
      type: "A",
      name: `fm2._domainkey.${domain}`,
      content: "192.0.2.1",
    });
    const result = plan(domain, desired, [a]);
    expect(result.conflicts.map((c) => c.existing.id)).toEqual([a.id]);
    expect(
      result.actions.some((x) => "record" in x && x.record.name === a.name),
    ).toBe(false);
  });

  test("an existing DMARC policy is updated to the requested one", () => {
    const withDmarc = buildRecords(domain, {
      mx,
      dmarc: "v=DMARC1; p=quarantine;",
    });
    const old = existing({
      type: "TXT",
      name: `_dmarc.${domain}`,
      content: '"v=DMARC1; p=none;"',
    });
    const result = plan(domain, withDmarc, [...applied(desired), old]);
    expect(result.actions.map((a) => a.kind)).toEqual(["update"]);
  });

  test("an SRV record with the wrong port is updated", () => {
    const withSrv = buildRecords(domain, { mx, srv: true });
    const zone = applied(withSrv).map((r) =>
      r.name === `_imaps._tcp.${domain}` ? { ...r, port: 143 } : r,
    );
    const result = plan(domain, withSrv, zone);
    expect(result.actions.map((a) => a.kind)).toEqual(["update"]);
  });
});
