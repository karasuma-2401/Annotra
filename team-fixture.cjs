const { expect } = require("@playwright/test");
const password = "Fixture-Studio-Only-2026";
async function login(page, name, code) {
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
}
async function setup(page) {
  await page.goto("/");
  await page.locator(".gateway input").first().waitFor();
  await page.screenshot({ path: await page.locator("[name=name]").isEditable() ? "private/login.png" : "private/setup.png" });
  await login(page, "admin");
  if ((await page.locator(".person").count()) === 0) {
    await page.waitForSelector("tbody tr");
    if (!(await page.locator(".person").count())) {
      await page.locator("summary").click();
      for (const name of ["alice", "bob", "minh", "thao", "thanh", "phuong"]) {
        await page.locator("[name=name]").fill(name);
        await page.getByText("Tạo mã mời").click();
        await expect(page.locator(".ticket code")).toContainText(name + " /");
        const code = (await page.locator(".ticket code").textContent()).split(
          " / ",
        )[1];
        const other = await page
          .context()
          .browser()
          .newPage({ baseURL: "http://127.0.0.1:18761" });
        await login(other, name, code);
        await other.close();
        await page.getByText("Ẩn mã").click();
      }
      await page.locator("summary").click();
      await page.getByLabel("Làm mới").click();
      await page.getByLabel("Chọn tất cả").check();
      await page.getByLabel("Người 1", { exact: true }).selectOption("alice");
      await page.getByLabel("Người 2", { exact: true }).selectOption("bob");
      await page.getByText("Giao việc", { exact: true }).click();
      await expect(page.getByRole("status").first()).toContainText("Đã giao");
      await page.screenshot({ path: "private/dashboard.png" });
    }
  }
  await page.getByText("Đăng xuất").click();
  await page.locator(".gateway input").first().waitFor();
  await login(page, "alice");
}
module.exports = { login, setup };
