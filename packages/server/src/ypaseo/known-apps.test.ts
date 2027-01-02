import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createHostClient } from "@getpaseo/client/node";
import { Y_VERSION } from "@getpaseo/protocol/ypaseo/version";
import { createTestPaseoDaemon } from "../server/test-utils/paseo-daemon.js";
import { KnownApps } from "./known-apps.js";
import { createTempDir, removeTempDir } from "../test-utils/temp-dir.js";

const phone = {
  clientId: "cid_phone",
  clientType: "mobile" as const,
  clientInfo: { name: "Phone", platform: "android" as const, yVersion: 7 },
  appVersion: "0.19.2",
};
const START = Date.parse("2026-01-01T12:00:00Z");
const HOUR = 60 * 60 * 1000;

let paseoHome: string;
let time: number;
const warn = vi.fn();
const open = () => new KnownApps({ paseoHome, warn, now: () => time });

beforeEach(async () => {
  paseoHome = await createTempDir("ypaseo-apps-", { cleanup: "manual" });
  time = START;
  warn.mockClear();
});
afterEach(() => removeTempDir(paseoHome));

it("remembers an app after it has left and the host has restarted", async () => {
  const apps = open();
  const socket = {};
  apps.hello(socket, phone);
  time += HOUR;
  expect(await apps.list()).toEqual([
    {
      id: expect.stringMatching(/^[0-9a-f]{12}$/),
      kind: "app",
      name: "Phone",
      platform: "android",
      yVersion: 7,
      paseoVersion: "0.19.2",
      lastSeen: "2026-01-01T13:00:00.000Z",
      connected: true,
    },
  ]);
  apps.goodbye(socket);
  time += HOUR;
  await apps.list();
  expect(await open().list()).toMatchObject([
    { name: "Phone", yVersion: 7, lastSeen: "2026-01-01T13:00:00.000Z", connected: false },
  ]);
  expect(await readFile(join(paseoHome, "ypaseo-apps.json"), "utf8")).not.toContain("cid_phone");
});

it("shows an updated app once, with its new version", async () => {
  const apps = open();
  const old = {};
  apps.hello(old, phone);
  apps.hello({}, { ...phone, clientInfo: { ...phone.clientInfo, yVersion: 8 } });
  apps.goodbye(old);
  expect(await apps.list()).toMatchObject([{ yVersion: 8, connected: true }]);
});

it("keeps what an app said when one of its connections says nothing", async () => {
  const apps = open();
  const { clientInfo: _, ...silent } = phone;
  apps.hello({}, silent);
  expect(await apps.list()).toMatchObject([{ name: null, yVersion: null, connected: true }]);
  apps.hello({}, phone);
  apps.hello({}, silent);
  expect(await apps.list()).toMatchObject([{ name: "Phone", platform: "android", yVersion: 7 }]);
});

it("lists other hosts and apps without a version, but no CLIs or agents", async () => {
  const apps = open();
  apps.hello({}, { clientId: "a", clientType: "browser", clientInfo: { name: "Firefox" } });
  time += 1;
  apps.hello({}, { clientId: "b", clientType: "cli", hostLink: true, clientInfo: { yVersion: 7 } });
  apps.hello({}, { clientId: "c", clientType: "cli", clientInfo: { yVersion: 7 } });
  apps.hello({}, { clientId: "d", clientType: "mcp", clientInfo: { yVersion: 7 } });
  const listed = await apps.list();
  expect(listed.map(({ kind, name, yVersion }) => [kind, name, yVersion]).toSorted()).toEqual([
    ["app", "Firefox", null],
    ["host", null, 7],
  ]);
});

it("forgets an app that has not come for three months", async () => {
  const apps = open();
  const socket = {};
  apps.hello(socket, phone);
  apps.goodbye(socket);
  time += 91 * 24 * HOUR;
  apps.hello({}, { ...phone, clientId: "cid_other", clientInfo: { name: "Other" } });
  expect((await apps.list()).map(({ name }) => name)).toEqual(["Other"]);
});

it("starts again when its file is broken", async () => {
  await writeFile(join(paseoHome, "ypaseo-apps.json"), "{");
  const apps = open();
  apps.hello({}, phone);
  expect(await apps.list()).toHaveLength(1);
  expect(warn).toHaveBeenCalledTimes(1);
  expect(await open().list()).toHaveLength(1);
});

it("hears the version from a connecting app and tells it to other clients", async () => {
  const daemon = await createTestPaseoDaemon();
  const connect = async (config: { clientId: string } & Record<string, unknown>) => {
    const client = createHostClient(`127.0.0.1:${daemon.port}`, {
      ...config,
      reconnect: { enabled: false },
    });
    await client.connect();
    return client;
  };
  try {
    const app = await connect(phone);
    const cli = await connect({ clientId: "cid_cli" });
    expect(cli.getLastServerInfoMessage()?.features?.yVersion).toBe(Y_VERSION);
    expect(await cli.listKnownApps()).toMatchObject({
      yVersion: Y_VERSION,
      apps: [{ name: "Phone", yVersion: 7, connected: true }],
    });
    expect((await cli.listConnectedClients()).sessions).toContainEqual(
      expect.objectContaining({ name: "Phone", yVersion: 7 }),
    );
    await app.close();
    await expect
      .poll(async () => (await cli.listKnownApps()).apps[0], { timeout: 5_000 })
      .toMatchObject({ name: "Phone", connected: false });
    await cli.close();
  } finally {
    await daemon.close();
  }
}, 30_000);
