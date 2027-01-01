const { expect } = require("@playwright/test");
const password = "Fixture-Studio-Only-2026";
let seeded = false;
const savedCookies = new Map();
async function login(page, name, code) {
  if (!code && savedCookies.has(name)) {
    await page.context().addCookies(savedCookies.get(name));
    await page.goto("/");
    const ok = await page
      .locator("header")
      .waitFor({ timeout: 2000 })
      .then(() => true)
      .catch(() => false);
    if (ok) return;
    savedCookies.delete(name);
  }
  await page.goto("/");
  if (code) await page.getByText("Tôi có mã mời").click();
  const input = page.locator("[name=name]");
  await input.waitFor();
  if (!(await input.getAttribute("readonly")) && (await input.isEditable()))
    await input.fill(name);
  if (code) await page.locator("[name=invite]").fill(code);
  await page.locator("[name=password]").fill(password);
  await page.locator("form .rt-Button").click();
  await page.locator("header").waitFor({ timeout: 6000 });
  if (!code) {
    savedCookies.set(name, await page.context().cookies());
  }
}
async function activateByLink(page, link, expectedName) {
  await page.goto(link);
  await expect(page.locator(".entry-invite-pill")).toContainText(expectedName);
  await expect(page.locator("[name=name]")).toHaveValue(expectedName);
  await expect(page.locator("[name=name]")).toHaveAttribute("readonly", "");
  expect(await page.evaluate(() => window.location.hash)).toBe("");
  await page.locator("[name=password]").fill(password);
  await page.locator("form .rt-Button").click();
  await page.locator("header").waitFor({ timeout: 6000 });
}
async function pickSelect(page, trigger, value) {
  await trigger.click();
  const popover = page.locator(".cselect-popover").last();
  await popover.waitFor({ state: "visible" });
  const opt = popover.locator(`[role="option"][data-value="${value}"]`);
  await opt.click();
}

async function logoutUser(page) {
  const adminMenu = page.locator(".admin-user-btn");
  if (await adminMenu.isVisible().catch(() => false)) {
    await adminMenu.click();
  }
  await page.getByText("Đăng xuất", { exact: true }).click();
  await page.locator(".gateway input").first().waitFor();
}
async function setup(page, asUser = "alice") {
  if (seeded) {
    await login(page, asUser);
    return;
  }
  await page.goto("/");
  await page.locator(".gateway input").first().waitFor();
  await page.screenshot({
    path: (await page.locator("[name=name]").isEditable())
      ? "private/login.png"
      : "private/setup.png",
  });
  await login(page, "admin");
  if ((await page.locator(".person").count()) === 0) {
    await page.waitForSelector("tbody tr");
    if (!(await page.locator(".person").count())) {
      await page.locator("summary").click();
      // Single invite activated via 1-click invite link
      await page.locator("[name=name]").fill("alice");
      await page.getByRole("button", { name: "Tạo link mời" }).click();
      await expect(page.locator(".ticket code").first()).toContainText(
        "alice /",
      );
      const aliceLink = await page
        .locator(".ticket-link-preview")
        .first()
        .getAttribute("title");
      const alicePage = await page
        .context()
        .browser()
        .newPage({ baseURL: "http://127.0.0.1:18761" });
      await activateByLink(alicePage, aliceLink, "alice");
      await alicePage.close();
      await page.getByText("Ẩn mã").click();

      // Single invite activated via manual fallback
      await page.locator("[name=name]").fill("bob");
      await page.getByRole("button", { name: "Tạo link mời" }).click();
      await expect(page.locator(".ticket code").first()).toContainText("bob /");
      const bobCode = (
        await page.locator(".ticket code").first().textContent()
      ).split(" / ")[1];
      const bobPage = await page
        .context()
        .browser()
        .newPage({ baseURL: "http://127.0.0.1:18761" });
      await login(bobPage, "bob", bobCode);
      await bobPage.close();
      await page.getByText("Ẩn mã").click();

      // Batch invite multiple members at once and activate via 1-click links
      const batchNames = ["minh", "thao", "thanh", "phuong"];
      await page.locator("[name=name]").fill(batchNames.join(", "));
      await page.getByRole("button", { name: "Tạo link mời" }).click();
      await expect(page.locator(".ticket-item")).toHaveCount(batchNames.length);
      for (let i = 0; i < batchNames.length; i++) {
        const name = batchNames[i];
        const link = await page
          .locator(".ticket-item")
          .nth(i)
          .locator(".ticket-link-preview")
          .getAttribute("title");
        const memberPage = await page
          .context()
          .browser()
          .newPage({ baseURL: "http://127.0.0.1:18761" });
        await activateByLink(memberPage, link, name);
        await memberPage.close();
      }
      await page.getByText("Ẩn mã").click();

      await page.locator("summary").click();
      await page.getByLabel("Làm mới").click();
      await page.getByLabel("Chọn tất cả").check();
      await pickSelect(page, page.getByLabel("Người 1", { exact: true }), "alice");
      await pickSelect(page, page.getByLabel("Người 2", { exact: true }), "bob");
      await page.getByText("Giao việc", { exact: true }).click();
      await expect(page.getByRole("status").first()).toContainText("Đã giao");
      await page.screenshot({ path: "private/dashboard.png" });
    }
  }
  seeded = true;
  if (asUser === "admin") return;
  await logoutUser(page);
  await login(page, asUser);
}
module.exports = { login, logoutUser, pickSelect, activateByLink, setup };
