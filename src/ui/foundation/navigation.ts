export interface NavigationItem {
  key: string;
  label: string;
  href: string;
  description?: string;
  disabled?: boolean;
  external?: boolean;
  /** App icon image (CY Apps Icon Family) shown instead of the line icon. */
  iconSrc?: string;
}

export interface NavigationGroup {
  key: string;
  label?: string;
  dividerBefore?: boolean;
  /** The person may put the items in their own order (業務模組 only, user 2026-12-30). */
  sortable?: boolean;
  items: readonly NavigationItem[];
}

export function findNavigationItem(
  groups: readonly NavigationGroup[],
  key: string,
): NavigationItem | undefined {
  for (const group of groups) {
    const item = group.items.find((candidate) => candidate.key === key);
    if (item) return item;
  }
  return undefined;
}
