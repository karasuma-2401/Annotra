const { test, expect } = require("@playwright/test");
const { login, activateByLink, setup } = require("./team-fixture.cjs");

test("re-issue invite link for pending member and smart paste manual invite", async ({
  page,
}) => {
  test.setTimeout(60000);
  await setup(page);
  await page.getByText("Đăng xuất", { exact: true }).click();
  await page.locator(".gateway input").first().waitFor();
  await login(page, "admin");
  await page.locator(".person").first().waitFor();

  // Create two pending members in one go
  await page.locator(".invite-box summary").click();
  await page
    .locator(".invite-box [name=name]")
    .fill("invitecheck, invitepaste");
  await page.getByRole("button", { name: "Tạo link mời" }).click();
  await expect(page.locator(".ticket-item")).toHaveCount(2);

  const oldLink = await page
    .locator(".ticket-item")
    .filter({ hasText: "invitecheck" })
    .locator(".ticket-link-preview")
    .getAttribute("title");
  const pasteFullLink = await page
    .locator(".ticket-item")
    .filter({ hasText: "invitepaste" })
    .locator(".ticket-link-preview")
    .getAttribute("title");
  await page.getByText("Ẩn mã").click();

  // Pending member row shows "Gửi lại link" and issues a new link invalidating the old one
  const pendingRow = page.locator(".person").filter({ hasText: "invitecheck" });
  await expect(pendingRow.getByText("Chờ kích hoạt")).toBeVisible();
  await pendingRow.getByRole("button", { name: "Gửi lại link" }).click();
  await expect(page.locator(".ticket-item")).toHaveCount(1);
  const freshLink = await page
    .locator(".ticket-link-preview")
    .first()
    .getAttribute("title");
  expect(freshLink).not.toBe(oldLink);

  // Old link must fail, fresh link activates with only password
  const memberPage = await page
    .context()
    .browser()
    .newPage({ baseURL: "http://127.0.0.1:18761" });
  await memberPage.goto(oldLink);
  await expect(memberPage.locator(".entry-invite-pill")).toContainText(
    "invitecheck",
  );
  await memberPage.locator("[name=password]").fill("Fixture-Studio-Only-2026");
  await memberPage.locator("form .rt-Button").click();
  await expect(memberPage.locator(".entry-alert")).toBeVisible();

  await activateByLink(memberPage, freshLink, "invitecheck");
  await memberPage.close();

  // Manual fallback: pasting the full invite link into the code input auto-fills username + extracts code, and eye toggle reveals it
  const pastePage = await page
    .context()
    .browser()
    .newPage({ baseURL: "http://127.0.0.1:18761" });
  await pastePage.goto("/");
  await pastePage.getByText("Tôi có mã mời").click();
  const codeInput = pastePage.locator("[name=invite]");
  await codeInput.fill(pasteFullLink);
  await expect(pastePage.locator("[name=name]")).toHaveValue("invitepaste");
  await expect(codeInput).not.toHaveValue(pasteFullLink);
  await pastePage.getByRole("button", { name: "Hiện mã mời" }).click();
  await expect(codeInput).toHaveAttribute("type", "text");
  await pastePage.locator("[name=password]").fill("Fixture-Studio-Only-2026");
  await pastePage.locator("form .rt-Button").click();
  await pastePage.locator("header").waitFor({ timeout: 6000 });
  await pastePage.close();
});
