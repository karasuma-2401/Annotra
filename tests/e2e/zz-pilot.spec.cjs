const {test, expect}=require("@playwright/test");
const {login}=require("./team-fixture.cjs");

test("admin coordination on a private pilot",async({page})=>{
 test.setTimeout(60000);
 const errors=[];
 page.on("pageerror",e=>errors.push(e.name));
 await login(page,"admin");
 const headers={"X-Studio":"1"};
 const initial=await (await page.request.get("/api/plan")).json();
 if(initial.pending && !initial.rows.length){
   for(const name of ["trial1","trial2"]){
     const invitation=await page.request.post("/api/members",{headers,data:{name,role:"both"}});
     const client=await page.context().browser().newContext({baseURL:"http://127.0.0.1:18761"});
     const loginResult=await client.request.post("/api/login",{headers,data:{name,password:"Local-fixture-only-2026",invite:(await invitation.json()).code}});
     expect(loginResult.ok()).toBeTruthy();
     await client.close();
   }
 }
 await page.getByRole("button",{name:/Điều phối/i}).first().click();
 const dialog=page.locator(".pilot-dialog");
 await expect(dialog).toBeVisible();
 const data=JSON.parse(require("node:child_process").execFileSync(".venv/Scripts/python.exe",["-c","import json; from pathlib import Path; from backend.domain.model import load_project; print(json.dumps(list(load_project(Path('private/fixture/manifest.json'))[1].values())[:3]))"],{encoding:"utf8"}));
 const reply=page.waitForResponse(r=>r.url().endsWith("/api/preflight"));
 await dialog.locator('input[type=file]').setInputFiles({name:"sample.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(data))});
 expect((await reply).status()).toBe(200);
 await expect(dialog.locator('[role=status]').first()).toBeVisible();
 await page.screenshot({path:"private/coordination.png"});
 for(const id of ["plan","decisions","locked"]){
   await page.locator("#pilot-tab-"+id).click();
   await expect(page.locator("#pilot-panel-"+id)).toBeVisible();
   if(id==="plan" && (initial.pending || initial.rows.length)){
     const result=page.waitForResponse(r=>r.url().endsWith("/api/plan") && r.request().method()==="POST");
     await dialog.getByRole("button",{name:/Áp dụng phân công/}).click();
     expect((await result).status()).toBe(200);
     expect((await (await page.request.get("/api/plan")).json()).rows).toHaveLength(0);
   }
 }
 await page.keyboard.press("Escape");
 await expect(page.getByRole("button",{name:/Điều phối/i}).first()).toBeVisible();
 await expect(dialog).toBeHidden();
 expect(errors).toEqual([]);
});
