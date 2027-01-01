const { test, expect } = require("@playwright/test");
const { login, pickSelect, setup } = require("./team-fixture.cjs");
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

test("Phase 4: Bilingual Gate toggle and Double-Blind Consensus IAA metrics in Insights", async ({
  page,
  browser,
}) => {
  test.setTimeout(90000);
  // 1. Ensure accounts are seeded and log in as admin ONCE
  await setup(page, "admin");
  await page.locator(".person").first().waitFor();

  // 2. Verify Gate bilingual VI/EN toggle in a fresh context (no extra admin login!)
  const gateCtx = await browser.newContext({
    baseURL: "http://127.0.0.1:18761",
  });
  const gatePage = await gateCtx.newPage();
  await gatePage.goto("/");
  await gatePage.locator(".gateway input").first().waitFor();
  await gatePage.locator(".locale-toggle-btn").click();
  await expect(gatePage.locator(".gateway h2")).toHaveText(/Sign in/i);
  await expect(gatePage.getByText("Username")).toBeVisible();
  await gatePage.screenshot({ path: "private/phase4-gate-en.png" });
  await gatePage.locator(".locale-toggle-btn").click();
  await expect(gatePage.locator(".gateway h2")).toHaveText("Đăng nhập");
  await gateCtx.close();

  // 3. Admin creates a Consensus project & uploads 1 PNG
  const createRes = await page.request.post("/api/projects", {
    headers: { "X-Studio": "1" },
    data: {
      name: "IAA Consensus Demo",
      template: "object_detection",
      workflow: "consensus",
    },
  });
  expect(createRes.ok()).toBeTruthy();
  const created = await createRes.json();

  const upRes = await page.request.post(`/api/projects/${created.id}/upload`, {
    headers: { "X-Studio": "1" },
    multipart: {
      files: {
        name: "iaa_01.png",
        mimeType: "image/png",
        buffer: makeSolidPng(320, 240, 72, 98, 128),
      },
    },
  });
  expect(upRes.ok()).toBeTruthy();

  const assignRes = await page.request.post("/api/assign", {
    headers: { "X-Studio": "1", "X-Project": created.id },
    data: { keys: { iaa_01: 0 }, a: "thanh", b: "phuong" },
  });
  expect(assignRes.ok()).toBeTruthy();

  // 4. Both thanh and phuong submit independent boxes in isolated contexts (admin stays logged in)
  for (const [user, boxXy] of [
    ["thanh", [40, 40, 180, 160]],
    ["phuong", [46, 42, 182, 162]],
  ]) {
    const ctx = await browser.newContext({ baseURL: "http://127.0.0.1:18761" });
    const p = await ctx.newPage();
    await login(p, user);
    const taskRes = await p.request.get("/api/task/iaa_01", {
      headers: { "X-Project": created.id },
    });
    expect(taskRes.ok()).toBeTruthy();
    const task = await taskRes.json();
    const draft = {
      ...task.data,
      boxes: [
        {
          id: "real-" + user,
          side: "real",
          cls: task.classes[0],
          xy: boxXy,
          shape: "bbox",
          source: null,
          decision: "manual",
          new: "",
          valid: "",
          match: "",
          occ: "",
          notes: "",
        },
      ],
    };
    const subRes = await p.request.put(
      `/api/task/iaa_01?rev=${task.rev}&submit=true`,
      {
        headers: { "X-Studio": "1", "X-Project": created.id },
        data: draft,
      },
    );
    expect(subRes.ok()).toBeTruthy();
    await ctx.close();
  }

  // 5. Admin refreshes project switcher, opens Reports -> Independent Comparisons -> verifies IAA strip & table
  await page.reload();
  await pickSelect(page, page.locator(".proj-switcher-select"), created.id);
  await page.locator(".insights-trigger").click();
  await page.locator("#insights-admin-panel").waitFor();
  await page.getByRole("tab", { name: /Đối chiếu/ }).click();

  const iaaStrip = page.locator(".insights-iaa-strip");
  await expect(iaaStrip).toBeVisible();
  await expect(iaaStrip).toContainText("IoU trung bình");
  await expect(iaaStrip).toContainText("100.0%");
  await expect(page.locator(".insights-iaa-pill").first()).toContainText("IoU");
  await expect(page.locator(".insights-comp-card table")).toContainText("person");
  await page.screenshot({ path: "private/phase4-iaa-report.png" });

  // Cleanup
  const delRes = await page.request.delete("/api/projects/" + created.id, {
    headers: { "X-Studio": "1" },
  });
  expect(delRes.ok()).toBeTruthy();
  await page.evaluate(() =>
    window.localStorage.removeItem("annotra:project:v1"),
  );
});
