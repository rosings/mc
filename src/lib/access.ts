import { supabase } from "./supabase";

/*
 * Security record of the browsers and IP addresses each account is used from (see
 * supabase/migrations/20261224000000_access_tracking.sql).
 * Only reads what the browser offers without a permission prompt. The server adds the IP
 * address and user agent from the request itself, and also records access whenever a test is
 * saved, in case this call is never made (20261226000000_access_from_attempts.sql).
 */

const DEVICE_KEY = "deca-mc:device";
const LAST_KEY = (uid: string) => `deca-mc:access:${uid}`;
/** Activity closer together than this counts as one visit. */
const VISIT_GAP_MS = 30 * 60_000;
/** How often an open, visible tab checks whether a new visit is due. */
const CHECK_MS = 5 * 60_000;
const DETAILS_TIMEOUT_MS = 3000;

/** Not in TypeScript's DOM types: Chromium-only. */
interface ExtraNavigator {
  deviceMemory?: number;
  userAgentData?: { getHighEntropyValues(hints: string[]): Promise<Record<string, unknown>> };
}

/** A random id for this browser, kept across sign-outs. */
function deviceId(): string {
  let id = localStorage.getItem(DEVICE_KEY);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(DEVICE_KEY, id);
  }
  return id;
}

function gpu(): string | undefined {
  const gl = document.createElement("canvas").getContext("webgl");
  if (!gl) return undefined;
  const ext = gl.getExtension("WEBGL_debug_renderer_info");
  const name = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  return name;
}

async function deviceDetails(): Promise<Record<string, unknown>> {
  const nav = navigator as Navigator & ExtraNavigator;
  const hints = await nav.userAgentData
    ?.getHighEntropyValues(["architecture", "bitness", "model", "platformVersion", "fullVersionList"])
    .catch(() => undefined);
  return {
    platform: nav.platform,
    hints,
    languages: nav.languages,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    screen: `${screen.width}x${screen.height}`,
    pixelRatio: window.devicePixelRatio,
    colorDepth: screen.colorDepth,
    touchPoints: nav.maxTouchPoints,
    cpuCores: nav.hardwareConcurrency,
    memoryGb: nav.deviceMemory,
    gpu: gpu(),
    cookies: nav.cookieEnabled,
  };
}

/** The browser's details, or whatever error stopped them: they must never hold up recording the visit. */
function safeDetails(): Promise<Record<string, unknown>> {
  const timeout = new Promise<Record<string, unknown>>((resolve) =>
    setTimeout(() => resolve({ error: "timed out" }), DETAILS_TIMEOUT_MS),
  );
  return Promise.race([deviceDetails().catch((e: unknown) => ({ error: String(e).slice(0, 200) })), timeout]);
}

let recording = false;

/** Records a visit if one is due. Never throws: a failure must not affect the site. */
async function recordAccess(uid: string): Promise<void> {
  if (recording) return;
  recording = true;
  try {
    const since = Date.now() - Number(localStorage.getItem(LAST_KEY(uid)));
    if (since >= 0 && since < VISIT_GAP_MS) return;
    const { error } = await supabase.rpc("record_access", { p_device: deviceId(), p_details: await safeDetails() });
    if (error) throw error;
    localStorage.setItem(LAST_KEY(uid), String(Date.now()));
  } catch (e) {
    console.warn("[access]", e);
  } finally {
    recording = false;
  }
}

/**
 * Records the user's visits until the returned function is called. Tabs can stay open for days,
 * so this also checks when the tab is shown again and regularly while it is visible.
 */
export function trackAccess(uid: string): () => void {
  const check = () => {
    if (document.visibilityState === "visible") void recordAccess(uid);
  };
  void recordAccess(uid);
  document.addEventListener("visibilitychange", check);
  const timer = setInterval(check, CHECK_MS);
  return () => {
    document.removeEventListener("visibilitychange", check);
    clearInterval(timer);
  };
}
