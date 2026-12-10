/**
 * Printing that also works inside the Android app, where window.print() does
 * nothing: there the app's own bridge sends the page to Android printing.
 */
type AndroidBridge = { printPage?: (title: string) => void; printHtml?: (html: string, title: string) => void };

function bridge(): AndroidBridge | null {
  if (typeof window === "undefined") return null;
  return ((window as unknown as { ItekadeckAndroid?: AndroidBridge }).ItekadeckAndroid ?? null) as AndroidBridge | null;
}

export function printPage() {
  const b = bridge();
  if (b?.printPage) b.printPage(document.title || "Itekadeck");
  else window.print();
}

/** Prints a whole HTML document. Returns false when nothing could be opened. */
export function printHtml(html: string, title: string) {
  const b = bridge();
  if (b?.printHtml) {
    b.printHtml(html, title);
    return true;
  }
  const w = window.open("", "_blank", "width=420,height=640");
  if (!w) return false;
  w.document.open();
  w.document.write(html);
  w.document.close();
  w.focus();
  setTimeout(() => w.print(), 250);
  return true;
}

/** Running inside the Itekadeck Android app or Windows/Mac/Linux program (already installed). */
export function inInstalledShell() {
  return typeof navigator !== "undefined" && /ItekadeckAndroid|ItekadeckDesktop|Electron\//.test(navigator.userAgent);
}
