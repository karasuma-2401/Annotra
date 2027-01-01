const { test, expect } = require("@playwright/test");
const { login, setup } = require("./team-fixture.cjs");
test("admin reports, export and both editor themes", async ({ page }) => {
  test.setTimeout(105000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.name));
  await setup(page);
  const button = (name) => page.getByRole("button", { name, exact: true });
  await button("Giao diện tối").click();
  await page.screenshot({ path: "private/editor-dark.png" });
  await button("Giao diện sáng").click();
  await button("Phím tắt và hướng dẫn (?)").click();
  await expect(
    page.locator("h4").filter({ hasText: "Phím tắt" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await button("Mở chế độ toàn màn hình").click();
  await button("Thoát chế độ toàn màn hình (Esc)").click();
  await page.locator("header .at-trigger").click();
  await expect(page.locator("dialog[open]")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByText("Đăng xuất", { exact: true }).click();
  await page.locator(".gateway input").first().waitFor();
  await login(page, "admin");
  await page.locator(".person").first().waitFor();
  await page.screenshot({ path: "private/admin-light.png" });
  const ready = page.waitForResponse((r) => r.url().endsWith("/api/insights"));
  await page.locator(".insights-trigger").click();
  expect((await ready).status()).toBe(200);
  const tabs = page.locator(".insights-root [role=tab]");
  await expect(tabs).toHaveCount(6);
  await page.screenshot({ path: "private/reports.png" });
  const rect = await page.locator(".insights-panel").boundingBox();
  expect(rect.width).toBeGreaterThan(780);
  expect(rect.y + rect.height).toBeLessThanOrEqual(769);
  await page.keyboard.press("Escape");
  await expect(page.locator(".insights-panel")).toBeHidden();
  await page.locator(".insights-trigger").click();
  await tabs.first().waitFor();
  for (let i = 0; i < 6; i++) await tabs.nth(i).click();
  const download = page.waitForEvent("download", { timeout: 8000 });
  await page
    .locator(".insights-export-actions")
    .getByRole("button", { name: "Tải tệp dữ liệu", exact: true })
    .click();
  const file = await download;
  const json = JSON.parse(
    require("fs").readFileSync(await file.path(), "utf8"),
  );
  expect(json.sandbox).toBe(true);
  expect(json.records_sha256).toHaveLength(64);
  expect(errors).toEqual([]);
});
