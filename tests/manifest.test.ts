import { existsSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";
import metadata from "../package.json";
import manifest from "../public/manifest.json";

test("发布版本在软件包、锁文件和扩展清单中保持一致", () => {
  const lock = JSON.parse(
    readFileSync(new URL("../package-lock.json", import.meta.url), "utf-8"),
  );
  expect(manifest.version).toBe(metadata.version);
  expect(lock).toMatchObject({
    version: metadata.version,
    packages: { "": { version: metadata.version } },
  });
});

test("MV3 清单声明两个页面入口和模块 worker", () => {
  expect(manifest).toMatchObject({
    manifest_version: 3,
    background: { service_worker: "service-worker.js", type: "module" },
  });
  expect(manifest.permissions).toEqual([
    "storage",
    "contextMenus",
    "activeTab",
    "favicon",
  ]);
  expect(manifest).not.toHaveProperty("host_permissions");
  expect(manifest).not.toHaveProperty("content_scripts");

  const pages = [
    manifest.chrome_url_overrides.newtab,
    manifest.action.default_popup,
  ];
  expect(new Set(pages).size).toBe(2);

  for (const page of pages) {
    expect(existsSync(new URL(`../${page}`, import.meta.url)), page).toBe(true);
  }
});
