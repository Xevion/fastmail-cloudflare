import { Resolver, lookup as osLookup } from "node:dns/promises";
import { normalizeHost as norm, type DesiredRecord } from "./records";

export type Lookup = {
  mx(name: string): Promise<{ exchange: string; priority: number }[]>;
  txt(name: string): Promise<string[][]>;
  cname(name: string): Promise<string[]>;
  srv(
    name: string,
  ): Promise<
    { priority: number; weight: number; port: number; name: string }[]
  >;
};

export type VerifyResult = {
  record: DesiredRecord;
  ok: boolean;
  detail: string;
};

async function check(
  record: DesiredRecord,
  lookup: Lookup,
): Promise<{ ok: boolean; detail: string }> {
  switch (record.type) {
    case "MX": {
      const answers = await lookup.mx(record.name);
      const ok = answers.some(
        (a) =>
          norm(a.exchange) === norm(record.content) &&
          a.priority === record.priority,
      );
      return {
        ok,
        detail: ok
          ? "resolves"
          : `got ${answers.map((a) => `${a.priority} ${a.exchange}`).join(", ") || "nothing"}`,
      };
    }
    case "TXT": {
      const answers = (await lookup.txt(record.name)).map((chunks) =>
        chunks.join(""),
      );
      const ok = answers.includes(record.content);
      return {
        ok,
        detail: ok ? "resolves" : `got ${answers.join(" | ") || "nothing"}`,
      };
    }
    case "CNAME": {
      const answers = await lookup.cname(record.name);
      const ok = answers.some((a) => norm(a) === norm(record.content));
      return {
        ok,
        detail: ok ? "resolves" : `got ${answers.join(", ") || "nothing"}`,
      };
    }
    case "SRV": {
      const answers = await lookup.srv(record.name);
      const target = record.target === "." ? "" : norm(record.target);
      const ok = answers.some(
        (a) =>
          a.priority === record.priority &&
          a.weight === record.weight &&
          a.port === record.port &&
          norm(a.name) === target,
      );
      return {
        ok,
        detail: ok
          ? "resolves"
          : `got ${answers.map((a) => `${a.priority} ${a.weight} ${a.port} ${a.name}`).join(", ") || "nothing"}`,
      };
    }
  }
}

export async function verify(
  records: DesiredRecord[],
  lookup: Lookup,
): Promise<VerifyResult[]> {
  return Promise.all(
    records.map(async (record) => {
      try {
        return { record, ...(await check(record, lookup)) };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return { record, ok: false, detail: message };
      }
    }),
  );
}

/** A lookup that asks the zone's own nameservers, so caches cannot mislead. */
export async function authoritativeLookup(
  nameservers: string[],
): Promise<Lookup> {
  const addresses = (
    await Promise.all(
      nameservers.map(async (ns) =>
        (await osLookup(ns, { all: true })).map((a) => a.address),
      ),
    )
  ).flat();

  const resolver = new Resolver();
  resolver.setServers(addresses);

  return {
    mx: (name) => resolver.resolveMx(name),
    txt: (name) => resolver.resolveTxt(name),
    cname: (name) => resolver.resolveCname(name),
    srv: (name) => resolver.resolveSrv(name),
  };
}
