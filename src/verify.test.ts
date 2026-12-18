import { describe, expect, test } from "bun:test";
import { buildRecords, parseMx } from "./records";
import { verify, type Lookup } from "./verify";

const domain = "example.com";
const desired = buildRecords(domain, { mx: parseMx("us"), srv: true });

/** A resolver answering exactly what the desired records say. */
function perfect(): Lookup {
  return {
    mx: async () => [
      { exchange: "us1-smtp.messagingengine.com", priority: 10 },
      { exchange: "us2-smtp.messagingengine.com", priority: 20 },
    ],
    txt: async () => [["v=spf1 include:spf.messagingengine.com ?all"]],
    cname: async (name) => [
      `${name.split(".")[0]}.${domain}.dkim.fmhosted.com`,
    ],
    srv: async (name) => {
      const record = desired.find((r) => r.type === "SRV" && r.name === name);
      if (record?.type !== "SRV") return [];
      return [
        {
          priority: record.priority,
          weight: record.weight,
          port: record.port,
          name: record.target === "." ? "" : record.target,
        },
      ];
    },
  };
}

describe("verify", () => {
  test("passes when every record resolves to the desired value", async () => {
    const results = await verify(desired, perfect());
    expect(results.filter((r) => !r.ok)).toEqual([]);
  });

  test("reports an MX host that does not resolve", async () => {
    const lookup = {
      ...perfect(),
      mx: async () => [
        { exchange: "us1-smtp.messagingengine.com", priority: 10 },
      ],
    };
    const failed = (await verify(desired, lookup)).filter((r) => !r.ok);
    expect(
      failed.map((r) => (r.record.type === "MX" ? r.record.content : "")),
    ).toEqual(["us2-smtp.messagingengine.com"]);
  });

  test("a lookup that throws counts as a failure, not a crash", async () => {
    const lookup = {
      ...perfect(),
      cname: async () => {
        throw new Error("ENODATA");
      },
    };
    const failed = (await verify(desired, lookup)).filter((r) => !r.ok);
    expect(failed).toHaveLength(3);
    expect(failed[0]?.detail).toContain("ENODATA");
  });

  test("joins chunked TXT answers before comparing", async () => {
    const lookup = {
      ...perfect(),
      txt: async () => [["v=spf1 include:spf.", "messagingengine.com ?all"]],
    };
    const failed = (await verify(desired, lookup)).filter((r) => !r.ok);
    expect(failed).toEqual([]);
  });
});
