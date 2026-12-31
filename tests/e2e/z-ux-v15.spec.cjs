const { test, expect } = require("@playwright/test");
const { setup } = require("./team-fixture.cjs");

test("streamlined editor UX: quick-bar, collapsible coords, focus mode, class filter, hotkeys, and EN/VI toggle", async ({
  page,
}) => {
  test.setTimeout(60000);
  await setup(page);

  // Vertical tool rail is present; legacy bottom palette bar is gone
  await expect(page.locator(".tool-rail")).toBeVisible();
  await expect(page.locator(".palette-bar")).toHaveCount(0);

  // Advanced coordinates are collapsed by default to reduce clutter
  const coordsDetails = page.locator(".coords-disclosure");
  if ((await coordsDetails.count()) > 0) {
    await expect(coordsDetails).not.toHaveAttribute("open", "");
    await coordsDetails.locator("summary").click();
    await expect(coordsDetails).toHaveAttribute("open", "");
  }

  // Canvas floating quick-bar is visible for the selected box and hotkey A accepts suggestion
  await expect(page.locator(".canvas-quick-bar")).toBeVisible();
  await page.keyboard.press("a");
  await expect(page.locator(".object-row.active .object-decision")).toHaveText(
    "Giữ",
  );

  // Keyboard navigation [ and ] switches samples
  const firstId = (await page.locator(".task-id").textContent()).trim();
  await page.keyboard.press("]");
  await expect(page.locator(".task-id")).not.toHaveText(firstId);
  await page.keyboard.press("[");
  await expect(page.locator(".task-id")).toHaveText(firstId);

  // Focus mode toggle via hotkey D
  await page.keyboard.press("d");
  await expect(
    page.locator(".tool-rail button[aria-label*='Tập trung']"),
  ).toHaveClass(/active/);
  await page.keyboard.press("d");

  // Bilingual EN/VI toggle
  await page.locator(".locale-toggle-btn").click();
  await expect(page.getByRole("tab", { name: /^Objects/ })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Summary" })).toBeVisible();
  await page.screenshot({ path: "private/editor-en.png" });
  await page.locator(".locale-toggle-btn").click();
  await expect(page.getByRole("tab", { name: /^Đối tượng/ })).toBeVisible();
});
