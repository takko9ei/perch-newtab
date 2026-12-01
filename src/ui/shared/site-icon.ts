import { readFavicon } from "../../chrome/favicon-api";
import { parseBookmarkUrl } from "../../domain/state";
import type { Bookmark } from "../../domain/state";

export function displaySiteIcon(
  element: HTMLElement,
  { title, url, icon }: Pick<Bookmark, "title" | "url" | "icon">,
) {
  const hostname = parseBookmarkUrl(url)?.hostname.replace(/^www\./iu, "");
  const initial =
    Array.from(hostname || title.trim())[0]?.toLocaleUpperCase() || "?";
  const placeholder = document.createElement("span");
  placeholder.className = "site-icon-mark";
  placeholder.textContent = initial;
  element.classList.add("site-icon");
  element.setAttribute("aria-hidden", "true");
  element.replaceChildren(placeholder);

  async function display(source: string | undefined): Promise<boolean> {
    if (element.firstChild !== placeholder || !source) return false;
    const image = new Image();
    image.alt = "";
    image.draggable = false;
    image.src = source;
    try {
      await image.decode();
    } catch {
      return false;
    }
    if (element.firstChild === placeholder) element.replaceChildren(image);
    return true;
  }

  void (async () => {
    if (icon && (await display(icon.dataUrl))) return;
    if (element.firstChild === placeholder && hostname) {
      await display(await readFavicon(url));
    }
  })();
}
