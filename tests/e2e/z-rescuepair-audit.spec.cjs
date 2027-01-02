const { test, expect } = require("@playwright/test");
const { login, logoutUser, pickSelect, setup } = require("./team-fixture.cjs");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");

function makeRescuePairZipBuffer() {
  const b64 = execFileSync(
    ".venv/Scripts/python.exe",
    [
      "-c",
      [
        "import io, json, base64, zipfile",
        "from PIL import Image",
        "def png(rgb): b=io.BytesIO(); Image.new('RGB',(240,160),rgb).save(b,'PNG'); return b.getvalue()",
        "z=io.BytesIO()",
        "with zipfile.ZipFile(z,'w') as zf:",
        "  zf.writestr('before/P0001.png', png((35,60,95)))",
        "  zf.writestr('after/P0001.png', png((55,130,175)))",
        "  meta={'P0001':{'instruction':'Add a rescue boat on the flooded street.','target_class':'rescue_boat','disaster':'flood','viewpoint':'aerial','filter_passed':True}}",
        "  zf.writestr('metadata.json', json.dumps(meta))",
        "print(base64.b64encode(z.getvalue()).decode())",
      ].join("\n"),
    ],
    { encoding: "utf8" },
  ).trim();
  return Buffer.from(b64, "base64");
}

function inspectZipEntries(zipPath) {
  const raw = execFileSync(
    ".venv/Scripts/python.exe",
    [
      "-c",
      "import sys, json, zipfile; zf=zipfile.ZipFile(sys.argv[1]); print(json.dumps({n: zf.read(n).decode('utf-8','ignore') for n in zf.namelist()}))",
      zipPath,
    ],
    { encoding: "utf8" },
  );
  return JSON.parse(raw);
}

