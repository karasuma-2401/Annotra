const { test, expect } = require("@playwright/test");
const { setup } = require("./team-fixture.cjs");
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

test("Wave 2 Pro Canvas (Crosshair, Display, Zoom, Copy/Paste, Filmstrip) + Team QA (Guidelines, Pins, Tags, QA Queue)", async ({
  page,
}) => {
  test.setTimeout(90000);
  await setup(page, "admin");
  await page.locator(".person").first().waitFor();

  // 1. Create a 2-image single-step project for Wave 2 testing
  await page.getByRole("button", { name: "Dự án mới" }).click();
  const createDlg = page.locator(".proj-dialog");
  await createDlg.locator("input").first().fill("Wave2 Pro Studio");
  await createDlg.getByRole("button", { name: /Tiếp: Cấu hình lớp/ }).click();
  await createDlg.getByRole("button", { name: "Tạo dự án" }).click();
  await expect(createDlg.getByText(/Đã tạo dự án/)).toBeVisible();
  await createDlg.locator('input[type="file"]').setInputFiles([
    {
      name: "uav_01.png",
      mimeType: "image/png",
      buffer: makeSolidPng(320, 240, 35, 95, 165),
    },
    {
      name: "uav_02.png",
      mimeType: "image/png",
      buffer: makeSolidPng(480, 360, 70, 120, 90),
    },
  ]);
  await createDlg.getByRole("button", { name: "Tải lên" }).click();
  await expect(createDlg.getByText(/Đã tải lên 2 mẫu/)).toBeVisible();
  await createDlg.getByRole("button", { name: "Mở dự án ngay" }).click();
  await expect(page.locator("tbody tr")).toHaveCount(2);

  // 2. Edit & Save Markdown Project Guidelines from Admin toolbar
  await page.getByRole("button", { name: "Hướng dẫn" }).click();
  const guideDrawer = page.locator(".guide-drawer");
  await expect(guideDrawer).toBeVisible();
  await guideDrawer
    .getByRole("button", { name: "Viết hướng dẫn ngay" })
    .click();
  await guideDrawer
    .locator("textarea")
    .fill(
      "# Quy tắc UAV\n- Kẻ khung sát biên.\n- Gắn thẻ `hard_case` nếu bị che khuất.",
    );
  await guideDrawer.getByRole("button", { name: "Lưu hướng dẫn" }).click();
  await expect(guideDrawer.locator(".md-body h2")).toContainText("Quy tắc UAV");
  await page.screenshot({ path: "private/wave2-guidelines.png" });
  await guideDrawer.getByRole("button", { name: "Đóng hướng dẫn" }).click();
  await expect(guideDrawer).toBeHidden();

  // 3. Open uav_01 in Admin Direct Editor -> Switch to Direct Edit
  await page.getByRole("button", { name: "Mở mẫu uav_01" }).click();
  await expect(page.locator(".admin-direct-editor")).toBeVisible();
  await page.locator(".viewer svg.photo").first().waitFor();
  await page.getByRole("button", { name: "Gán / Sửa trực tiếp" }).click();

  // 4. Test Canvas Pro: Crosshair (C), Zoom (+), Display Adjustments popover, Filmstrip
  await page.keyboard.press("c");
  const svg = page.locator(".viewer svg.photo").first();
  const box = await svg.boundingBox();
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.4);
  await expect(page.locator(".viewer-crosshair line")).toHaveCount(4);

  await page.getByRole("button", { name: "Thu phóng (+)" }).click();
  await expect(page.locator(".zoom-readout-btn")).toContainText("125%");
  await page.locator(".zoom-readout-btn").click();
  await expect(page.locator(".zoom-readout-btn")).toContainText("100%");

  await page.getByRole("button", { name: "Chỉnh hiển thị ảnh" }).click();
  await expect(page.locator(".display-popover")).toBeVisible();
  await page.keyboard.press("Escape");

  // Draw a box on uav_01, then Ctrl+C -> jump via Filmstrip to uav_02 -> Ctrl+V (cross-resolution paste!)
  await page.keyboard.press("b");
  await page.mouse.move(box.x + box.width * 0.25, box.y + box.height * 0.25);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.65);
  await page.mouse.up();
  await expect(page.locator(".object-row")).toHaveCount(1);

  await page.keyboard.press("Control+c");
  await page.getByRole("button", { name: "Filmstrip" }).click();
  await expect(page.locator(".editor-filmstrip .film-chip")).toHaveCount(2);

  // 5. Test Sample Tags & Pinned Comments on uav_01
  await page.getByRole("tab", { name: /Ghi chú/ }).click();
  await page.getByRole("button", { name: "hard_case", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "hard_case", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");

  await page.getByRole("button", { name: "Ghim ảnh" }).click();
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await expect(page.locator(".ct-pending-pin")).toBeVisible();
  await page
    .getByLabel("Nhập nội dung ghi chú")
    .fill("Kiểm tra góc trên đối tượng này");
  await page.getByRole("button", { name: "Gửi ghi chú" }).click();
  await expect(page.locator(".ct-comment-item")).toHaveCount(1);
  await page.screenshot({ path: "private/wave2-editor-pro.png" });

  // Jump via Filmstrip to uav_02 and Ctrl+V paste normalized box onto 480x360 image
  await page
    .locator(".editor-filmstrip .film-chip", { hasText: "uav_02" })
    .click();
  await page.locator(".viewer svg.photo").first().waitFor();
  await page.keyboard.press("Control+v");
  await expect(page.locator(".object-row")).toHaveCount(1);

  // Back to Admin Dashboard -> Open QA Queue in Left App Rail
  await page.getByRole("button", { name: "Quay lại quản trị" }).click();
  await page.locator(".admin-rail-btn", { hasText: "Duyệt QA" }).click();
  await expect(page.locator(".qa-list .qa-row")).toHaveCount(2);

  // Workflow is single -> IAA filter pill MUST NOT appear
  await expect(page.locator(".qa-pill", { hasText: "IAA < 70%" })).toHaveCount(
    0,
  );
  // Open comments pill should show 1
  await expect(page.locator(".qa-row", { hasText: "uav_01" })).toContainText(
    "1 ghi chú mở",
  );

  // QA Approve uav_02 and QA Return uav_01 with preset reason
  await page
    .locator(".qa-row", { hasText: "uav_02" })
    .getByRole("button", { name: "Duyệt QA" })
    .click();
  await expect(page.locator(".qa-row", { hasText: "uav_02" })).toContainText(
    "Đã duyệt QA",
  );

  await page
    .locator(".qa-row", { hasText: "uav_01" })
    .getByRole("button", { name: "Trả lại" })
    .click();
  await page.getByRole("button", { name: "Thiếu đối tượng" }).click();
  await expect(page.locator(".qa-row", { hasText: "uav_01" })).toContainText(
    "Cần sửa lại",
  );
  await page.screenshot({ path: "private/wave2-qa-queue.png" });
});
