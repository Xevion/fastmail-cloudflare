import {
  Command,
  InvalidArgumentError,
  Option,
} from "@commander-js/extra-typings";
import { DMARC_POLICIES, parseMx, type DmarcPolicy } from "./records";

export type CliArgs = {
  domain?: string;
  mx?: [string, string];
  dmarc?: DmarcPolicy;
  dmarcRua?: string;
  srv: boolean;
  webmail: boolean;
  dryRun: boolean;
  yes: boolean;
};

function mxArgument(value: string): [string, string] {
  try {
    return parseMx(value);
  } catch (error) {
    throw new InvalidArgumentError((error as Error).message);
  }
}

export function createProgram(run: (args: CliArgs) => Promise<void>) {
  return new Command()
    .name("fastmail-cloudflare")
    .description(
      "Point a Cloudflare-managed domain's mail DNS at Fastmail. Anything not given as an option is asked for interactively.",
    )
    .argument("[domain]", "domain to onboard, or pick from your zones")
    .addOption(
      new Option(
        "--mx <preset|hosts>",
        "MX servers: global, us, eu, or two comma-separated hosts",
      ).argParser(mxArgument),
    )
    .addOption(
      new Option("--dmarc <policy>", "also manage a DMARC record").choices(
        DMARC_POLICIES,
      ),
    )
    .option("--dmarc-rua <address>", "aggregate report address for DMARC")
    .option("--srv", "also manage client auto-discovery SRV records", false)
    .option("--webmail", "also add the mail.<domain> login CNAME", false)
    .option("--dry-run", "show the plan and change nothing", false)
    .option("-y, --yes", "apply without asking for confirmation", false)
    .addHelpText(
      "after",
      "\nRequires CLOUDFLARE_API_TOKEN (DNS Edit on the zone) in the environment or .env.",
    )
    .showHelpAfterError("(run with --help for usage)")
    .action(async (domain, options, command) => {
      if (options.dmarcRua && !options.dmarc) {
        command.error("--dmarc-rua needs --dmarc <policy>");
      }
      await run({
        domain,
        mx: options.mx,
        dmarc: options.dmarc,
        dmarcRua: options.dmarcRua,
        srv: options.srv,
        webmail: options.webmail,
        dryRun: options.dryRun,
        yes: options.yes,
      });
    });
}
