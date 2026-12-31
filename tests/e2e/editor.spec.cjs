const { login, setup } = require("./team-fixture.cjs");
const { test, expect } = require("@playwright/test");
test("draw and save", async ({ page }) => {
  page.on("pageerror", (e) => console.error(e.message));
  test.setTimeout(90000);
  await setup(page);
  await expect(page.locator(".photo")).toHaveCount(2);
  const panels = page.locator(".viewer");
  await expect(panels.first()).toHaveAttribute("data-side", "before");
  await expect(panels.last()).toHaveAttribute("data-side", "after");
  expect((await panels.first().boundingBox()).x).toBeLessThan(
    (await panels.last().boundingBox()).x,
  );
  await page.screenshot({ path: "private/preview.png" });
  await page.getByRole("button", { name: "Sau", exact: true }).click();
  await expect(page.locator(".task-id")).not.toHaveText("R2561");
  await expect(page.locator(".task-id")).toHaveText(/.+/);
  await expect(page.locator(".viewer[data-side=before] .photo")).toBeVisible();
  await page.keyboard.press("b");
  await expect(page.locator(".photo.draw")).toHaveCount(2);
  let r = await page.locator(".photo").first().boundingBox();
  await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
  await page.mouse.down();
  await page.mouse.move(r.x + r.width / 2 + 70, r.y + r.height / 2 + 80, {
    steps: 5,
  });
  await page.mouse.up();
  await expect(
    page.locator(".photo").first().locator("[data-id]").first(),
  ).toBeVisible();
  await expect(page.locator(".message-text")).toContainText("Đã lưu");
  await page.reload();
  await page.getByRole("button", { name: "Sau", exact: true }).click();
  await expect(page.locator(".task-id")).not.toHaveText("R2561");
  await expect(
    page.locator(".photo").first().locator("[data-id]").first(),
  ).toBeVisible();
  await page.getByRole("tab", { name: "Tổng kết" }).click();
  const notes = page.getByPlaceholder("Ghi chú mẫu");
  const button = (name) => page.getByRole("button", { name, exact: true });
  await page.route("**/api/task/**", (route) =>
    route.request().method() === "PUT"
      ? route.abort("internetdisconnected")
      : route.continue(),
  );
  await notes.fill("offline pilot");
  await expect(button("Thử lưu lại")).toBeVisible();
  await expect(notes).toHaveValue("offline pilot");
  await page.unroute("**/api/task/**");
  await button("Thử lưu lại").click();
  await expect(page.locator(".message-text")).toContainText("Đã lưu");
  const other = await page.context().newPage();
  await other.goto("/");
  await other.getByRole("button", { name: "Sau", exact: true }).click();
  await other.getByRole("tab", { name: "Tổng kết" }).click();
  const remote = other.getByPlaceholder("Ghi chú mẫu");
  await expect(remote).toHaveValue("offline pilot");
  await remote.fill("new server revision");
  await expect(other.locator(".message-text")).toContainText("Đã lưu");
  await other.close();
  await notes.fill("local edit");
  await button("Tải bản máy chủ").click();
  await button("Hủy").click();
  await expect(notes).toHaveValue("local edit");
  await page.screenshot({ path: "private/conflict.png" });
  await button("Tải bản máy chủ").click();
  await button("Xác nhận tải bản máy chủ").click();
  await expect(notes).toHaveValue("new server revision");
  await notes.blur();
  await page.keyboard.press("g");
  await expect(page.locator(".photo path")).toHaveCount(4);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.screenshot({ path: "private/wide.png" });
});
