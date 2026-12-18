import * as p from "@clack/prompts";
import type { CliArgs } from "./cli";
import {
  apply,
  createClient,
  findZone,
  listRecords,
  listZones,
  verifyToken,
} from "./cloudflare";
import { formatAction, formatRecord } from "./format";
import { plan } from "./plan";
import {
  chooseExtras,
  chooseMx,
  chooseZone,
  confirmApply,
  interactive,
} from "./prompts";
import { buildDmarc, buildRecords } from "./records";
import { authoritativeLookup, verify } from "./verify";

function fail(message: string): never {
  p.log.error(message);
  p.outro("Nothing was changed.");
  process.exit(1);
}

export async function run(args: CliArgs): Promise<void> {
  p.intro("fastmail-cloudflare");

  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!token) fail("CLOUDFLARE_API_TOKEN is not set (put it in .env).");
  const client = createClient(token);

  try {
    await verifyToken(client);
  } catch (error) {
    fail(`Cloudflare rejected the API token: ${(error as Error).message}`);
  }

  let domain = args.domain;
  if (!domain) {
    if (!interactive) fail("Pass a domain, or run in a terminal to pick one.");
    const zones = await listZones(client);
    if (zones.length === 0) fail("This API token can see no zones.");
    domain = await chooseZone(zones);
  }

  const zone = await findZone(client, domain).catch((error: Error) =>
    fail(error.message),
  );
  if (zone.status !== "active") {
    p.log.warn(
      `Zone status is "${zone.status}", so its nameservers may not be live yet.`,
    );
  }

  const existing = await listRecords(client, zone.id);

  let mx = args.mx;
  if (!mx) {
    if (!interactive) fail("--mx is required when not running in a terminal.");
    mx = await chooseMx(existing, zone.name);
  }

  const options = await chooseExtras(args);
  const desired = buildRecords(zone.name, {
    mx,
    dmarc: options.dmarc
      ? buildDmarc(options.dmarc, options.dmarcRua)
      : undefined,
    srv: options.srv,
    webmail: options.webmail,
  });

  const result = plan(zone.name, desired, existing);

  if (result.conflicts.length > 0) {
    fail(
      "These existing records block a CNAME, remove or rename them first:\n" +
        result.conflicts
          .map(
            (c) =>
              `  ${c.existing.type} ${c.existing.name} blocks ${c.record.name}`,
          )
          .join("\n"),
    );
  }

  if (result.actions.length === 0) {
    p.log.success(
      `${zone.name} already has every record in place (${result.unchanged.length}).`,
    );
  } else {
    p.note(
      result.actions.map(formatAction).join("\n"),
      `Plan for ${zone.name} (${result.unchanged.length} already correct)`,
    );

    if (args.dryRun) {
      p.outro("Dry run, nothing was changed.");
      return;
    }

    if (!args.yes) {
      if (!interactive) {
        fail("Not a terminal: pass --yes to apply, or --dry-run to preview.");
      }
      const deletions = result.actions.filter(
        (a) => a.kind === "delete",
      ).length;
      if (!(await confirmApply(result.actions.length, deletions))) {
        p.outro("Nothing was changed.");
        return;
      }
    }

    const spin = p.spinner();
    spin.start("Applying changes");
    try {
      await apply(client, zone.id, result.actions);
      spin.stop(`Applied ${result.actions.length} changes`);
    } catch (error) {
      spin.error("Cloudflare rejected the batch");
      fail(
        `${(error as Error).message}\nThe batch is atomic, so no records were changed.`,
      );
    }
  }

  if (args.dryRun) {
    p.outro("Dry run, nothing was changed.");
    return;
  }

  const spin = p.spinner();
  spin.start("Checking Cloudflare's nameservers");
  const lookup = await authoritativeLookup(zone.nameServers);
  const checks = await verify(desired, lookup);
  const bad = checks.filter((c) => !c.ok);
  if (bad.length === 0) {
    spin.stop(`All ${checks.length} records resolve correctly`);
  } else {
    spin.error(`${bad.length} of ${checks.length} records do not resolve yet`);
    p.log.warn(
      bad.map((c) => `${formatRecord(c.record)}\n    ${c.detail}`).join("\n"),
    );
  }

  p.outro("Now add the domain in Fastmail and let it verify.");
}
