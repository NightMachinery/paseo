import type { ModelUpgradePreview, ModelUpgradeSelection } from "@getpaseo/protocol/messages";
export type Family = ModelUpgradePreview["families"][number];
export type Kind = "profiles" | "schedules";
export const modes = ["none", "confirm", "all"] as const;
export type Mode = (typeof modes)[number];
export function familyKey(f: Pick<Family, "provider" | "family">) {
  return JSON.stringify([f.provider, f.family]);
}
export function dismissalKey(serverId: string, f: Family) {
  return JSON.stringify(["model-upgrade", serverId, f.provider, f.family, f.latest.id]);
}
export function openForm(data: ModelUpgradePreview, only?: string) {
  let checked = new Set(data.families.map(familyKey).filter((k) => !only || k === only));
  const choices: Record<Kind, Mode> = { profiles: "all", schedules: "all" };
  const answers: Record<Kind, Map<string, boolean>> = { profiles: new Map(), schedules: new Map() };
  let reviewing = false;
  const listeners = new Set<() => void>();
  function derive() {
    const selected = (f: Pick<Family, "provider" | "family">) => checked.has(familyKey(f));
    const families = data.families.filter(selected);
    const agents = families.reduce((n, f) => n + f.live + f.closed, 0);
    const profiles = data.profiles.filter(selected);
    const schedules = data.schedules.filter(selected);
    function ids(kind: Kind, items: { id: string }[]) {
      return items
        .filter(
          (item) =>
            choices[kind] === "all" ||
            (choices[kind] === "confirm" && answers[kind].get(item.id) === true),
        )
        .map((item) => item.id);
    }
    const selection: ModelUpgradeSelection = {
      families: families.map(({ provider, family }) => ({ provider, family })),
      profileIds: ids("profiles", profiles),
      scheduleIds: ids("schedules", schedules),
    };
    const needsReview =
      (choices.profiles === "confirm" && profiles.length > 0) ||
      (choices.schedules === "confirm" && schedules.length > 0);
    const total = agents + selection.profileIds.length + selection.scheduleIds.length;
    return {
      checked,
      selection,
      agents,
      total,
      profiles,
      schedules,
      reviewing,
      review: !reviewing && needsReview,
      choices: { ...choices },
      answers: { profiles: new Map(answers.profiles), schedules: new Map(answers.schedules) },
    };
  }
  let state = derive();
  function publish() {
    state = derive();
    listeners.forEach((listener) => listener());
  }
  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    toggle(key: string) {
      checked = new Set(checked);
      if (checked.has(key)) checked.delete(key);
      else checked.add(key);
      publish();
    },
    choose(kind: Kind, value: Mode) {
      choices[kind] = value;
      answers[kind].clear();
      publish();
    },
    review(on: boolean) {
      reviewing = on;
      publish();
    },
    answer(kind: Kind, id: string, value: boolean) {
      answers[kind].set(id, value);
      publish();
    },
  };
}
