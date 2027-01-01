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
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const row = Buffer.alloc(1 + width * 3);
  for (let x = 0; x < width; x++) {
    row[1 + x * 3] = r;
    row[2 + x * 3] = g;
    row[3 + x * 3] = b;
  }
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  const idat = zlib.deflateSync(raw);
  return Buffer.concat([
    sig,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

test("Phase 3: Pair Slider/Flicker, Polygon drawing, AI predictions import, and YOLO/COCO export", async ({
  page,
}) => {
  test.setTimeout(90000);
  await setup(page);

  // 1. Test Pair Compare (Slider & Flicker) on default RescuePair before/after pair as alice
  await page.locator(".viewer").first().waitFor();
  const sliderBtn = page.getByRole("button", { name: "Thanh trượt" });
  await expect(sliderBtn).toBeVisible();
  await sliderBtn.click();
  await expect(
    page.locator('.pair-compare[data-compare-mode="slider"]'),
  ).toBeVisible();
  await page.screenshot({ path: "private/phase3-pair-slider.png" });

  await page.getByRole("button", { name: "Chớp" }).click();
  await expect(
    page.locator('.pair-compare[data-compare-mode="flicker"]'),
  ).toBeVisible();
  await page.getByRole("button", { name: "Song song" }).click();
  await expect(page.locator(".viewer")).toHaveCount(2);

  // 2. Log in as admin, create a Polygon Segmentation project, upload PNG, import AI JSON
  await page.getByText("Đăng xuất", { exact: true }).click();
  await page.locator(".gateway input").first().waitFor();
  await login(page, "admin");
  await page.locator(".person").first().waitFor();

  await page.getByRole("button", { name: "Dự án mới" }).click();
  const dialog = page.locator(".proj-dialog");
  await expect(dialog).toBeVisible();
  await dialog.locator("input").first().fill("Roof Poly QA");
  await dialog.getByRole("button", { name: /Phân đoạn đa giác/ }).click();
  await dialog.getByRole("button", { name: /Tiếp: Cấu hình lớp/ }).click();
  await dialog.getByRole("button", { name: "Tạo dự án" }).click();
  await expect(dialog.getByText(/Đã tạo dự án/)).toBeVisible();

  await dialog.locator('input[type="file"]').setInputFiles({
    name: "roof_01.png",
    mimeType: "image/png",
    buffer: makeSolidPng(320, 240, 58, 125, 168),
  });
  await dialog.getByRole("button", { name: "Tải lên" }).click();
  await expect(dialog.getByText(/Đã tải lên 1 mẫu/)).toBeVisible();
  await dialog.getByRole("button", { name: "Mở dự án ngay" }).click();
  await expect(page.locator("tbody tr").first()).toContainText("roof_01");

  const projects = await (await page.request.get("/api/projects")).json();
  const created = projects.find((p) => p.name === "Roof Poly QA");
  expect(created).toBeTruthy();

  // Open Export & AI Modal -> Import AI Predictions JSON
  await page.getByRole("button", { name: "Xuất và AI" }).click();
  const expDialog = page.locator(".proj-dialog");
  await expect(expDialog).toBeVisible();
  await expDialog.getByRole("tab", { name: /Nạp gợi ý AI/ }).click();
  await expDialog.getByRole("button", { name: "Điền JSON mẫu" }).click();
  await expDialog.getByRole("button", { name: "Nạp gợi ý AI" }).click();
  await expect(expDialog.getByText(/Đã nạp 1 khung gợi ý AI/)).toBeVisible();
  await expDialog.getByRole("button", { name: "Đóng" }).first().click();

  // Assign roof_01 to minh (1-step)
  await page.getByLabel("Chọn tất cả").check();
  await page.getByLabel("Người 1", { exact: true }).selectOption("minh");
  await page.getByText("Giao việc", { exact: true }).click();
  await expect(page.getByRole("status").first()).toContainText(
    "Đã giao 1 mẫu cho minh",
  );

  // 3. Log in as minh, switch to Roof Poly QA, inspect AI confidence slider, accept AI box, draw 4-pt Polygon, submit
  await page.getByText("Đăng xuất", { exact: true }).click();
  await page.locator(".gateway input").first().waitFor();
  await login(page, "minh");
  await page.locator(".proj-switcher-select").selectOption(created.id);
  await expect(page.locator(".task-id")).toHaveText("roof_01");
  await expect(page.locator(".insp-conf-filter")).toBeVisible();
  await expect(page.locator(".object-conf-tag")).toContainText("91%");

  // Accept AI proposal via hotkey A
  await page.keyboard.press("a");

  // Draw a 4-point polygon in Draw mode (default shape is polygon for instance_segmentation)
  await page.keyboard.press("b");
  const svg = page.locator(".viewer svg.photo").first();
  const box = await svg.boundingBox();
  expect(box).toBeTruthy();
  const clickRel = async (fx, fy) => {
    await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
  };
  await clickRel(0.45, 0.35);
  await clickRel(0.75, 0.35);
  await clickRel(0.75, 0.75);
  await clickRel(0.45, 0.75);
  await page.keyboard.press("Enter");

  await expect(page.locator(".viewer polygon[data-id]")).toHaveCount(1);
  await expect(page.locator(".object-shape-tag")).toContainText("POLY");
  await page.screenshot({ path: "private/phase3-polygon-editor.png" });

  await page.getByRole("button", { name: "Nộp và tiếp" }).click();
  await expect(page.getByRole("button", { name: "Đã nộp" })).toBeVisible();

  // 4. Back to Admin: open Export Center, screenshot, download COCO JSON & YOLO ZIP
  await page.getByText("Đăng xuất", { exact: true }).click();
  await page.locator(".gateway input").first().waitFor();
  await login(page, "admin");
  await page.locator(".proj-switcher-select").selectOption(created.id);
  await page.getByRole("button", { name: "Xuất và AI" }).click();
  await expect(page.locator(".export-card")).toHaveCount(4);
  await page.screenshot({ path: "private/phase3-export-center.png" });

  const [cocoDl] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Tải COCO" }).click(),
  ]);
  expect(cocoDl.suggestedFilename()).toMatch(/-coco\.json$/);

  const [yoloDl] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Tải YOLO" }).click(),
  ]);
  expect(yoloDl.suggestedFilename()).toMatch(/-yolo\.zip$/);

  // Clean up test project
  const delRes = await page.request.delete("/api/projects/" + created.id, {
    headers: { "X-Studio": "1" },
  });
  expect(delRes.ok()).toBeTruthy();
  await page.evaluate(() =>
    window.localStorage.removeItem("annotra:project:v1"),
  );
});
