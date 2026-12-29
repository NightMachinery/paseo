import { yVersionLabel } from "@getpaseo/protocol/ypaseo/version";

/** An app's or host's upstream version with its Y version, as in "0.19.2 · Y 23". */
export function fullVersion(
  version: string | null,
  yVersion: number | null | undefined,
): string | null {
  if (!version || !yVersion) return version;
  return `${version} · ${yVersionLabel(yVersion)}`;
}
