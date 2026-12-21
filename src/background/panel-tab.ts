// Feature 1 (docs/FEATURES-v0.2.md): the tab whose page shows the results panel next to the profile,
// and that profile. Kept in storage.session like the capture tab (capture-tab.ts): a restarted
// background still knows where the panel is, and a browser restart forgets it.
import { ext } from "../ext";

export const PANEL_KEY = "panel.v1";
export type Panel = { tabId: number; profileKey: string };

export async function panelTab(): Promise<Panel | null> {
  try {
    const value = (await ext.storage.session.get(PANEL_KEY))[PANEL_KEY] as Panel | undefined;
    return value && typeof value.tabId === "number" && typeof value.profileKey === "string" ? value : null;
  } catch {
    return null;
  }
}

export async function setPanelTab(panel: Panel | null): Promise<void> {
  try {
    if (panel === null) await ext.storage.session.remove(PANEL_KEY);
    else await ext.storage.session.set({ [PANEL_KEY]: panel });
  } catch {
    // No storage: the panel shows until its page goes, and is not redrawn after a restart.
  }
}
