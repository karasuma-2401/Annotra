const { test, expect } = require("@playwright/test");
const { login, setup } = require("./team-fixture.cjs");
const { execFileSync } = require("node:child_process");

function makeSamplePngBuffer() {
  const b64 = execFileSync(
    ".venv/Scripts/python.exe",
    [
      "-c",
      "import io, base64; from PIL import Image; b=io.BytesIO(); Image.new('RGB',(160,120),(45,140,210)).save(b,'PNG'); print(base64.b64encode(b.getvalue()).decode())",
    ],
    { encoding: "utf8" },
  ).trim();
  return Buffer.from(b64, "base64");
}

test("multi-project wizard, web image upload, 1-step assignment, and classification mode", async ({
  page,
}) => {
  test.setTimeout(75000);
  await setup(page, "admin");
  await page.locator(".person").first().waitFor();

  // Open Create Project Wizard
  await page.getByRole("button", { name: "Dự án mới" }).click();
  const dialog = page.locator(".proj-dialog");
  await expect(dialog).toBeVisible();
  await dialog.locator("input").first().fill("Weather Check");
  await dialog.getByRole("button", { name: /Phân loại ảnh/ }).click();
  await dialog.getByRole("button", { name: /Tiếp: Cấu hình lớp/ }).click();

  // Step 2: add 10 extra classes and verify zero duplicate colors
  const addClsBtn = dialog.getByRole("button", { name: "Thêm lớp" });
  for (let i = 0; i < 10; i++) {
    await addClsBtn.click();
  }
  const pickedColors = await dialog
    .locator('.proj-class-row input[type="color"]')
    .evaluateAll((els) => els.map((el) => el.value.toLowerCase()));
  expect(new Set(pickedColors).size).toBe(pickedColors.length);

  // Create project
  await dialog.getByRole("button", { name: "Tạo dự án" }).click();
  await expect(dialog.getByText(/Đã tạo dự án/)).toBeVisible();

  // Step 3: upload a PNG right inside the wizard
  const pngBuf = makeSamplePngBuffer();
  await dialog.locator('input[type="file"]').setInputFiles({
    name: "cloudy_01.png",
    mimeType: "image/png",
    buffer: pngBuf,
  });
  await dialog.getByRole("button", { name: "Tải lên" }).click();
  await expect(dialog.getByText(/Đã tải lên 1 mẫu/)).toBeVisible();
  await page.screenshot({ path: "private/wizard-upload.png" });

  // Open the newly created project
  await dialog.getByRole("button", { name: "Mở dự án ngay" }).click();
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await expect(page.locator("tbody tr").first()).toContainText("cloudy_01");
  await expect(page.locator("tbody tr").first()).toContainText("Một bước");

  // Single-step assignment: Người 2 dropdown must not be shown
  await page.getByLabel("Chọn tất cả").check();
  await expect(page.getByLabel("Người 2", { exact: true })).toHaveCount(0);
  await page.getByLabel("Người 1", { exact: true }).selectOption("thao");
  await page.getByText("Giao việc", { exact: true }).click();
  await expect(page.getByRole("status").first()).toContainText(
    "Đã giao 1 mẫu cho thao",
  );

  // Capture project ID before switching to thao
  const projects = await (await page.request.get("/api/projects")).json();
  const created = projects.find((p) => p.name === "Weather Check");
  expect(created).toBeTruthy();

  // Log in as thao, switch to Weather Check project, classify with hotkey 1, submit!
  await page.getByText("Đăng xuất", { exact: true }).click();
  await page.locator(".gateway input").first().waitFor();
  await login(page, "thao");
  await page.locator(".proj-switcher-select").selectOption(created.id);
  await expect(page.locator(".task-id")).toHaveText("cloudy_01");
  await expect(page.locator(".clf-panel")).toBeVisible();
  await page.keyboard.press("1");
  await expect(page.locator(".clf-btn.is-selected")).toHaveCount(1);
  await page.screenshot({ path: "private/project-classification.png" });
  await page.getByRole("button", { name: "Nộp và tiếp" }).click();
  await expect(page.getByRole("button", { name: "Đã nộp" })).toBeVisible();

  // Clean up test project via admin so remaining tests see the default state
  await page.getByText("Đăng xuất", { exact: true }).click();
  await page.locator(".gateway input").first().waitFor();
  await login(page, "admin");
  const delRes = await page.request.delete("/api/projects/" + created.id, {
    headers: { "X-Studio": "1" },
  });
  expect(delRes.ok()).toBeTruthy();
  await page.evaluate(() =>
    window.localStorage.removeItem("annotra:project:v1"),
  );
});
