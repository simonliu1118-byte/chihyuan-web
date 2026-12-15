/**
 * Order of the registered Apps (V0.33.52). One saved list of application ids drives both the 已登記的系統 table
 * and the sidebar 「工具」 group. Pure functions only, shared by the Worker and the UI.
 */
export const APPLICATION_ORDER_MAX = 100;

export interface OrderableApplication {
  applicationId: string;
  /** The name shown to people: the Chinese name when registered, otherwise the system name. */
  name: string;
  /** The CY Web core entry; always first and never moved. */
  core: boolean;
  /** Has a web login (登入回跳網址); only these can be ordered. */
  web: boolean;
}

export interface OrderedApplicationRow<T extends OrderableApplication> {
  app: T;
  /** Core and non-web rows have fixed places and no drag handle. */
  draggable: boolean;
}

const collator = new Intl.Collator("zh-Hant");
const byName = (a: { name: string }, b: { name: string }) => collator.compare(a.name, b.name);

/** Saved order first, then the apps not in it, alphabetically by name. */
export function sortByApplicationOrder<T extends { applicationId: string; name: string }>(apps: readonly T[], saved: readonly string[]): T[] {
  const rank = new Map(saved.map((id, index) => [id, index]));
  const known = apps.filter(app => rank.has(app.applicationId)).sort((a, b) => rank.get(a.applicationId)! - rank.get(b.applicationId)!);
  const unknown = apps.filter(app => !rank.has(app.applicationId)).sort(byName);
  return [...known, ...unknown];
}

/** The 已登記的系統 table: core first, ordered web Apps, then Apps without a web login (alphabetical, fixed). */
export function orderRegisteredApplications<T extends OrderableApplication>(apps: readonly T[], saved: readonly string[]): OrderedApplicationRow<T>[] {
  const core = apps.filter(app => app.core).sort(byName);
  const web = sortByApplicationOrder(apps.filter(app => !app.core && app.web), saved);
  const fixed = apps.filter(app => !app.core && !app.web).sort(byName);
  return [
    ...core.map(app => ({ app, draggable: false })),
    ...web.map(app => ({ app, draggable: true })),
    ...fixed.map(app => ({ app, draggable: false })),
  ];
}

/** Moves one id inside the ordered list (drop or 上移/下移). Out-of-range or no-op moves return the list unchanged. */
export function moveApplication(ids: readonly string[], from: number, to: number): string[] {
  if (from === to || from < 0 || to < 0 || from >= ids.length || to >= ids.length) return [...ids];
  const next = [...ids];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved!);
  return next;
}

export function validApplicationOrder(value: unknown): value is string[] {
  return Array.isArray(value) && value.length <= APPLICATION_ORDER_MAX
    && value.every(id => typeof id === "string" && /^[A-Z0-9_-]{2,64}$/.test(id))
    && new Set(value).size === value.length;
}
