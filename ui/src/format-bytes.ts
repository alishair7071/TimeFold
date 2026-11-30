const GB = 1_000_000_000;
const MB = 1_000_000;

/** "4.1 GB", "282 MB", "0.3 MB". Decimal units, as the storage limit counts. */
export function formatBytes(bytes: number): string {
  const [unit, size] = bytes >= GB ? ["GB", GB] : ["MB", MB];
  const value = bytes / size;
  // One decimal, dropped where it says nothing: "10 GB", not "10.0 GB".
  return `${value >= 100 ? String(Math.round(value)) : value.toFixed(1).replace(/\.0$/, "")} ${unit}`;
}
