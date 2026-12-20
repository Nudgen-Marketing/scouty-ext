// Copy from a click (popup, plan panel, feedback form). Resolves true only once the browser has taken
// the words: a refused clipboard (the page not focused, a permission policy, no Clipboard API) is
// false, so the screen never says "Copied" for words that were not copied (2026-12-20).
export async function copyToClipboard(text: string): Promise<boolean> {
  const clipboard = globalThis.navigator?.clipboard;
  if (!text || !clipboard?.writeText) return false;
  try {
    await clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** After a failed copy: the words are selected, so the keyboard's copy takes them. */
export function selectText(node: Node | null | undefined): void {
  const selection = node?.ownerDocument?.getSelection?.();
  if (!node || !selection) return;
  selection.removeAllRanges();
  selection.selectAllChildren(node);
}