test("Web RescuePair Audit (SPEC-04): ZIP+metadata.json, annotra_export proposals, 2-step review, RescuePair v2.1 JSON & after-only YOLO export", async ({
  page,
}) => {
  test.setTimeout(120000);
  await setup(page, "admin");

  // 1. Create a Web project using the RescuePair Research Audit template (2-step)
  await page.getByRole("button", { name: "Dự án mới" }).click();
  const dlg = page.locator(".proj-dialog");
  await dlg.locator("input").first().fill("RescuePair Web Audit E2E");
  await dlg
    .locator(".proj-template-card", { hasText: "RescuePair Research Audit" })
    .click();
  await dlg.getByRole("button", { name: /Tiếp: Cấu hình lớp/ }).click();
  await dlg.getByRole("button", { name: "Tạo dự án" }).click();
  await expect(dlg.getByText(/Đã tạo dự án/)).toBeVisible();

  // 2. Upload paired ZIP with metadata.json
  await dlg.locator('input[type="file"]').setInputFiles({
    name: "rescuepair_batch.zip",
    mimeType: "application/zip",
    buffer: makeRescuePairZipBuffer(),
  });
  await dlg.getByRole("button", { name: "Tải lên", exact: true }).click();
  await expect(dlg.getByText(/Đã tải lên 1 mẫu/)).toBeVisible();
  await dlg.getByRole("button", { name: "Mở dự án ngay" }).click();
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await expect(page.locator("tbody tr").first()).toContainText("P0001");

  const projects = await (await page.request.get("/api/projects")).json();
  const created = projects.find((p) => p.name === "RescuePair Web Audit E2E");
  expect(created).toBeTruthy();
  expect(created.is_legacy).toBe(false);
  expect(created.is_rescuepair).toBe(true);

  // 3. Import HPC annotra_export proposals ({pairs: [{pair_id, before_objects, after_objects}]})
  await page.getByRole("button", { name: "Xuất và AI" }).click();
  const expDlg = page.locator(".proj-dialog");
  await expDlg.getByRole("tab", { name: /Nạp gợi ý AI/ }).click();
  const annotraExport = {
    pairs: [
      {
        pair_id: "P0001",
        before_objects: [
          {
            class_name: "rescue_personnel",
            bbox_xyxy: [18, 20, 72, 95],
            confidence: 0.89,
          },
        ],
        after_objects: [
          {
            class_name: "rescue_personnel",
            bbox_xyxy: [20, 22, 74, 97],
            confidence: 0.92,
          },
          {
            class_name: "rescue_boat",
            bbox_xyxy: [105, 45, 210, 125],
            confidence: 0.95,
          },
        ],
      },
    ],
  };
  await expDlg.locator("textarea").fill(JSON.stringify(annotraExport));
  await expDlg.getByRole("button", { name: "Nạp gợi ý AI" }).click();
  await expect(expDlg.getByText(/Đã nạp 3 khung gợi ý AI/)).toBeVisible();
  await expDlg.getByRole("button", { name: "Đóng" }).first().click();

  // 4. Assign P0001 to alice (Step 1) and bob (Step 2)
  await page.getByLabel("Chọn tất cả").check();
  await pickSelect(page, page.getByLabel("Người 1", { exact: true }), "alice");
  await pickSelect(page, page.getByLabel("Người 2", { exact: true }), "bob");
  await page.getByText("Giao việc", { exact: true }).click();
  await expect(page.getByRole("status").first()).toContainText("Đã giao 1 mẫu");

  // 5. Log in as alice, switch to RescuePair Web Audit E2E, annotate full SPEC-04 fields + 1 ignore region
  await logoutUser(page);
  await login(page, "alice");
  await pickSelect(page, page.locator(".proj-switcher-select"), created.id);
  await expect(page.locator(".task-id")).toHaveText("P0001");
  await expect(page.locator(".object-row")).toHaveCount(3);

  // Proposal 1 (Before: rescue_personnel)
  await page.locator(".object-row", { hasText: "B1" }).click();
  await page
    .locator(".inspector")
    .getByRole("button", { name: "Giữ gợi ý" })
    .click();
  await pickSelect(page, page.getByLabel("Đối tượng cứu hộ"), "true");
  await pickSelect(page, page.getByLabel("Che khuất"), "none");

  // Proposal 2 (After: rescue_personnel -> match_before B1)
  await page.locator(".object-row", { hasText: "A1" }).click();
  await page
    .locator(".inspector")
    .getByRole("button", { name: "Giữ gợi ý" })
    .click();
  await pickSelect(page, page.getByLabel("Đối tượng cứu hộ"), "true");
  await pickSelect(page, page.getByLabel("Nguồn gốc"), "false");
  const matchTrigger = page.getByLabel("Liên kết Before");
  await matchTrigger.click();
  await page
    .locator('.cselect-popover [role="option"]', { hasText: "B1" })
    .click();
  await pickSelect(page, page.getByLabel("Che khuất"), "partial");

  // Proposal 3 (After: rescue_boat -> newly added)
  await page.locator(".object-row", { hasText: "A2" }).click();
  await page
    .locator(".inspector")
    .getByRole("button", { name: "Giữ gợi ý" })
    .click();
  await pickSelect(page, page.getByLabel("Đối tượng cứu hộ"), "true");
  await pickSelect(page, page.getByLabel("Nguồn gốc"), "true");
  await pickSelect(page, page.getByLabel("Che khuất"), "none");

  // Draw 1 manual ignore box on After viewer (valid="ambiguous")
  await page.keyboard.press("b");
  const afterSvg = page.locator('.viewer[data-side="after"] svg.photo');
  const ab = await afterSvg.boundingBox();
  await page.mouse.move(ab.x + ab.width * 0.1, ab.y + ab.height * 0.72);
  await page.mouse.down();
  await page.mouse.move(ab.x + ab.width * 0.28, ab.y + ab.height * 0.9, {
    steps: 5,
  });
  await page.mouse.up();
  await expect(page.locator(".object-row")).toHaveCount(4);
  await pickSelect(page, page.getByLabel("Đối tượng cứu hộ"), "ambiguous");
  await pickSelect(page, page.getByLabel("Nguồn gốc"), "ambiguous");
  await pickSelect(page, page.getByLabel("Che khuất"), "heavy");
  await page.getByPlaceholder("Ghi chú đối tượng").fill("Vùng mờ ở góc dưới");

  // Summary tab: scan -> reveal instruction from metadata.json -> generation_status -> submit
  await page.getByRole("tab", { name: "Tổng kết" }).click();
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Xem yêu cầu và kết luận" }).click();
  await expect(page.locator(".prompt-callout")).toContainText(
    "Add a rescue boat on the flooded street.",
  );
  await pickSelect(page, page.getByLabel("Kết quả sinh"), "valid");
  await page.getByRole("button", { name: "Nộp và tiếp" }).click();
  await expect(page.getByRole("button", { name: "Đã nộp" })).toBeVisible();

  // 6. Log in as bob for Step 2 review
  await page.getByText("Đăng xuất", { exact: true }).click();
  await page.locator(".gateway input").first().waitFor();
  await login(page, "bob");
  await pickSelect(page, page.locator(".proj-switcher-select"), created.id);
  await expect(page.locator(".review-bar")).toBeVisible();
  await page.getByRole("tab", { name: "Tổng kết" }).click();
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Xem yêu cầu và kết luận" }).click();
  await expect(page.locator(".prompt-callout")).toContainText(
    "Add a rescue boat on the flooded street.",
  );
  await page
    .getByPlaceholder("Kết luận / lý do sửa bước 2")
    .fill("Đã duyệt khớp Before/After và vùng ignore");
  await page.getByRole("button", { name: "Nộp và tiếp" }).click();
  await expect(page.getByRole("button", { name: "Đã nộp" })).toBeVisible();

  // 7. Log in as admin, verify RescuePair JSON v2.1 & after-only YOLO ZIP exports
  await page.getByText("Đăng xuất", { exact: true }).click();
  await page.locator(".gateway input").first().waitFor();
  await login(page, "admin");
  await pickSelect(page, page.locator(".proj-switcher-select"), created.id);
  await page.getByRole("button", { name: "Xuất và AI" }).click();
  await expect(page.locator(".export-card")).toHaveCount(5);
  await expect(page.locator(".export-card").first()).toContainText(
    "RescuePair JSON (v2.1)",
  );

  // Download RescuePair JSON v2.1
  const [rpDl] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Tải RescuePair" }).click(),
  ]);
  expect(rpDl.suggestedFilename()).toMatch(/-rescuepair\.json$/);
  const rpPath = await rpDl.path();
  const rpJson = JSON.parse(fs.readFileSync(rpPath, "utf8"));
  expect(rpJson.guideline_version).toBe("2.1");
  expect(rpJson.records).toHaveLength(1);
  const rec = rpJson.records[0];
  expect(rec.pair_id).toBe("P0001");
  expect(rec.annotation.guideline_version).toBe("2.1");
  expect(rec.annotation.step).toBe("reviewed");
  expect(rec.annotation.proposals_shown).toBe("pair");
  expect(rec.generation_status).toBe("valid");
  expect(rec.before_objects).toHaveLength(1);
  expect(rec.after_objects).toHaveLength(2);
  expect(rec.ignore_regions).toHaveLength(1);
  const matched = rec.after_objects.find((o) => o.is_newly_added === "false");
  expect(matched.match_before).toBe(rec.before_objects[0].object_id);

  // Download YOLO ZIP: after-only & zero ignore boxes
  const [yoloDl] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Tải YOLO" }).click(),
  ]);
  const yoloPath = await yoloDl.path();
  const zipMap = inspectZipEntries(yoloPath);
  expect(Object.keys(zipMap)).toContain("labels/P0001_after.txt");
  expect(Object.keys(zipMap).some((k) => k.includes("_before.txt"))).toBe(
    false,
  );
  const yoloLines = zipMap["labels/P0001_after.txt"]
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
  expect(yoloLines).toHaveLength(2);

  // Clean up test project
  const delRes = await page.request.delete(
    `/api/projects/${created.id}?permanent=true`,
    { headers: { "X-Studio": "1" } },
  );
  expect(delRes.ok()).toBeTruthy();
});
