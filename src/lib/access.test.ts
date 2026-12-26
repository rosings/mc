import { afterEach, beforeEach, expect, it, vi } from "vitest";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("./supabase", () => ({ supabase: { rpc } }));

import { trackAccess } from "./access";

const MIN = 60_000;
let doc: EventTarget & { visibilityState: string; createElement: () => unknown };
let stop: () => void;

beforeEach(() => {
  vi.useFakeTimers();
  rpc.mockReset().mockResolvedValue({ error: null });
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  });
  doc = Object.assign(new EventTarget(), {
    visibilityState: "visible",
    createElement: () => ({ getContext: () => null }),
  });
  vi.stubGlobal("document", doc);
  vi.stubGlobal("window", { devicePixelRatio: 1 });
  vi.stubGlobal("screen", { width: 1, height: 1, colorDepth: 24 });
});

afterEach(() => {
  stop();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("records on load, then every 30 minutes while the tab stays open", async () => {
  stop = trackAccess("u");
  await vi.advanceTimersByTimeAsync(29 * MIN);
  expect(rpc).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(7 * MIN);
  expect(rpc).toHaveBeenCalledTimes(2);
});

it("skips hidden tabs and records when one is shown again", async () => {
  stop = trackAccess("u");
  await vi.advanceTimersByTimeAsync(0);
  doc.visibilityState = "hidden";
  await vi.advanceTimersByTimeAsync(120 * MIN);
  expect(rpc).toHaveBeenCalledTimes(1);
  doc.visibilityState = "visible";
  doc.dispatchEvent(new Event("visibilitychange"));
  await vi.advanceTimersByTimeAsync(0);
  expect(rpc).toHaveBeenCalledTimes(2);
});

it("retries after a failure and stops when told to", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  rpc.mockResolvedValueOnce({ error: new Error("offline") });
  stop = trackAccess("u");
  await vi.advanceTimersByTimeAsync(6 * MIN);
  expect(rpc).toHaveBeenCalledTimes(2);
  stop();
  await vi.advanceTimersByTimeAsync(120 * MIN);
  expect(rpc).toHaveBeenCalledTimes(2);
});
