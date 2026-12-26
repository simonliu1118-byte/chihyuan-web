import { useEffect, type DetailedHTMLProps, type HTMLAttributes } from "react";
import { THEME_COOKIE } from "../foundation/ThemeToggle";

/**
 * 系統／淺色／深色 switch: the shared CYID Web Component `<cy-theme-switch>` (CYID docs/SHARED_THEME_SWITCH.md), loaded at
 * runtime through the same-origin `/_cyid/ui/theme-switch/v1.js` forward. It must be a direct child of `<cy-account-menu>`:
 * the account menu shows it left of the button on desktop and in its 「外觀」 row on phones.
 */
const THEME_SWITCH_MODULE = "/_cyid/ui/theme-switch/v1.js";
let themeSwitchLoad: Promise<unknown> | null = null;
function loadThemeSwitch(): Promise<unknown> {
  if (typeof window === "undefined" || customElements.get("cy-theme-switch")) return Promise.resolve();
  themeSwitchLoad ??= import(/* @vite-ignore */ THEME_SWITCH_MODULE).catch(() => { themeSwitchLoad = null; });
  return themeSwitchLoad;
}

declare module "react" {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace JSX {
    interface IntrinsicElements {
      "cy-theme-switch": DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement> & { cookie?: string; variant?: "auto" | "segmented" | "button" };
    }
  }
}

export function ThemeSwitch() {
  useEffect(() => { void loadThemeSwitch(); }, []);
  return <cy-theme-switch slot="appearance" cookie={THEME_COOKIE} />;
}
