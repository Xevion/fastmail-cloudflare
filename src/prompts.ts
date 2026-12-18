import * as p from "@clack/prompts";
import type { CliArgs } from "./cli";
import type { ExistingRecord } from "./plan";
import {
  DMARC_POLICIES,
  MX_PRESETS,
  normalizeHost,
  parseMx,
  type DmarcPolicy,
  type MxPreset,
} from "./records";
import type { Zone } from "./cloudflare";

export const interactive = Boolean(process.stdin.isTTY && process.stdout.isTTY);

/** Unwraps a prompt result, exiting cleanly if the user cancelled. */
function answer<V>(value: V): Exclude<V, symbol> {
  if (p.isCancel(value)) {
    p.cancel("Cancelled, nothing was changed.");
    process.exit(0);
  }
  return value as Exclude<V, symbol>;
}

export async function chooseZone(zones: Zone[]): Promise<string> {
  return answer(
    await p.select({
      message: "Which domain are you onboarding?",
      options: zones.map((zone) => ({
        value: zone.name,
        label: zone.name,
        hint: zone.status === "active" ? undefined : zone.status,
      })),
    }),
  );
}

export async function chooseMx(
  existing: ExistingRecord[],
  domain: string,
): Promise<[string, string]> {
  const current = new Set(
    existing
      .filter((r) => r.type === "MX" && normalizeHost(r.name) === domain)
      .map((r) => normalizeHost(r.content)),
  );
  const tag = (preset: MxPreset) =>
    MX_PRESETS[preset].every((host) => current.has(host))
      ? " (currently set)"
      : "";

  const choice = answer(
    await p.select({
      message: "Which Fastmail MX servers should the domain use?",
      options: [
        {
          value: "global",
          label: `Global: in1/in2-smtp${tag("global")}`,
          hint: "what Fastmail's manual DNS page lists; works for every account",
        },
        {
          value: "us",
          label: `US: us1/us2-smtp${tag("us")}`,
          hint: "for accounts whose data lives in the US",
        },
        {
          value: "eu",
          label: `EU: eu1/eu2-smtp${tag("eu")}`,
          hint: "for accounts whose data lives in the EU",
        },
        { value: "custom", label: "Custom hosts" },
      ],
    }),
  );
  if (choice !== "custom") return parseMx(choice);

  const hosts = answer(
    await p.text({
      message: "Two MX hosts, comma separated (priority 10 and 20)",
      placeholder: "mx1.example.net, mx2.example.net",
      validate: (value) => {
        try {
          parseMx(value ?? "");
        } catch (error) {
          return (error as Error).message;
        }
      },
    }),
  );
  return parseMx(hosts);
}

/** Asks for the optional record groups, unless flags already chose them. */
export async function chooseExtras(args: CliArgs): Promise<CliArgs> {
  if (!interactive || args.dmarc || args.srv || args.webmail) return args;

  const extras = answer(
    await p.multiselect({
      message: "Optional records (space to toggle, enter to continue)",
      required: false,
      options: [
        {
          value: "dmarc",
          label: "DMARC",
          hint: "what receivers do with mail that fails SPF/DKIM",
        },
        {
          value: "srv",
          label: "Client auto-discovery (SRV)",
          hint: "mail, calendar and contacts apps find their settings",
        },
        {
          value: "webmail",
          label: "mail.<domain> login CNAME",
          hint: "webmail at mail.<domain>",
        },
      ],
    }),
  );

  const next = {
    ...args,
    srv: extras.includes("srv"),
    webmail: extras.includes("webmail"),
  };
  if (!extras.includes("dmarc")) return next;

  const dmarc = answer(
    await p.select({
      message: "DMARC policy",
      initialValue: "none" as DmarcPolicy,
      options: DMARC_POLICIES.map((policy) => ({
        value: policy,
        label: policy,
        hint:
          policy === "none" ? "monitor only, Fastmail's default" : undefined,
      })),
    }),
  );
  const rua = answer(
    await p.text({
      message: "Address for aggregate reports (optional)",
      placeholder: "dmarc@example.com",
    }),
  );
  return { ...next, dmarc, dmarcRua: rua || undefined };
}

export async function confirmApply(
  changes: number,
  deletions: number,
): Promise<boolean> {
  return answer(
    await p.confirm({
      message:
        deletions > 0
          ? `Apply ${changes} changes, including ${deletions} deletion(s)?`
          : `Apply ${changes} changes?`,
      initialValue: deletions === 0,
    }),
  );
}
