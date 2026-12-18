# fastmail-cloudflare

Points a Cloudflare-managed domain's mail DNS at Fastmail: MX, DKIM and SPF, plus optional DMARC, client auto-discovery and webmail records. It works out what the zone needs, shows the plan, applies it in a single atomic batch, then checks the result against Cloudflare's own nameservers.

> [!WARNING]
> Not officially supported by Fastmail. It replaces the zone's apex MX records and SPF record, so read the plan before confirming.

## Requirements

- [Bun](https://bun.sh)
- A Cloudflare API token with `DNS Settings: Edit` on the zone ([create one](https://dash.cloudflare.com/profile/api-tokens))
- The domain, already managed by Cloudflare

## Setup

```sh
git clone https://github.com/Xevion/fastmail-cloudflare.git
cd fastmail-cloudflare
bun install
cp .env.example .env   # then fill in CLOUDFLARE_API_TOKEN
```

## Usage

```sh
bun run start                      # pick a zone, MX servers and extras from prompts
bun run start example.com          # skip the zone picker
bun run start example.com --mx us --dmarc none --srv --dry-run
```

Every prompt has a flag, so it also runs unattended: pass `--mx` and `--yes` (or `--dry-run`). See `bun run start --help` for all of them.

### MX servers

Fastmail's manual DNS page lists the global pair, and regional pairs are optional. Mail works with any of them, but only the two MX records for the domain should exist.

| `--mx`   | Hosts                                             |
| -------- | ------------------------------------------------- |
| `global` | `in1-smtp` / `in2-smtp.messagingengine.com`       |
| `us`     | `us1-smtp` / `us2-smtp.messagingengine.com`       |
| `eu`     | `eu1-smtp` / `eu2-smtp.messagingengine.com`       |
| custom   | two hosts, comma separated, at priority 10 and 20 |

The domain's setup page in Fastmail shows which hosts it expects for your account.

### What it manages

| Records                                     | When                                 |
| ------------------------------------------- | ------------------------------------ |
| Apex MX, `fm1`-`fm3._domainkey` CNAMEs, SPF | always                               |
| `_dmarc` TXT                                | `--dmarc <none\|quarantine\|reject>` |
| Client auto-discovery SRV                   | `--srv`                              |
| `mail.<domain>` CNAME                       | `--webmail`                          |

Only apex MX and SPF records, and records at the exact names above, are ever changed. Subdomain MX records and unrelated TXT records are left alone.

## Development

```sh
just check   # type check
just test    # bun test
just format  # prettier
```
