const { setup } = require("./team-fixture.cjs");
const { test, expect } = require("@playwright/test");
test("workspace, saved layout, comparison and inbox", async ({ page }) => {
  test.setTimeout(95000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await setup(page);
  const button = (name) => page.getByRole("button", { name });
  await button(/^Công việc/).click();
  await expect(
    page.getByRole("heading", { name: "Công việc của tôi" }),
  ).toBeVisible();
  const viewport = page.viewportSize();
  await page.setViewportSize({ width: 1280, height: 720 });
  const dashboard = page.locator(".ws-dash-dialog");
  await expect(dashboard.getByRole("progressbar")).toBeVisible();
  await expect(button("Đóng bảng công việc")).toBeInViewport();
  expect(
    await dashboard.evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1);
  await page.screenshot({ path: "private/dashboard-laptop.png" });
  await button("Đóng bảng công việc").click();
  await expect(button(/^Công việc/)).toBeFocused();
  await page.setViewportSize(viewport);
  await button(/Hiện danh sách phân công/).click();
  const search = page.getByLabel("Tìm mã ảnh", { exact: true });
  await search.fill("no-match-xyz");
  await expect(page.locator(".queue-item")).toHaveCount(0);
  await button("Xóa tìm kiếm").click();
  await expect(search).toHaveValue("");
  await expect(page.locator(".queue-item[aria-current=true]")).toHaveCount(1);
  await page.reload();
  await expect(button(/Ẩn danh sách phân công/)).toBeVisible();
  await button(/Ẩn danh sách phân công/).click();
  await page.getByRole("tab", { name: "Tổng kết" }).click();
  const notes = page.getByPlaceholder("Ghi chú mẫu");
  for (const label of ["first revision", "second revision"]) {
    const saved = page.waitForResponse(
      (r) => r.request().method() === "PUT" && r.url().includes("/api/task/"),
    );
    await notes.fill(label);
    expect((await saved).ok()).toBeTruthy();
  }
  await button(/^Phiên bản$/).click();
  await page.getByRole("tab", { name: /So sánh/ }).click();
  await expect(page.locator(".cmp-viewer image")).toHaveCount(2);
  await expect(page.locator(".cmp-viewer").first()).toContainText(/TRƯỚC/i);
  await expect(page.locator(".cmp-viewer").last()).toContainText(/SAU/i);
  await button("Phóng to").click();
  await page.screenshot({ path: "private/compare-check.png" });
  await page.keyboard.press("Escape");
  await expect(page.locator(".wf-dialog")).toBeHidden();
  await button(/^Thông báo/).click();
  await expect(button("Làm mới thông báo")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.screenshot({ path: "private/workspace-check.png" });
  expect(errors).toEqual([]);
});
