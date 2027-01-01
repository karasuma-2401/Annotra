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

  const edCtx = await browser.newContext({
    baseURL: "http://127.0.0.1:18761",
    viewport: { width: 1280, height: 720 },
  });
  const edPage = await edCtx.newPage();
  await login(edPage, "alice");
  await edPage.locator(".viewer").first().waitFor();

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
