// YPaseo fork: see YPASEO.md (Y version). Remembers which version each app had when it was last
// connected, so that an agent can tell whether every app of the user knows a new feature.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import type { SessionOutboundMessage, WSHelloMessage } from "@getpaseo/protocol/messages";
import { knownAppSchema, type KnownApp } from "@getpaseo/protocol/ypaseo/known-apps";
import { Y_VERSION } from "@getpaseo/protocol/ypaseo/version";
import { writeJsonFileAtomic } from "../server/atomic-file.js";

const FORGET_AFTER_MS = 90 * 24 * 60 * 60 * 1000;

const storedSchema = z.array(knownAppSchema.omit({ connected: true }));
type StoredApp = z.infer<typeof storedSchema>[number];

type Hello = Pick<
  WSHelloMessage,
  "clientId" | "clientType" | "clientInfo" | "appVersion" | "hostLink"
>;

export class KnownApps {
  private readonly file: string;
  private readonly warn: (error: unknown) => void;
  private readonly now: () => number;
  private readonly connected = new Map<object, string>();
  private apps: Map<string, StoredApp> | null = null;
  /** One change after another, each written before the next. */
  private work: Promise<void> = Promise.resolve();

  constructor(options: { paseoHome: string; warn: (error: unknown) => void; now?: () => number }) {
    this.file = join(options.paseoHome, "ypaseo-apps.json");
    this.warn = options.warn;
    this.now = options.now ?? Date.now;
  }

  /** Call when a socket has said hello. CLI and MCP clients are not apps. */
  hello(socket: object, hello: Hello): void {
    const isApp = hello.clientType === "mobile" || hello.clientType === "browser";
    if (!isApp && !hello.hostLink) return;
    const { clientInfo } = hello;
    // The client id is part of what resumes a session, so only its hash is shown.
    const id = createHash("sha256").update(hello.clientId).digest("hex").slice(0, 12);
    this.connected.set(socket, id);
    const lastSeen = new Date(this.now()).toISOString();
    this.save((apps) => {
      // Older apps say who they are on some of their connections only.
      const about = clientInfo ?? apps.get(id);
      apps.set(id, {
        id,
        kind: hello.hostLink ? "host" : "app",
        name: about?.name ?? null,
        platform: about?.platform ?? null,
        yVersion: about?.yVersion ?? null,
        paseoVersion: hello.appVersion ?? null,
        lastSeen,
      });
    });
  }

  goodbye(socket: object): void {
    const id = this.connected.get(socket);
    if (!id) return;
    this.connected.delete(socket);
    const lastSeen = new Date(this.now()).toISOString();
    this.save((apps) => {
      const app = apps.get(id);
      if (app) apps.set(id, { ...app, lastSeen });
    });
  }

  /** The latest first. */
  async list(): Promise<KnownApp[]> {
    await this.work;
    const apps = await this.load();
    const connected = this.touch(apps);
    return [...apps.values()]
      .map((app) => Object.assign({ connected: connected.has(app.id) }, app))
      .toSorted((a, b) => b.lastSeen.localeCompare(a.lastSeen));
  }

  private save(change: (apps: Map<string, StoredApp>) => void): void {
    this.work = this.work
      .then(async () => {
        const apps = await this.load();
        change(apps);
        this.touch(apps);
        const oldest = this.now() - FORGET_AFTER_MS;
        for (const app of apps.values()) {
          if (Date.parse(app.lastSeen) < oldest) apps.delete(app.id);
        }
        return writeJsonFileAtomic(this.file, [...apps.values()]);
      })
      .catch(this.warn);
  }

  /** A connected app is seen right now, however long ago it said hello. */
  private touch(apps: Map<string, StoredApp>): Set<string> {
    const connected = new Set(this.connected.values());
    const lastSeen = new Date(this.now()).toISOString();
    for (const id of connected) {
      const app = apps.get(id);
      if (app) apps.set(id, { ...app, lastSeen });
    }
    return connected;
  }

  private async load(): Promise<Map<string, StoredApp>> {
    if (this.apps) return this.apps;
    let stored: StoredApp[] = [];
    try {
      stored = storedSchema.parse(JSON.parse(await readFile(this.file, "utf8")));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") this.warn(error);
    }
    this.apps = new Map(stored.map((app) => [app.id, app]));
    return this.apps;
  }
}

const byHome = new Map<string, KnownApps>();

/** The one register of a host, for its WebSocket server, its sessions and its agent tools. */
export function knownAppsOf(
  paseoHome: string,
  logger?: { warn: (details: object, message: string) => void },
): KnownApps {
  let apps = byHome.get(paseoHome);
  if (!apps) {
    const warn = (err: unknown) => logger?.warn({ err }, "Could not keep the list of known apps");
    apps = new KnownApps({ paseoHome, warn });
    byHome.set(paseoHome, apps);
  }
  return apps;
}

/** This host's own version and those of its apps. */
export async function listKnownApps(paseoHome: string) {
  return { yVersion: Y_VERSION, apps: await knownAppsOf(paseoHome).list() };
}

export async function listKnownAppsRequest(
  { requestId }: { requestId: string },
  paseoHome: string,
): Promise<SessionOutboundMessage> {
  return {
    type: "daemon.known_apps.list.response",
    payload: { requestId, ...(await listKnownApps(paseoHome)) },
  };
}
