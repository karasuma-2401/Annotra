const { login, pickSelect, setup } = require("./team-fixture.cjs");
const { test, expect } = require("@playwright/test");
test("review and handoff", async ({ page }) => {
  test.setTimeout(90000);
  await setup(page);
  await page
    .locator(".inspector")
    .getByRole("button", { name: "Giữ gợi ý" })
    .click();
  await pickSelect(page, page.getByLabel("Đối tượng cứu hộ"), "true");
  await pickSelect(page, page.getByLabel("Nguồn gốc"), "true");
  await pickSelect(page, page.getByLabel("Che khuất"), "none");
  await page.getByRole("tab", { name: "Tổng kết" }).click();
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Xem yêu cầu và kết luận" }).click();
  await pickSelect(page, page.getByLabel("Kết quả sinh"), "valid");
  await page.getByRole("button", { name: "Nộp và tiếp" }).click();
  await expect(page.locator(".task-id")).not.toHaveText("R2561");
  await page.getByText("Đăng xuất").click();
  await page.locator(".gateway input").first().waitFor();
  await login(page, "bob");
  await expect(page.locator(".review-bar")).toBeVisible();
  await page.getByRole("button", { name: "So sánh Bước 1" }).click();
  await expect(
    page.getByRole("button", { name: "So sánh Bước 1" }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.screenshot({ path: "private/review-step2.png" });
  await page.getByRole("tab", { name: "Tổng kết" }).click();
  await expect(
    page.getByPlaceholder("Kết luận / lý do sửa bước 2"),
  ).toBeVisible();
});
