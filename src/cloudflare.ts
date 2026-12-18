import Cloudflare from "cloudflare";
import type { Action, ExistingRecord } from "./plan";
import type { DesiredRecord } from "./records";

export type Zone = {
  id: string;
  name: string;
  status: string;
  nameServers: string[];
};

const COMMENT = "fastmail-cloudflare";

export function createClient(apiToken: string): Cloudflare {
  return new Cloudflare({ apiToken });
}

export async function verifyToken(client: Cloudflare): Promise<void> {
  const token = await client.user.tokens.verify();
  if (token.status !== "active") {
    throw new Error(`Cloudflare API token is ${token.status}`);
  }
}

export async function listZones(client: Cloudflare): Promise<Zone[]> {
  const zones: Zone[] = [];
  for await (const zone of client.zones.list({ per_page: 50 })) {
    zones.push(toZone(zone));
  }
  return zones.sort((a, b) => a.name.localeCompare(b.name));
}

export async function findZone(
  client: Cloudflare,
  domain: string,
): Promise<Zone> {
  for await (const zone of client.zones.list({ name: domain })) {
    return toZone(zone);
  }
  throw new Error(`no zone named ${domain} is visible to this API token`);
}

function toZone(zone: {
  id: string;
  name: string;
  status?: string;
  name_servers?: string[];
}): Zone {
  return {
    id: zone.id,
    name: zone.name,
    status: zone.status ?? "unknown",
    nameServers: zone.name_servers ?? [],
  };
}

type RawRecord = {
  id: string;
  type: string;
  name: string;
  content?: string;
  priority?: number;
  comment?: string | null;
  data?: { priority?: number; weight?: number; port?: number; target?: string };
};

export async function listRecords(
  client: Cloudflare,
  zoneId: string,
): Promise<ExistingRecord[]> {
  const records: ExistingRecord[] = [];
  for await (const record of client.dns.records.list({
    zone_id: zoneId,
    per_page: 100,
  })) {
    const raw = record as unknown as RawRecord;
    records.push({
      id: raw.id,
      type: raw.type,
      name: raw.name,
      content: raw.content ?? "",
      priority: raw.priority ?? raw.data?.priority,
      weight: raw.data?.weight,
      port: raw.data?.port,
      target: raw.data?.target,
      comment: raw.comment,
    });
  }
  return records;
}

function toParam(record: DesiredRecord) {
  const base = { name: record.name, ttl: 1 as const, comment: COMMENT };
  switch (record.type) {
    case "MX":
      return {
        ...base,
        type: "MX" as const,
        content: record.content,
        priority: record.priority,
      };
    case "CNAME":
      return {
        ...base,
        type: "CNAME" as const,
        content: record.content,
        proxied: false,
      };
    case "TXT":
      return { ...base, type: "TXT" as const, content: record.content };
    case "SRV":
      return {
        ...base,
        type: "SRV" as const,
        data: {
          priority: record.priority,
          weight: record.weight,
          port: record.port,
          target: record.target,
        },
      };
  }
}

/** Applies every action in one atomic batch: all of it lands, or none. */
export async function apply(
  client: Cloudflare,
  zoneId: string,
  actions: Action[],
): Promise<void> {
  const deletes: { id: string }[] = [];
  const puts: (ReturnType<typeof toParam> & { id: string })[] = [];
  const posts: ReturnType<typeof toParam>[] = [];

  for (const action of actions) {
    if (action.kind === "delete") deletes.push({ id: action.existing.id });
    else if (action.kind === "update")
      puts.push({ id: action.existing.id, ...toParam(action.record) });
    else posts.push(toParam(action.record));
  }

  await client.dns.records.batch({ zone_id: zoneId, deletes, puts, posts });
}
