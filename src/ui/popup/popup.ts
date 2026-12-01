import {
  openManagement,
  readCurrentPage,
  unsupportedPage,
} from "../../chrome/quick-save";
import { stateClient } from "../../chrome/state-api";
import { findDuplicateMessage } from "../../domain/duplicates";
import { maxTitleLength, parseBookmarkUrl } from "../../domain/state";
import type { PerchState, StateResult } from "../../domain/state";
import { displayCategoryOptions } from "../shared/categories";
import { displaySiteIcon } from "../shared/site-icon";

const heading = document.querySelector("#popup-title")!;
const pageRow = document.querySelector<HTMLElement>("#current-page")!;
const pageUrl = document.querySelector<HTMLElement>("#page-url")!;
const icon = document.querySelector<HTMLElement>("#page-icon")!;
const form = document.querySelector<HTMLFormElement>("#save-page")!;
const title = document.querySelector<HTMLInputElement>("#page-title")!;
const category = document.querySelector<HTMLSelectElement>("#page-category")!;
const save = document.querySelector<HTMLButtonElement>("#save")!;
const status = document.querySelector<HTMLElement>("#status")!;
const management =
  document.querySelector<HTMLButtonElement>("#open-management")!;
const closeFeedback =
  document.querySelector<HTMLButtonElement>("#close-feedback")!;

let state: PerchState | undefined;
let page: Awaited<ReturnType<typeof readCurrentPage>>;
let busy = false;
let saved = false;
let displayedIcon: string | undefined;

function updateIcon() {
  if (!page) return;
  const custom = state?.bookmarks.find(
    ({ url, icon }) => icon && parseBookmarkUrl(url)?.href === page?.url,
  )?.icon;
  if (icon.childElementCount && custom?.dataUrl === displayedIcon) return;
  displayedIcon = custom?.dataUrl;
  displaySiteIcon(icon, { ...page, icon: custom });
}

function updateSave() {
  const duplicate = state && page && findDuplicateMessage(state, page.url);
  save.disabled = busy || saved || !state || !page || Boolean(duplicate);
  title.disabled = category.disabled = busy || saved;
  status.textContent = saved ? "已保存到新标签页收藏。" : duplicate || "";
}

function receive(result: StateResult) {
  if (!result.ok) {
    status.textContent = result.message;
    return;
  }
  if (state && result.state.revision <= state.revision) return;
  state = result.state;
  displayCategoryOptions(category, state.categories, category.value);
  updateIcon();
  updateSave();
}

async function initialize() {
  status.textContent = "正在读取当前网页…";
  page = await readCurrentPage();
  if (!page) {
    status.textContent = unsupportedPage;
    return;
  }

  pageUrl.textContent = pageUrl.title = page.url;
  pageRow.hidden = false;
  updateIcon();
  title.value = page.title;
  title.maxLength = maxTitleLength;
  form.hidden = false;
  stateClient.subscribe(receive);
  receive(await stateClient.read());
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!page || save.disabled) return;
  const bookmark = {
    id: crypto.randomUUID(),
    title: title.value,
    url: page.url,
    categoryId: category.value || null,
  };
  busy = true;
  updateSave();
  const result = await stateClient.execute({ type: "save-page", bookmark });
  busy = false;
  saved = result.ok;
  updateSave();
  if (result.ok) receive(result);
  else {
    status.textContent = result.message;
    if (result.code === "duplicate") {
      save.disabled = true;
      void stateClient.read().then((latest) => {
        receive(latest);
        if (latest.ok) updateSave();
      });
    }
  }
  if (
    document.activeElement === document.body ||
    document.activeElement?.matches("#save-page :disabled")
  ) {
    (save.disabled ? management : save).focus();
  }
});

management.addEventListener("click", async () => {
  try {
    await openManagement();
    window.close();
  } catch {
    status.textContent = "暂时无法打开管理页面，请重试。";
  }
});

const feedback =
  new URLSearchParams(location.hash.slice(1)).get("feedback") ??
  history.state?.feedback;
if (typeof feedback === "string") {
  history.replaceState({ feedback }, "", location.pathname);
  heading.textContent = "收藏提示";
  status.textContent = feedback;
  closeFeedback.hidden = false;
  closeFeedback.addEventListener("click", () => window.close());
} else {
  void initialize().catch(() => {
    status.textContent = "暂时无法读取当前网页，请重新打开弹窗。";
  });
}
