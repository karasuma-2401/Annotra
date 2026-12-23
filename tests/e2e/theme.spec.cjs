const { test, expect } = require("@playwright/test");
test("light by default, remembered dark choice and reset",async({page})=>{
  await page.emulateMedia({colorScheme:"dark"});
  await page.goto("/");
  await expect(page).toHaveTitle("Annotra");
  const theme=async mode=>{
    await expect(page.locator("html")).toHaveAttribute("data-theme",mode);
    await expect(page.locator(".radix-themes").first()).toHaveClass(new RegExp(mode));
    const shade=await page.locator(".gateway").evaluate(el=>{
      for(; el;el=el.parentElement){
        const c=getComputedStyle(el).backgroundColor;
        if(c!=="rgba(0, 0, 0, 0)")return Number(c.match(/[0-9]+/)[0])
      }
      return -1
    });
    if(mode==="light")expect(shade).toBeGreaterThan(180);
    else expect(shade).toBeLessThan(100);
  };
  await theme("light");
  await page.getByLabel("Giao diện tối",{exact:true}).click();
  await page.reload();
  await theme("dark");
  await page.screenshot({path:"private/login-dark.png"});
  await page.getByLabel("Giao diện sáng",{exact:true}).click();
  await theme("light");
  await page.setViewportSize({width:390,height:844});
  expect(await page.evaluate(()=>document.body.scrollWidth)).toBeLessThanOrEqual(390);
  await page.setViewportSize({width:320,height:568});
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(page.locator(".entry-submit")).toBeInViewport();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  const password = page.locator("[name=password]");
  await expect(password).toHaveAttribute("type", "password");
  await page.getByRole("button", { name: "Hiện mật khẩu" }).click();
  await expect(password).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: "Ẩn mật khẩu" }).click();
  await expect(password).toHaveAttribute("type", "password");
  await page.screenshot({path:"private/login-small.png"});
});
