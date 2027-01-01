import { describe, expect, it, vi } from "vitest";
import { createMicHold } from "./hold";

const MINUTE = 60_000;

interface FakeStream {
  name: string;
  open: boolean;
}

function setup(afterRecording = false) {
  const world = { now: 0, microphone: "built-in", until: null as number | null, opened: 0 };
  const streams: FakeStream[] = [];
  let check = () => {};
  const add = (name: string) => {
    const stream = { name, open: true };
    streams.push(stream);
    return stream;
  };
  const open = vi.fn(async () => add(world.microphone));
  const preferences = { afterRecording, minutes: 10 };
  const hold = createMicHold<FakeStream>(
    {
      open,
      copy: (stream) => add(stream.name),
      close: (stream) => (stream.open = false),
      isLive: (stream) => stream.open,
      defaultMicrophone: async () => world.microphone,
      now: () => world.now,
      repeat: (run) => {
        check = run;
        return () => (check = () => {});
      },
      onChange: (until) => (world.until = until),
    },
    () => preferences,
  );
  const passTo = (minutes: number) => {
    world.now = minutes * MINUTE;
    check();
  };
  return {
    world,
    streams,
    hold,
    open,
    preferences,
    passTo,
    openStreams: () => streams.filter((s) => s.open),
  };
}

describe("the microphone hold", () => {
  it("does nothing after a recording unless it is switched on", () => {
    const { hold, world, streams } = setup();
    hold.afterRecording({ name: "recording", open: true }, 0);
    expect(world.until).toBeNull();
    expect(streams).toEqual([]);
  });

  it("keeps the microphone for the chosen minutes after a recording, then closes it", () => {
    const { hold, world, openStreams, passTo } = setup(true);
    hold.afterRecording({ name: "recording", open: true }, 0);
    expect(world.until).toBe(10 * MINUTE);
    passTo(9.9);
    expect(openStreams()).toHaveLength(1);
    passTo(10);
    expect(world.until).toBeNull();
    expect(openStreams()).toEqual([]);
  });

  it("opens on command, lends copies, and a recording starts the time again", async () => {
    const { hold, world, open, openStreams, passTo } = setup();
    await hold.hold();
    const recording = hold.take();
    expect(recording).not.toBeNull();
    expect(open).toHaveBeenCalledTimes(1);
    passTo(4);
    hold.afterRecording(recording!, 0);
    recording!.open = false;
    expect(world.until).toBe(14 * MINUTE);
    expect(openStreams()).toHaveLength(1);
  });

  it("leaves a recording alone when the time runs out during it", async () => {
    const { hold, world, passTo } = setup();
    await hold.hold();
    const recording = hold.take()!;
    passTo(11);
    expect(world.until).toBeNull();
    expect(recording.open).toBe(true);
    hold.afterRecording(recording, 0);
    expect(world.until).toBeNull();
  });

  it("lends nothing once the computer has slept past the end", async () => {
    const { hold, world } = setup();
    await hold.hold();
    world.now = 600 * MINUTE;
    expect(hold.take()).toBeNull();
    expect(world.until).toBeNull();
  });

  it("stays closed after the recording during which it was released", () => {
    const { hold, world } = setup(true);
    world.now = 2 * MINUTE;
    hold.release();
    hold.afterRecording({ name: "recording", open: true }, MINUTE);
    expect(world.until).toBeNull();
    hold.afterRecording({ name: "next", open: true }, 3 * MINUTE);
    expect(world.until).not.toBeNull();
  });

  it("closes a microphone that opens after it was released", async () => {
    const { hold, world, openStreams } = setup();
    const opening = hold.hold();
    hold.release();
    expect(await opening).toBeNull();
    expect(world.until).toBeNull();
    expect(openStreams()).toEqual([]);
  });

  it("moves to a headset that connects, without starting the time again", async () => {
    const { hold, world, openStreams, passTo } = setup();
    await hold.hold();
    await Promise.resolve();
    passTo(3);
    await hold.microphonesChanged();
    expect(openStreams().map((stream) => stream.name)).toEqual(["built-in"]);
    world.microphone = "headset";
    await hold.microphonesChanged();
    expect(openStreams().map((stream) => stream.name)).toEqual(["headset"]);
    expect(world.until).toBe(10 * MINUTE);
  });

  it("ends when the held microphone disappears", async () => {
    const { hold, world, streams, passTo } = setup();
    await hold.hold();
    streams[0].open = false;
    passTo(1);
    expect(world.until).toBeNull();
  });
});
