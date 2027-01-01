const { test, expect } = require("@playwright/test");
const { login, setup } = require("./team-fixture.cjs");
const zlib = require("node:zlib");

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}

function makeSolidPng(width, height, r, g, b) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const row = Buffer.alloc(1 + width * 3);
  for (let x = 0; x < width; x++) {
    row[1 + x * 3] = r;
    row[2 + x * 3] = g;
    row[3 + x * 3] = b;
  }
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([
    sig,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", zlib.deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

async function runA11yAudit(page, label) {
  return page.evaluate((tag) => {
    const global = {
      lang: document.documentElement.lang || "",
      title: document.title || "",
      viewport: document.querySelector('meta[name="viewport"]')?.content || "",
    };
    const isVisible = (el) => {
      const style = window.getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden")
        return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    const orphanedInputs = Array.from(
      document.querySelectorAll("input, select, textarea"),
    )
      .filter((i) => i.type !== "hidden" && isVisible(i))
      .filter((i) => {
        const hasId = i.id && document.querySelector(`label[for="${i.id}"]`);
        const hasAria =
          i.getAttribute("aria-label") || i.getAttribute("aria-labelledby");
        return !hasId && !hasAria && !i.closest("label");
      })
      .map((i) => ({
        tag: i.tagName,
        name: i.name,
        placeholder: i.placeholder || "",
      }));

    const unlabeledButtons = Array.from(document.querySelectorAll("button"))
      .filter(isVisible)
      .filter((btn) => {
        const txt = (btn.innerText || btn.textContent || "").trim();
        const aria = (
          btn.getAttribute("aria-label") ||
          btn.getAttribute("aria-labelledby") ||
          btn.getAttribute("title") ||
          ""
        ).trim();
        return !txt && !aria;
      })
      .map((b) => b.className);

    const horizontalOverflow =
      document.documentElement.scrollWidth >
      document.documentElement.clientWidth + 2;

    // Check Admin header wrapping (if present)
    let headerWrapped = false;
    const header = document.querySelector(".desk-header");
    if (header) {
      const hRect = header.getBoundingClientRect();
      const summarySpans = Array.from(
        header.querySelectorAll(".desk-summary span"),
      );
      for (const sp of summarySpans) {
        if (sp.getBoundingClientRect().height > 32) {
          headerWrapped = true;
        }
      }
      if (hRect.height > 54) headerWrapped = true;
    }

    return {
      tag,
      global,
      orphanedInputs,
      unlabeledButtons,
      horizontalOverflow,
      headerWrapped,
    };
  }, label);
}

test("Full CRUD UI (Project Settings, Sample Delete, Member Role/Delete, Unassign) + A11y/UX Audit", async ({
  page,
  browser,
}) => {
  test.setTimeout(90000);
  await setup(page, "admin");
  await page.locator(".person").first().waitFor();

  // 1. Audit Admin Dashboard layout & accessibility
  const adminAudit = await runA11yAudit(page, "admin-dashboard");
  expect(adminAudit.global.lang).toBeTruthy();
  expect(adminAudit.global.title).toBeTruthy();
  expect(adminAudit.orphanedInputs).toEqual([]);
  expect(adminAudit.unlabeledButtons).toEqual([]);
  expect(adminAudit.horizontalOverflow).toBe(false);
  expect(adminAudit.headerWrapped).toBe(false);
  await page.screenshot({ path: "private/audit-admin-header.png" });

  // 2. Invite a fresh member, verify Delete Member works cleanly
  await page.locator(".invite-box summary").click();
  await page.locator('.invite-box [name="name"]').fill("temp_qa");
  await page.getByRole("button", { name: "Tạo link mời" }).click();
  await expect(page.locator(".ticket-item")).toHaveCount(1);
  await page.getByText("Ẩn mã").click();
  await page.locator(".invite-box summary").click();

  // Delete temp_qa (never assigned)
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Xóa thành viên temp_qa" }).click();
  await expect(page.getByRole("status").first()).toContainText(
    "Đã xóa thành viên temp_qa",
  );

  // Change an existing member's role via dropdown (PATCH /api/members/thao)
  const thaoRole = page.getByLabel("Vai trò của thao");
  await thaoRole.selectOption("annotator");
  await expect(page.getByRole("status").first()).toContainText(
    "Đã đổi vai trò của thao",
  );
  await thaoRole.selectOption("both");

  // 3. Create a custom project, upload 2 images, open Project Settings Modal (Update + Audit!)
  await page.getByRole("button", { name: "Dự án mới" }).click();
  const createDlg = page.locator(".proj-dialog");
  await createDlg.locator("input").first().fill("Full CRUD Project");
  await createDlg.getByRole("button", { name: /Tiếp: Cấu hình lớp/ }).click();
  await createDlg.getByRole("button", { name: "Tạo dự án" }).click();
  await expect(createDlg.getByText(/Đã tạo dự án/)).toBeVisible();
  await createDlg.locator('input[type="file"]').setInputFiles([
    {
      name: "img_01.png",
      mimeType: "image/png",
      buffer: makeSolidPng(200, 150, 40, 120, 180),
    },
    {
      name: "img_02.png",
      mimeType: "image/png",
      buffer: makeSolidPng(200, 150, 180, 90, 60),
    },
  ]);
  await createDlg.getByRole("button", { name: "Tải lên" }).click();
  await expect(createDlg.getByText(/Đã tải lên 2 mẫu/)).toBeVisible();
  await createDlg.getByRole("button", { name: "Mở dự án ngay" }).click();
  await expect(page.locator("tbody tr")).toHaveCount(2);

  // Open Project Settings Modal, audit a11y, rename project & add 1 class
  await page.getByRole("button", { name: "Cài đặt dự án" }).click();
  const settingsDlg = page.locator(".proj-dialog");
  await expect(settingsDlg).toBeVisible();
  const settingsAudit = await runA11yAudit(page, "project-settings-modal");
  expect(settingsAudit.orphanedInputs).toEqual([]);
  expect(settingsAudit.unlabeledButtons).toEqual([]);
  await page.screenshot({ path: "private/audit-project-settings.png" });

  await settingsDlg.locator("input").first().fill("Full CRUD Edited");
  await settingsDlg.getByRole("button", { name: "Thêm lớp" }).click();
  await settingsDlg.getByRole("button", { name: "Lưu thay đổi" }).click();
  await expect(page.getByRole("status").first()).toContainText(
    'Đã lưu cài đặt dự án "Full CRUD Edited"',
  );

  // 4. Assign both samples to thao (1-step), then UNASSIGN them!
  await page.getByLabel("Chọn tất cả").check();
  await page.getByLabel("Người 1", { exact: true }).selectOption("thao");
  await page.getByText("Giao việc", { exact: true }).click();
  await expect(page.getByRole("status").first()).toContainText("Đã giao 2 mẫu");

  await page.getByLabel("Chọn tất cả").check();
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Hủy giao" }).click();
  await expect(page.getByRole("status").first()).toContainText(
    "Đã hủy phân công 2 mẫu",
  );

  // 5. Delete 1 sample via row trash button, verify 1 remains
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Xóa mẫu img_01" }).click();
  await expect(page.locator("tbody tr")).toHaveCount(1);

  // 6. Delete the custom project via Project Settings Modal
  await page.getByRole("button", { name: "Cài đặt dự án" }).click();
  await page
    .locator(".proj-dialog")
    .getByRole("button", { name: "Xóa dự án" })
    .click();
  await page
    .locator(".proj-dialog")
    .getByRole("button", { name: "Xác nhận xóa vĩnh viễn" })
    .click();
  await expect(page.getByRole("status").first()).toContainText("Đã xóa dự án");

  // 7. Audit Editor screen a11y & layout as alice in isolated context
  const edCtx = await browser.newContext({
    baseURL: "http://127.0.0.1:18761",
    viewport: { width: 1366, height: 768 },
  });
  const edPage = await edCtx.newPage();
  await login(edPage, "alice");
  await edPage.locator(".viewer").first().waitFor();
  const editorAudit = await runA11yAudit(edPage, "editor");
  expect(editorAudit.orphanedInputs).toEqual([]);
  expect(editorAudit.unlabeledButtons).toEqual([]);
  expect(editorAudit.horizontalOverflow).toBe(false);
  await edPage.screenshot({ path: "private/audit-editor.png" });
  await edCtx.close();
});
