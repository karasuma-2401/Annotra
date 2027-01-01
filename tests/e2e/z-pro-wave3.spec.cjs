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

function makePatternPng(width, height, bg, boxColor) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const rows = [];
  for (let y = 0; y < height; y++) {
    const row = Buffer.alloc(1 + width * 3);
    for (let x = 0; x < width; x++) {
      const inBox =
        boxColor &&
        x >= width * 0.25 &&
        x <= width * 0.75 &&
        y >= height * 0.25 &&
        y <= height * 0.75;
      const c = inBox ? boxColor : bg;
      row[1 + x * 3] = c[0];
      row[2 + x * 3] = c[1];
      row[3 + x * 3] = c[2];
    }
    rows.push(row);
  }
  return Buffer.concat([
    sig,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", zlib.deflateSync(Buffer.concat(rows))),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

test("Wave 3 Data Engine & ML Pro (Health, Snapshots, COCO Import, Error Analysis, API Tokens, Video Tab, SAM+RDP)", async ({
  page,
}) => {
  test.setTimeout(90000);
  await setup(page, "admin");
  await page.locator(".person").first().waitFor();

  // 1. Create a project and upload 3 images (2 near-dups + 1 dark blurry)
  await page.getByRole("button", { name: "Dự án mới" }).click();
  const createDlg = page.locator(".proj-dialog");
  await createDlg.locator("input").first().fill("Wave3 Data Engine");
  await createDlg.getByRole("button", { name: /Tiếp: Cấu hình lớp/ }).click();
  await createDlg.getByRole("button", { name: "Tạo dự án" }).click();
  await expect(createDlg.getByText(/Đã tạo dự án/)).toBeVisible();
  await createDlg.locator('input[type="file"]').setInputFiles([
    {
      name: "camA_001.png",
      mimeType: "image/png",
      buffer: makePatternPng(240, 180, [40, 100, 180], [230, 80, 60]),
    },
    {
      name: "camA_002.png",
      mimeType: "image/png",
      buffer: makePatternPng(240, 180, [42, 102, 182], [232, 82, 62]),
    },
    {
      name: "camB_001.png",
      mimeType: "image/png",
      buffer: makePatternPng(240, 180, [10, 10, 10], null),
    },
  ]);
  await createDlg.getByRole("button", { name: "Tải lên" }).click();
  await expect(createDlg.getByText(/Đã tải lên 3 mẫu/)).toBeVisible();
  await createDlg.getByRole("button", { name: "Mở dự án ngay" }).click();
  await expect(page.locator("tbody tr")).toHaveCount(3);

  // 2. Verify Upload Modal shows Browser Video-to-Frames tab
  await page.getByRole("button", { name: "Tải dữ liệu" }).click();
  const upDlg = page.locator(".proj-dialog");
  await upDlg.getByRole("tab", { name: /Tách khung từ Video/ }).click();
  await expect(upDlg.locator(".vid-box")).toBeVisible();
  await upDlg
    .getByRole("button", { name: "Đóng", exact: true })
    .first()
    .click();

  // 3. Test SAM Interactive Click-to-Polygon + RDP Simplification Slider on camA_001
  await page.getByRole("button", { name: "Mở mẫu camA_001" }).click();
  await page.locator(".viewer svg.photo").first().waitFor();
  await page.getByRole("button", { name: "Gán / Sửa trực tiếp" }).click();
  await page.keyboard.press("s");
  const svg = page.locator(".viewer svg.photo").first();
  const box = await svg.boundingBox();
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await expect(page.locator(".sam-rdp-bar")).toBeVisible();
  await page.screenshot({ path: "private/wave3-sam-rdp.png" });
  await page.getByRole("button", { name: "Chốt thành Polygon" }).click();
  await expect(page.locator(".object-row")).toHaveCount(1);
  await page.getByRole("button", { name: "Quay lại quản trị" }).click();

  // 4. Open Data Engine & ML Pro in Left App Rail
  await page.locator(".admin-rail-btn", { hasText: "Dữ liệu và ML" }).click();
  await expect(page.locator(".de-kpi-grid")).toBeVisible();
  await expect(page.locator(".de-panel")).toContainText("camB_001");
  await page.screenshot({ path: "private/wave3-data-health.png" });

  // 5. Snapshots & Group-Aware Split tab
  await page.getByRole("tab", { name: "Snapshots và Chia tập" }).click();
  await page.getByPlaceholder("vd: v1.0-uav-baseline").fill("v1.0-uav");
  await page.getByRole("button", { name: "Đóng băng Snapshot" }).click();
  await expect(
    page.locator(".trash-row", { hasText: "v1.0-uav" }),
  ).toBeVisible();
  await page.screenshot({ path: "private/wave3-snapshots.png" });

  // 6. Import COCO JSON annotations
  await page.getByRole("tab", { name: "Nhập nhãn và AI" }).click();
  const coco = {
    images: [{ id: 1, file_name: "camA_002.png", width: 240, height: 180 }],
    categories: [{ id: 1, name: "person" }],
    annotations: [
      { id: 1, image_id: 1, category_id: 1, bbox: [60, 45, 120, 90] },
    ],
  };
  await page.getByLabel("Chọn tệp nhãn COCO JSON hoặc YOLO ZIP").setInputFiles({
    name: "coco.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(coco)),
  });
  await expect(page.locator(".proj-alert.is-ok")).toContainText(
    "Đã nhập 1 nhãn vào 1 mẫu ảnh",
  );

  // 7. Model Error Analysis (FP / FN)
  await page.getByRole("tab", { name: "Phân tích lỗi (FP/FN)" }).click();
  const preds = [
    {
      sample_id: "camA_002",
      side: "real",
      cls: "person",
      xy: [60, 45, 180, 135],
      confidence: 0.91,
    },
    {
      sample_id: "camA_002",
      side: "real",
      cls: "vehicle",
      xy: [5, 5, 40, 40],
      confidence: 0.77,
    },
  ];
  await page.locator(".de-card textarea").fill(JSON.stringify(preds));
  await page.getByRole("button", { name: "Chạy phân tích lỗi" }).click();
  await expect(page.locator(".de-kpi-grid")).toContainText("Precision");

  // 8. Scoped Personal API Tokens
  await page.getByRole("tab", { name: "API Tokens" }).click();
  await page.getByPlaceholder("vd: colab-yolo-train").fill("ci-train-token");
  await page.getByRole("button", { name: "Tạo API Token" }).click();
  await expect(page.locator(".de-token-reveal code")).toContainText("atr_");
  await expect(
    page.locator(".trash-row", { hasText: "ci-train-token" }),
  ).toBeVisible();
  await page.screenshot({ path: "private/wave3-api-tokens.png" });

  // 9. Custom Resizable Layout: drag Members panel handle, verify width grows, persists on reload, and double-click resets
  await page.locator(".admin-rail-btn", { hasText: "Không gian" }).click();
  const peoplePanel = page.locator("section.people");
  const initBox = await peoplePanel.boundingBox();
  const peopleHandle = page.getByRole("separator", {
    name: "Thay đổi độ rộng cột thành viên",
  });
  const hBox = await peopleHandle.boundingBox();
  await page.mouse.move(hBox.x + hBox.width / 2, hBox.y + hBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(
    hBox.x + hBox.width / 2 + 80,
    hBox.y + hBox.height / 2,
    {
      steps: 6,
    },
  );
  await page.mouse.up();
  const grownBox = await peoplePanel.boundingBox();
  expect(grownBox.width).toBeGreaterThan(initBox.width + 50);

  // Reload and verify custom width persisted via localStorage
  await page.reload();
  await page.locator("section.people").waitFor();
  const persistedBox = await page.locator("section.people").boundingBox();
  expect(Math.abs(persistedBox.width - grownBox.width)).toBeLessThan(6);

  // Double-click handle resets to default width (308px)
  await page
    .getByRole("separator", { name: "Thay đổi độ rộng cột thành viên" })
    .dblclick();
  const resetBox = await page.locator("section.people").boundingBox();
  expect(Math.abs(resetBox.width - initBox.width)).toBeLessThan(6);
});
