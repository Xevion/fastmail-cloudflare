import { normalizeHost as norm, unquote, type DesiredRecord } from "./records";

export type ExistingRecord = {
  id: string;
  type: string;
  name: string;
  /** TXT content arrives wrapped in quotes from the API. */
  content: string;
  priority?: number;
  weight?: number;
  port?: number;
  target?: string;
  comment?: string | null;
};

export type Action =
  | { kind: "create"; record: DesiredRecord }
  | {
      kind: "update";
      record: DesiredRecord;
      existing: ExistingRecord;
    }
  | { kind: "delete"; existing: ExistingRecord; reason: string };

export type Plan = {
  actions: Action[];
  /** Desired records the zone already holds. */
  unchanged: DesiredRecord[];
  /** Existing records that block a desired CNAME and need a human decision. */
  conflicts: { record: DesiredRecord; existing: ExistingRecord }[];
};

function matches(desired: DesiredRecord, existing: ExistingRecord): boolean {
  if (desired.type !== existing.type) return false;
  switch (desired.type) {
    case "MX":
      return (
        norm(existing.content) === norm(desired.content) &&
        existing.priority === desired.priority
      );
    case "CNAME":
      return norm(existing.content) === norm(desired.content);
    case "TXT":
      return unquote(existing.content) === desired.content;
    case "SRV":
      return (
        existing.priority === desired.priority &&
        existing.weight === desired.weight &&
        existing.port === desired.port &&
        norm(existing.target ?? "") === norm(desired.target)
      );
  }
}

const isSpf = (r: ExistingRecord) => unquote(r.content).startsWith("v=spf1");
const isDmarc = (r: ExistingRecord) =>
  unquote(r.content).startsWith("v=DMARC1");

/**
 * Works out the creates, updates and deletes that bring a zone to the desired
 * records. Only apex MX, apex SPF, and the exact names of desired records are
 * ever touched; everything else in the zone is left alone.
 */
export function plan(
  domain: string,
  desired: DesiredRecord[],
  existing: ExistingRecord[],
): Plan {
  const apex = norm(domain);
  const result: Plan = { actions: [], unchanged: [], conflicts: [] };
  const claimed = new Set<string>();

  const at = (name: string, type: string) =>
    existing.filter((r) => norm(r.name) === norm(name) && r.type === type);

  const place = (record: DesiredRecord, candidates: ExistingRecord[]) => {
    const exact = candidates.find(
      (r) => !claimed.has(r.id) && matches(record, r),
    );
    if (exact) {
      claimed.add(exact.id);
      result.unchanged.push(record);
      return;
    }

    const reusable = candidates.find((r) => !claimed.has(r.id));
    if (reusable) {
      claimed.add(reusable.id);
      result.actions.push({ kind: "update", record, existing: reusable });
      return;
    }

    result.actions.push({ kind: "create", record });
  };

  for (const record of desired) {
    if (record.type === "MX") {
      // Only a record for the same host can be updated (priority fix); apex MX
      // for any other host is deleted below.
      const sameHost = at(record.name, "MX").filter(
        (r) => norm(r.content) === norm(record.content),
      );
      place(record, sameHost);
    } else if (record.type === "TXT") {
      const kind = record.content.startsWith("v=DMARC1") ? isDmarc : isSpf;
      place(record, at(record.name, "TXT").filter(kind));
    } else {
      const blockers = existing.filter(
        (r) =>
          norm(r.name) === norm(record.name) &&
          r.type !== record.type &&
          (record.type === "CNAME" || r.type === "CNAME"),
      );
      for (const blocker of blockers)
        result.conflicts.push({ record, existing: blocker });
      if (blockers.length > 0) continue;
      place(record, at(record.name, record.type));
    }
  }

  for (const r of existing) {
    if (claimed.has(r.id)) continue;
    const name = norm(r.name);
    if (r.type === "MX" && name === apex) {
      result.actions.push({
        kind: "delete",
        existing: r,
        reason: "other apex MX",
      });
    } else if (r.type === "TXT" && name === apex && isSpf(r)) {
      result.actions.push({
        kind: "delete",
        existing: r,
        reason: "replaced SPF",
      });
    }
  }

  return result;
}
