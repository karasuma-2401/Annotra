const fs = require("node:fs");
const { chromium } = require("@playwright/test");
const assert = require("node:assert/strict");

async function run() {
  const [url, admin, member, dir] = JSON.parse(fs.readFileSync(0, "utf8"));
  const browser = await chromium.launch(
    process.platform === "win32" ? { channel: "msedge" } : {},
  );
  try {
    for (const value of [admin, member]) {
      const page = await browser.newPage({
        viewport: { width: 1366, height: 768 },
      });
      await page.context().addCookies([{ url, name: "rp_session", value }]);
      await page.goto(url);
      async function download(path, button) {
        const [file, response] = await Promise.all([
          page.waitForEvent("download"),
          page.waitForResponse(
            (r) => r.url() === url + "/api/" + path && r.ok(),
          ),
          button.click(),
        ]);
        const dest = dir + "/" + path + ".json";
        await file.saveAs(dest);
        assert(
          fs.readFileSync(dest).equals(await response.body()),
          path + " export changed server bytes",
        );
      }
      if (value === admin) {
        await page.locator(".insights-trigger").click();
        await page.locator(".insights-root [role=tab]").last().click();
        await download(
          "release",
          page
            .locator(".insights-export-actions")
            .getByRole("button", { name: "Tải tệp dữ liệu", exact: true }),
        );
        await page.keyboard.press("Escape");
        await page.locator(".pilot-trigger").click();
        await page.locator("#pilot-tab-decisions").click();
        await page.locator(".pilot-dialog [role=option]").first().waitFor();
        assert.equal(
          await page.locator(".pilot-dialog [role=option]").count(),
          3,
        );
        await page.locator("#pilot-tab-locked").click();
        await download(
          "locked",
          page.locator("#pilot-panel-locked .pilot-btn-primary").first(),
        );
      } else {
        await download(
          "export",
          page.getByRole("button", { name: /Xuất bản đã nộp/ }),
        );
      }
      await page.close();
    }
  } finally {
    await browser.close();
  }
}
run().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
