import { registerLogoutCleanup } from "../../shared/session";
import { api } from "./api";

const MAX_CACHED_IMAGES = 24;

const cache = new Map<string, string>();
const inflight = new Map<string, Promise<string>>();
const pinned = new Set<string>();

function makeKey(
  project: string,
  actor: string,
  taskId: string,
  side: string,
): string {
  return `${project}\0${actor}\0${taskId}\0${side}`;
}

function touch(key: string, url: string) {
  cache.delete(key);
  cache.set(key, url);
}

function evictIfNeeded() {
  if (cache.size <= MAX_CACHED_IMAGES) return;
  for (const [k, url] of cache) {
    if (cache.size <= MAX_CACHED_IMAGES) break;
    if (pinned.has(k)) continue;
    cache.delete(k);
    URL.revokeObjectURL(url);
  }
}

export function getCachedImage(
  project: string,
  actor: string,
  taskId: string,
  side: string,
): string | undefined {
  const key = makeKey(project, actor, taskId, side);
  const hit = cache.get(key);
  if (hit) {
    touch(key, hit);
  }
  return hit;
}

export function pinTaskImages(
  project: string,
  actor: string,
  taskId: string,
  sides: string[],
) {
  for (const side of sides) {
    pinned.add(makeKey(project, actor, taskId, side));
  }
}

export function unpinTaskImages(
  project: string,
  actor: string,
  taskId: string,
  sides: string[],
) {
  for (const side of sides) {
    pinned.delete(makeKey(project, actor, taskId, side));
  }
  evictIfNeeded();
}

export function loadImage(
  project: string,
  actor: string,
  taskId: string,
  side: string,
  pin = false,
): Promise<string> {
  const key = makeKey(project, actor, taskId, side);
  if (pin) pinned.add(key);

  const hit = cache.get(key);
  if (hit) {
    touch(key, hit);
    return Promise.resolve(hit);
  }

  const pending = inflight.get(key);
  if (pending) return pending;

  const job = (
    api(
      "/image/" + encodeURIComponent(taskId) + "/" + encodeURIComponent(side),
    ) as Promise<string>
  )
    .then((url) => {
      inflight.delete(key);
      const prev = cache.get(key);
      if (prev && prev !== url) {
        URL.revokeObjectURL(prev);
      }
      touch(key, url);
      evictIfNeeded();
      return url;
    })
    .catch((err) => {
      inflight.delete(key);
      throw err;
    });

  inflight.set(key, job);
  return job;
}

export function prefetchTaskImages(
  project: string,
  actor: string,
  tasks: { id: string; sides?: string[] }[],
) {
  for (const item of tasks) {
    const sides = item.sides?.length ? item.sides : ["before", "after"];
    for (const side of sides) {
      const key = makeKey(project, actor, item.id, side);
      if (cache.has(key) || inflight.has(key)) continue;
      void loadImage(project, actor, item.id, side, false).catch(() => {});
    }
  }
}

export function clearImageCache() {
  for (const url of cache.values()) {
    URL.revokeObjectURL(url);
  }
  cache.clear();
  inflight.clear();
  pinned.clear();
}

registerLogoutCleanup(clearImageCache);
