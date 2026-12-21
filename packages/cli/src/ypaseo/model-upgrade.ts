import { Command, Option } from "commander";
import { createInterface } from "node:readline/promises";
import type { ModelUpgradePreview, ModelUpgradeResult } from "@getpaseo/protocol/messages";
import { connectToDaemon } from "../utils/client.js";
import { addJsonAndDaemonHostOptions, collectMultiple } from "../utils/command-options.js";
import {
  withOutput,
  isHumanOutput,
  type CommandOptions,
  type SingleResult,
} from "../output/index.js";

type Mode = "all" | "none" | "confirm";
type Item = ModelUpgradePreview["profiles"][number];
interface Filters {
  provider?: string;
  family?: string[];
  profiles: Mode;
  schedules: Mode;
}
function describe(item: Item) {
  const thinking = item.thinkingChange;
  return [
    item.name + " (" + item.provider + ")",
    item.current.label + " → " + item.latest.label,
    thinking && "thinking " + thinking.from + " → " + (thinking.to ?? "default"),
    item.fastDisabled && "Fast off",
  ]
    .filter(Boolean)
    .join(" · ");
}
export async function selectUpgrades(
  preview: ModelUpgradePreview,
  filters: Filters,
  ask: (prompt: string) => Promise<string>,
) {
  const matches = (f: { provider: string; family: string }) =>
    (!filters.provider || filters.provider === f.provider) &&
    (!filters.family?.length || filters.family.includes(f.family));
  async function choose<T extends Item>(items: T[], mode: Mode, kind: string) {
    const chosen: T[] = [];
    if (mode === "none") return chosen;
    for (const item of items.filter(matches)) {
      if (
        mode === "all" ||
        /^y(es)?$/i.test((await ask("Update " + kind + " " + describe(item) + "? [y/N] ")).trim())
      )
        chosen.push(item);
    }
    return chosen;
  }
  return {
    families: preview.families.filter(matches),
    profiles: await choose(preview.profiles, filters.profiles, "profile"),
    schedules: await choose(preview.schedules, filters.schedules, "schedule"),
    unavailable: preview.unavailable.filter((p) => !filters.provider || filters.provider === p),
  };
}

function summary(data: ModelUpgradePreview | ModelUpgradeResult) {
  if ("changed" in data)
    return [
      "Updated " + data.changed + " agents",
      ...data.profiles.map((p) => "Updated profile: " + p.name),
      ...data.schedules.map((s) => "Updated schedule: " + s.name),
      ...data.skipped.map((s) => "Skipped " + s.kind + " " + s.id + ": " + s.reason),
    ].join("\n");
  const lines = [
    ...data.families.map(
      (f) =>
        f.provider +
        " / " +
        f.label +
        " → " +
        f.latest.label +
        ": " +
        f.live +
        " open, " +
        f.closed +
        " closed " +
        f.models.map((m) => m.count + " × " + m.label).join(", "),
    ),
    ...data.profiles.map((p) => "Profile: " + describe(p)),
    ...data.schedules.map(
      (s) =>
        "Schedule: " + describe(s) + " · " + (s.paused ? "paused" : (s.nextRunAt ?? "unscheduled")),
    ),
    ...data.unavailable.map((p) => "Catalog unavailable: " + p),
  ];
  return lines.join("\n") || "No matching upgrades.";
}
interface Output {
  report: ModelUpgradePreview | ModelUpgradeResult;
}
async function run(options: CommandOptions): Promise<SingleResult<Output>> {
  const filters = options as CommandOptions & Filters;
  const confirm = filters.profiles === "confirm" || filters.schedules === "confirm";
  if (confirm && (!process.stdin.isTTY || !process.stdout.isTTY || !isHumanOutput(options)))
    throw new Error("Confirmation requires an interactive terminal without --json.");
  const client = await connectToDaemon({ target: options.daemonTarget });
  const prompt = confirm ? createInterface({ input: process.stdin, output: process.stderr }) : null;
  try {
    if (!client.getLastServerInfoMessage()?.features?.modelUpgrade)
      throw new Error("Update the host to support model upgrades.");
    const data = await selectUpgrades(await client.previewModelUpgrades(), filters, (q) =>
      prompt!.question(q),
    );
    const report = options.dryRun
      ? data
      : await client.applyModelUpgrades({
          families: data.families.map(({ provider, family }) => ({ provider, family })),
          profileIds: data.profiles.map((p) => p.id),
          scheduleIds: data.schedules.map((s) => s.id),
        });
    if ("changed" in report)
      for (const id of data.unavailable)
        report.skipped.push({ kind: "provider", id, reason: "Catalog unavailable" });
    return {
      type: "single",
      data: { report },
      schema: {
        idField: () => summary(report),
        columns: [],
        serialize: (d) => d.report,
        renderHuman: () => summary(report),
      },
    };
  } finally {
    prompt?.close();
    await client.close();
  }
}
export function createUpgradeModelsCommand() {
  const command = addJsonAndDaemonHostOptions(new Command("upgrade-models"))
    .description("Update agents, saved profiles and scheduled agents to the latest models")
    .option("--dry-run", "Preview changes without applying them")
    .option("--family <name>", "Select a family (repeatable)", collectMultiple, [])
    .option("--provider <id>", "Only update this provider");
  for (const name of ["profiles", "schedules"])
    command.addOption(
      new Option("--" + name + " <mode>", "How to update " + name)
        .choices(["none", "confirm", "all"])
        .default("all"),
    );
  return command.action(withOutput<Output, []>(run));
}
