const { test, expect } = require("@playwright/test");
const { setup, login } = require("./team-fixture.cjs");

const VIEWPORTS = [
  { name: "1280", width: 1280, height: 720 },
  { name: "1024", width: 1024, height: 768 },
  { name: "768", width: 768, height: 1024 },
  { name: "390", width: 390, height: 844 },
];

async function measureLayout(page, label) {
  return page.evaluate((tag) => {
    const sw = document.documentElement.scrollWidth;
    const cw = document.documentElement.clientWidth;
    const header = document.querySelector(".desk-header, .app-header");
    const editorBar = document.querySelector(".editor-bar");
    const editorFooter = document.querySelector(".editor-footer");
    const stage = document.querySelector(".stage");
    const inspector = document.querySelector(".inspector");
    const rail = document.querySelector(".admin-rail");
    const work = document.querySelector(".work");
    const rect = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return {
        w: Math.round(r.width),
        h: Math.round(r.height),
        sw: Math.round(el.scrollWidth),
        cw: Math.round(el.clientWidth),
        overflowX: el.scrollWidth > el.clientWidth + 2,
      };
    };
    return {
      tag,
      viewport: `${cw}x${window.innerHeight}`,
      docOverflowX: sw > cw + 2,
      docScrollW: sw,
      header: rect(header),
      editorBar: rect(editorBar),
      editorFooter: rect(editorFooter),
      stage: rect(stage),
      inspector: rect(inspector),
      rail: rect(rail),
      work: rect(work),
    };
  }, label);
}

test("Responsive audit for Admin and Editor across 4 breakpoints", async ({
  page,
  browser,
}) => {
  test.setTimeout(90000);
  await setup(page, "admin");
  await page.locator(".person").first().waitFor();

  const report = [];
  for (const vp of VIEWPORTS) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.waitForTimeout(150);
    const m = await measureLayout(page, `admin-${vp.name}`);
    report.push(m);
    expect(m.docOverflowX).toBe(false);
    expect(m.header.h).toBeLessThanOrEqual(52);
    if (vp.width <= 900) {
      expect(m.work.w).toBeGreaterThanOrEqual(vp.width - 96);
    }
    await page.screenshot({ path: `private/resp-admin-${vp.name}.png` });
  }

  // Drag-resize audit on desktop (1280x720): narrow people pane (220px), custom combobox, user menu alignment
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.waitForTimeout(120);
  expect(await page.locator("select").count()).toBe(0);

  // Drag people pane to min width (220px) & verify header + pills stay single-line
  const peopleHandle = page.getByRole("separator", {
    name: "Thay đổi độ rộng cột thành viên",
  });
  const phBox = await peopleHandle.boundingBox();
  await page.mouse.move(phBox.x + phBox.width / 2, phBox.y + phBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(phBox.x - 160, phBox.y + phBox.height / 2, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(100);
  const peopleHeadBox = await page.locator(".people-head").boundingBox();
  const peopleMetaBox = await page.locator(".people-meta").boundingBox();
  expect(peopleHeadBox.height).toBeLessThanOrEqual(46);
  expect(peopleMetaBox.height).toBeLessThanOrEqual(26);
  await page.screenshot({ path: "private/resp-drag-people-min.png" });
  await peopleHandle.dblclick();

  // Verify custom combobox opens cleanly via portal
  await page.locator(".work-filter-select").click();
  await expect(page.locator(".cselect-popover")).toBeVisible();
  await page.screenshot({ path: "private/resp-custom-combobox.png" });
  await page.keyboard.press("Escape");

  // Verify user menu items align cleanly on the left edge
  await page.locator(".admin-user-btn").click();
  await expect(page.locator(".admin-user-menu")).toBeVisible();
  const acctBox = await page
    .locator(".admin-user-menu .at-trigger")
    .boundingBox();
  const logoutBox = await page
    .locator(".admin-user-menu .admin-user-logout")
    .boundingBox();
  expect(Math.abs(acctBox.x - logoutBox.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(acctBox.width - logoutBox.width)).toBeLessThanOrEqual(2);
  await page.screenshot({ path: "private/resp-user-menu-aligned.png" });
  await page.keyboard.press("Escape");

  const edCtx = await browser.newContext({
    baseURL: "http://127.0.0.1:18761",
    viewport: { width: 1280, height: 720 },
  });
  const edPage = await edCtx.newPage();
  await login(edPage, "alice");
  await edPage.locator(".viewer").first().waitFor();

  // Drag Editor inspector narrow (248px) and wide (420px) + verify zero clipping/wrapping
  expect(await edPage.locator("select").count()).toBe(0);
  const inspTabs = await edPage.locator(".insp-tab").first().boundingBox();
  expect(inspTabs.height).toBeLessThanOrEqual(40);
  const inspHandle = edPage.getByRole("separator", {
    name: /thuộc tính|inspector/i,
  });
  const ihBox = await inspHandle.boundingBox();
  await edPage.mouse.move(ihBox.x + ihBox.width / 2, ihBox.y + ihBox.height / 2);
  await edPage.mouse.down();
  await edPage.mouse.move(ihBox.x - 160, ihBox.y + ihBox.height / 2, { steps: 6 });
  await edPage.mouse.up();
  await edPage.waitForTimeout(100);
  const tightEd = await measureLayout(edPage, "editor-drag-wide-insp");
  expect(tightEd.docOverflowX).toBe(false);
  expect(tightEd.editorBar.h).toBeLessThanOrEqual(46);
  expect(tightEd.editorFooter.overflowX).toBe(false);
  await edPage.screenshot({ path: "private/resp-drag-editor-tight.png" });
  await inspHandle.dblclick();

  for (const vp of VIEWPORTS) {
    await edPage.setViewportSize({ width: vp.width, height: vp.height });
    await edPage.waitForTimeout(150);
    const m = await measureLayout(edPage, `editor-${vp.name}`);
    report.push(m);
    expect(m.docOverflowX).toBe(false);
    expect(m.editorBar.h).toBeLessThanOrEqual(46);
    expect(m.editorFooter.h).toBeLessThanOrEqual(48);
    expect(m.editorFooter.overflowX).toBe(false);
    if (vp.width <= 900) {
      // Inspector auto-closes on narrow viewports so canvas & submit button are never covered
      expect(m.inspector).toBeNull();
    }
    await edPage.screenshot({ path: `private/resp-editor-${vp.name}.png` });
  }
  await edCtx.close();

  console.log("RESPONSIVE_REPORT=" + JSON.stringify(report, null, 2));
});
