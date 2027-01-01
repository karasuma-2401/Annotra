const { test, expect } = require("@playwright/test");
const { login } = require("./team-fixture.cjs");

test("admin keyboard navigation and revision-scoped merge drafts", async ({
  page,
}) => {
  test.setTimeout(55000);
  await page.setViewportSize({ width: 1280, height: 720 });
  await login(page, "admin");
  await page.locator(".admin-user-btn").click();
  await page.getByLabel("Giao diện tối", { exact: true }).click();
  await page.keyboard.press("Escape");
  await page.locator(".insights-trigger").click();
  const search = page.getByLabel("Tìm kiếm mẫu dữ liệu");
  await search.fill("R2561");
  const tabs = page.locator(".insights-panel [role=tab]");
  await tabs.first().focus();
  await page.keyboard.press("ArrowRight");
  await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Home");
  await expect(search).toHaveValue("R2561");
  await page.screenshot({ path: "private/reports-dark.png" });
  await page.keyboard.press("Escape");
  await expect(page.locator(".insights-trigger")).toBeFocused();
  let rev = 1;
  const draft = { view: "", status: "valid", notes: "", reason: "", boxes: [] };
  await page.route("**/api/decisions", (route) =>
    route.fulfill({
      json: [
        {
          id: "QA-1",
          a: "alice",
          b: "bob",
          mode: "assisted",
          batch: "QA",
          parents: [1, rev],
          left: draft,
          right: { ...draft, notes: "Reviewer", status: "ambiguous" },
          decision: null,
        },
      ],
    }),
  );
  await page.locator(".pilot-trigger").click();
  const decisions = page.locator("#pilot-tab-decisions");
  await decisions.click();
  const reason = page.locator("#pilot-decision-reason");
  await page
    .getByRole("radio", { name: /Chọn bên trái/ })
    .first()
    .click({ timeout: 6000 });
  await reason.fill("Kiểm tra phiên bản");
  await page.locator("#pilot-tab-locked").click();
  await decisions.click();
  await expect(reason).toHaveValue("Kiểm tra phiên bản");
  await page.screenshot({ path: "private/pilot-new.png" });
  rev = 2;
  await page
    .locator("#pilot-panel-decisions")
    .getByRole("button", { name: /Làm mới/ })
    .click({ timeout: 5000 });
  await expect(reason).toHaveValue("");
  await expect(
    page.getByRole("radio", { name: /Chọn bên trái/ }).first(),
  ).toHaveAttribute("aria-checked", "false");
  await page.keyboard.press("Escape");
  await expect(page.locator(".pilot-trigger")).toBeFocused();
});
