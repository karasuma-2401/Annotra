const { test, expect } = require("@playwright/test");
const { setup } = require("./team-fixture.cjs");

test("prefetches next pair images and reuses client cache when switching back", async ({
  page,
}) => {
  test.setTimeout(60000);
  await setup(page);
  await expect(page.locator(".viewer image")).toHaveCount(2);

  // Wait briefly for background prefetch of the next pair to complete
  await page.waitForTimeout(400);

  const imageRequests = [];
  const onRequest = (req) => {
    if (req.url().includes("/api/image/")) {
      imageRequests.push(req.url());
    }
  };
  page.on("request", onRequest);

  const firstId = (await page.locator(".task-id").textContent()).trim();
  await page.getByRole("button", { name: "Sau", exact: true }).click();
  await expect(page.locator(".task-id")).not.toHaveText(firstId);
  await expect(page.locator(".viewer image")).toHaveCount(2);
  const secondId = (await page.locator(".task-id").textContent()).trim();

  // Navigating back to the first pair must reuse cached blobs (0 requests for firstId)
  imageRequests.length = 0;
  await page.getByRole("button", { name: "Trước", exact: true }).click();
  await expect(page.locator(".task-id")).toHaveText(firstId);
  await expect(page.locator(".viewer image")).toHaveCount(2);
  expect(
    imageRequests.filter((u) => u.includes("/api/image/" + firstId + "/")),
  ).toEqual([]);

  // Navigating forward to the second pair again must also hit cache (0 requests for secondId)
  imageRequests.length = 0;
  await page.getByRole("button", { name: "Sau", exact: true }).click();
  await expect(page.locator(".task-id")).toHaveText(secondId);
  await expect(page.locator(".viewer image")).toHaveCount(2);
  expect(
    imageRequests.filter((u) => u.includes("/api/image/" + secondId + "/")),
  ).toEqual([]);
});
