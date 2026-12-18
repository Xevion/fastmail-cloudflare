export type DesiredRecord =
  | { type: "MX"; name: string; content: string; priority: number }
  | { type: "CNAME"; name: string; content: string }
  | { type: "TXT"; name: string; content: string }
  | {
      type: "SRV";
      name: string;
      priority: number;
      weight: number;
      port: number;
      target: string;
    };

export type MxPreset = "global" | "us" | "eu";

export const MX_PRESETS: Record<MxPreset, [string, string]> = {
  global: ["in1-smtp.messagingengine.com", "in2-smtp.messagingengine.com"],
  us: ["us1-smtp.messagingengine.com", "us2-smtp.messagingengine.com"],
  eu: ["eu1-smtp.messagingengine.com", "eu2-smtp.messagingengine.com"],
};

export const SPF_VALUE = "v=spf1 include:spf.messagingengine.com ?all";

export const DMARC_POLICIES = ["none", "quarantine", "reject"] as const;
export type DmarcPolicy = (typeof DMARC_POLICIES)[number];

export type RecordOptions = {
  mx: [string, string];
  /** Full DMARC TXT value; omitted means no DMARC record is managed. */
  dmarc?: string;
  /** Client auto-discovery SRV records. */
  srv?: boolean;
  /** mail.<domain> webmail login CNAME. */
  webmail?: boolean;
};

/** Lowercases a hostname and drops any trailing root dot. */
export const normalizeHost = (host: string) =>
  host.trim().toLowerCase().replace(/\.$/, "");

/** TXT content arrives from the API wrapped in quotes. */
export const unquote = (value: string) => value.replace(/^"|"$/g, "");

export function parseMx(value: string): [string, string] {
  const key = value.trim().toLowerCase();
  if (key in MX_PRESETS) return MX_PRESETS[key as MxPreset];

  const hosts = value.split(",").map(normalizeHost).filter(Boolean);
  if (hosts.length !== 2) {
    throw new Error(
      `MX must be a preset (${Object.keys(MX_PRESETS).join(", ")}) or two hosts separated by a comma`,
    );
  }
  return [hosts[0]!, hosts[1]!];
}

export function buildDmarc(policy: DmarcPolicy, rua?: string): string {
  const report = rua ? ` rua=mailto:${rua};` : "";
  return `v=DMARC1; p=${policy};${report}`;
}

// [service label, priority, weight, port, target]; port 0 with "." marks a
// service Fastmail explicitly does not offer (RFC 2782).
const SRV_SERVICES: [string, number, number, number, string][] = [
  ["_submission", 0, 0, 0, "."],
  ["_submissions", 0, 1, 465, "smtp.fastmail.com"],
  ["_imap", 0, 0, 0, "."],
  ["_imaps", 0, 1, 993, "imap.fastmail.com"],
  ["_pop3", 0, 0, 0, "."],
  ["_pop3s", 10, 1, 995, "pop.fastmail.com"],
  ["_jmap", 0, 1, 443, "api.fastmail.com"],
  ["_autodiscover", 0, 1, 443, "autodiscover.fastmail.com"],
  ["_carddav", 0, 0, 0, "."],
  ["_carddavs", 0, 1, 443, "carddav.fastmail.com"],
  ["_caldav", 0, 0, 0, "."],
  ["_caldavs", 0, 1, 443, "caldav.fastmail.com"],
];

export function buildRecords(
  domain: string,
  options: RecordOptions,
): DesiredRecord[] {
  const records: DesiredRecord[] = [
    { type: "MX", name: domain, content: options.mx[0], priority: 10 },
    { type: "MX", name: domain, content: options.mx[1], priority: 20 },
    ...[1, 2, 3].map((n): DesiredRecord => ({
      type: "CNAME",
      name: `fm${n}._domainkey.${domain}`,
      content: `fm${n}.${domain}.dkim.fmhosted.com`,
    })),
    { type: "TXT", name: domain, content: SPF_VALUE },
  ];

  if (options.dmarc) {
    records.push({
      type: "TXT",
      name: `_dmarc.${domain}`,
      content: options.dmarc,
    });
  }

  if (options.webmail) {
    records.push({
      type: "CNAME",
      name: `mail.${domain}`,
      content: "mail.fastmail.com",
    });
  }

  if (options.srv) {
    for (const [label, priority, weight, port, target] of SRV_SERVICES) {
      records.push({
        type: "SRV",
        name: `${label}._tcp.${domain}`,
        priority,
        weight,
        port,
        target,
      });
    }
  }

  return records;
}
