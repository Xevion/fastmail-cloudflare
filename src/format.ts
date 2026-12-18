import type { Action, ExistingRecord } from "./plan";
import type { DesiredRecord } from "./records";

export function formatRecord(record: DesiredRecord): string {
  switch (record.type) {
    case "MX":
      return `MX    ${record.name}  ${record.priority} ${record.content}`;
    case "SRV":
      return `SRV   ${record.name}  ${record.priority} ${record.weight} ${record.port} ${record.target}`;
    default:
      return `${record.type.padEnd(5)} ${record.name}  ${record.content}`;
  }
}

export function formatExisting(record: ExistingRecord): string {
  return `${record.type.padEnd(5)} ${record.name}  ${record.content}`;
}

export function formatAction(action: Action): string {
  switch (action.kind) {
    case "create":
      return `+ ${formatRecord(action.record)}`;
    case "update":
      return `~ ${formatRecord(action.record)}   (was ${action.existing.content})`;
    case "delete":
      return `- ${formatExisting(action.existing)}   (${action.reason})`;
  }
}
