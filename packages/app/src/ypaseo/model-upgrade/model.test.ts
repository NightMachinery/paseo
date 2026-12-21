import { expect, test } from "vitest";
import { dismissalKey, familyKey, openForm } from "./model";
import {
  createSidebarCalloutState,
  dismissSidebarCallout,
  loadDismissedCalloutKeys,
  selectActiveSidebarCallout,
  showSidebarCallout,
} from "@/contexts/sidebar-callout-state";
const latest = { id: "new", label: "New" };
const opus = {
  provider: "a",
  providerLabel: "A",
  family: "opus",
  label: "Opus",
  live: 1,
  closed: 4,
  models: [],
  latest,
};
const other = { ...opus, provider: "b", live: 0, closed: 0 };
const item = {
  ...other,
  id: "id",
  name: "Name",
  current: latest,
  fastDisabled: false,
  paused: true,
  nextRunAt: null,
};
const data = { families: [opus, other], profiles: [item], schedules: [item], unavailable: [] };
test("both kinds default to All, count selected families and confirm separately", () => {
  const form = openForm(data);
  expect(form.getState()).toMatchObject({
    total: 7,
    agents: 5,
    choices: { profiles: "all", schedules: "all" },
  });
  form.toggle(familyKey(other));
  expect(form.getState()).toMatchObject({ total: 5, profiles: [], schedules: [] });
  form.toggle(familyKey(other));
  form.toggle(familyKey(opus));
  for (const k of ["profiles", "schedules"] as const) form.choose(k, "none");
  expect(form.getState()).toMatchObject({ total: 0, review: false });
  for (const k of ["profiles", "schedules"] as const) form.choose(k, "confirm");
  expect(form.getState().review).toBe(true);
  form.review(true);
  expect(form.getState()).toMatchObject({
    total: 0,
    selection: { profileIds: [], scheduleIds: [] },
  });
  form.answer("profiles", "id", true);
  form.answer("schedules", "id", false);
  expect(form.getState()).toMatchObject({
    total: 1,
    selection: { profileIds: ["id"], scheduleIds: [] },
  });
  form.answer("schedules", "id", true);
  expect(form.getState().total).toBe(2);
  expect(openForm(data, familyKey(other)).getState().total).toBe(2);
});
test("dismissal lasts only for this host, provider, family and release", () => {
  const key = dismissalKey("host", opus);
  const initial = loadDismissedCalloutKeys(createSidebarCalloutState(), new Set());
  const show = (host: string, f: typeof opus) => ({
    id: "offer",
    title: "New",
    dismissalKey: dismissalKey(host, f),
  });
  const dismissed = dismissSidebarCallout(
    showSidebarCallout(initial, show("host", opus)).state,
    "offer",
  );
  expect(dismissed.dismissalKey).toBe(key);
  expect(
    selectActiveSidebarCallout(showSidebarCallout(dismissed.state, show("host", opus)).state),
  ).toBeNull();
  for (const offer of [
    show("host", other),
    show("other", opus),
    show("host", { ...opus, latest: { ...latest, id: "newer" } }),
    show("host", { ...opus, family: "sonnet" }),
  ]) {
    expect(
      selectActiveSidebarCallout(showSidebarCallout(dismissed.state, offer).state),
    ).not.toBeNull();
  }
});
