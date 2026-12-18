import { describe, expect, test } from "bun:test";
import { createProgram, type CliArgs } from "./cli";

async function parse(...argv: string[]): Promise<CliArgs> {
  let parsed: CliArgs | undefined;
  const program = createProgram(async (args) => {
    parsed = args;
  })
    .exitOverride()
    .configureOutput({ writeOut: () => {}, writeErr: () => {} });
  await program.parseAsync(argv, { from: "user" });
  return parsed!;
}

describe("cli", () => {
  test("a bare domain and no flags", async () => {
    expect(await parse("example.com")).toMatchObject({
      domain: "example.com",
      srv: false,
      webmail: false,
      dryRun: false,
      yes: false,
    });
  });

  test("reads every flag, resolving the MX preset", async () => {
    const args = await parse(
      "example.com",
      "--mx",
      "us",
      "--dmarc",
      "quarantine",
      "--dmarc-rua",
      "dmarc@example.com",
      "--srv",
      "--webmail",
      "--dry-run",
      "-y",
    );
    expect(args).toMatchObject({
      mx: ["us1-smtp.messagingengine.com", "us2-smtp.messagingengine.com"],
      dmarc: "quarantine",
      dmarcRua: "dmarc@example.com",
      srv: true,
      webmail: true,
      dryRun: true,
      yes: true,
    });
  });

  test("rejects an unknown DMARC policy", async () => {
    expect(parse("--dmarc", "sometimes")).rejects.toThrow(/sometimes/);
  });

  test("rejects an MX value that is neither a preset nor two hosts", async () => {
    expect(parse("--mx", "one.example.net")).rejects.toThrow(/two hosts/);
  });

  test("a reporting address needs a policy", async () => {
    expect(parse("--dmarc-rua", "a@example.com")).rejects.toThrow(/--dmarc/);
  });

  test("more than one domain is an error", async () => {
    expect(parse("a.com", "b.com")).rejects.toThrow(/too many arguments/);
  });
});
