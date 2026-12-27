const { chromium } = require(
  require("path").join(
    process.env.GUARD_REQUIRE_HOST,
    "node_modules/playwright",
  ),
);
const assert = require("assert/strict");
const fs = require("fs");
const path = require("path");
const out = process.env.GUARD_REPORT_DIR;
let checks = [];
const ok = (x) => {
  checks.push(x);
  console.log("OK:", x);
};
async function api(q) {
  const r = await fetch(process.env.GUARD_BASE_URL + "/api/cars" + q);
  assert(r.ok);
  const d = await r.json();
  assert(d.success);
  return d;
}
(async () => {
  const a = await api("?limit=1");
  assert.equal(a.data.length, 1);
  assert(a.scales.includes("1:43"));
  assert(!a.scales.includes("1:64"));
  const b = await api("?scale=1:43");
  assert(b.data.every((c) => c.scale === "1:43"));
  assert(b.scales.includes("1:32"));
  assert.equal(b.total, 1);
  const c = await api("?scale=1:43&divisionId=category-gt3");
  assert.equal(c.total, 1);
  assert(c.data[0].divisions.some((d) => d.id === "category-gt3"));
  const d = await api("?deleted=true");
  assert(d.scales.includes("1:64"));
  assert(!d.scales.includes("1:43"));
  ok("cars-scale-options");
  const catalog = await fetch(process.env.GUARD_BASE_URL + "/api/catalog");
  assert(catalog.ok);
  assert((await catalog.json()).success);
  const firmware = await fetch(
    process.env.GUARD_BASE_URL + "/api/cu-firmware/status",
  );
  assert(firmware.ok);
  assert.equal((await firmware.json()).data.running, false);
  ok("addons-loaded");
  const browser = await chromium.launch({
    executablePath: process.env.GUARD_BROWSER,
    args: ["--no-sandbox"],
  });
  global.browser = browser;
  const p = await browser.newPage({ viewport: { width: 1500, height: 1000 } });
  global.debugPage = p;
  p.setDefaultTimeout(8000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.addInitScript(() => localStorage.setItem("racehubos-lang", "de"));
  const storedScale = () => p.evaluate(() => localStorage.getItem("racehubos-digital-scale"));
  const startup = p.getByTestId("startup-voltage");
  const expectApproved = async () => {
    await p.getByTestId("page-content").waitFor({state:"attached"});
    assert.equal(await startup.count(),0);
  };
  const confirmStartup = async (target) => {
    await startup.waitFor();
    assert.equal(await p.getByTestId("page-content").count(), 0);
    const before = await storedScale();
    const saved = before === "1:24" ? 124 : before === "1:32" ? 132 : null;
    const choice = target || saved || 132;
    const voltage = choice === 132 ? "14,8 V" : "18 V";
    if (saved) {
      assert.equal(await p.getByTestId("startup-" + saved).getAttribute("aria-pressed"), "true");
    } else {
      assert(await startup.getByRole("button", {name:"Spannung bestätigen"}).isDisabled());
    }
    if (saved !== choice) await p.getByTestId("startup-" + choice).click();
    await startup.getByText("Ist das Labornetzteil auf " + voltage + " eingestellt?", {exact:true}).waitFor();
    assert.equal(await storedScale(), before);
    await startup.getByRole("button", {name:"Ja, " + voltage + " eingestellt",exact:true}).click();
    await startup.waitFor({state:"detached"});
    assert.equal(await storedScale(), choice === 132 ? "1:32" : "1:24");
  };
  await p.goto(process.env.GUARD_BASE_URL + "/cars");
  await confirmStartup(132);
  await p.getByTestId("digital-all").click();
  await p.getByTestId("filter-scale").waitFor();
  const scale132 = p.getByTestId("digital-132"), scale124 = p.getByTestId("digital-124");
  assert.match(await scale132.innerText(), /14,8 V/);
  assert.match(await scale124.innerText(), /18 V/);
  const voltageDialog = p.getByRole("alertdialog", {name:/Spannung prüfen/});
  const switchScale = async (target, action = "confirm") => {
    const before = await storedScale();
    const [selector, voltage, scale] = target === 132
      ? [scale132, "14,8 V", "1:32"] : [scale124, "18 V", "1:24"];
    await selector.click();
    await voltageDialog.getByText("Spannung prüfen · DIGITAL " + target, {exact:true}).waitFor();
    await voltageDialog.getByText("Ist das Labornetzteil auf " + voltage + " eingestellt?", {exact:true}).waitFor();
    assert.equal(await storedScale(), before);
    assert.equal(await selector.getAttribute("aria-pressed"), "false");
    const cancel = voltageDialog.getByRole("button", {name:"Abbrechen",exact:true});
    await cancel.waitFor();
    await voltageDialog.locator("button:focus").waitFor();
    assert(await cancel.evaluate(el => el === document.activeElement));
    if (action === "escape") await p.keyboard.press("Escape");
    else if (action === "cancel") {
      await p.screenshot({path:out + "/voltage-check.png"});
      await cancel.click();
    } else await voltageDialog.getByRole("button", {name:"Ja, " + voltage + " eingestellt",exact:true}).click();
    await p.getByTestId("voltage-check").waitFor({state:"detached"});
    assert.equal(await storedScale(), action === "confirm" ? scale : before);
  };
  await switchScale(124, "escape");
  assert.equal(await p.getByTestId("filter-scale").count(), 1);
  await switchScale(124);
  await p.locator("tbody").getByText("Test 124", {exact:true}).waitFor();
  assert.equal(await p.locator("tbody tr").count(), 1);
  assert.equal(await p.getByTestId("filter-scale").count(), 0);
  await p.reload();
  await expectApproved();
  assert.equal(await storedScale(), "1:24");
  await p.getByTestId("digital-all").click();
  await p.reload();
  await expectApproved();
  assert.equal(await storedScale(), null);
  await scale124.click();
  assert.equal(await storedScale(), "1:24");
  assert.equal(await voltageDialog.count(), 0);
  await p.locator("tbody").getByText("Test 124", {exact:true}).waitFor();
  assert.equal(await scale124.getAttribute("aria-pressed"), "true");
  await scale124.click();
  assert.equal(await p.getByTestId("voltage-check").count(), 0);
  await switchScale(132, "cancel");
  assert.equal(await scale124.getAttribute("aria-pressed"), "true");
  assert.equal(await p.locator("tbody tr").count(), 1);
  await switchScale(132);
  await p.locator("tbody").getByText("Test 000", {exact:true}).waitFor();
  assert.equal(await p.locator("tbody tr").count(), 50);
  assert.equal(await p.locator("tbody").getByText("Test 124").count(), 0);
  await p.getByTestId("page-header").getByText(/60 Ergebnisse/).waitFor();
  await p.screenshot({path:out + "/digital-132.png"});
  await p.getByTestId("digital-all").click();
  await p.getByTestId("filter-scale").waitFor();
  ok("digital-voltage-and-cars");
  await p.getByTestId("filter-scale").click();
  await Promise.all([
    p.waitForResponse(
      (r) => r.url().includes("/api/cars?") && r.url().includes("scale=1%3A43"),
    ),
    p.getByTestId("filter-scale-option-1:43").click(),
  ]);
  await p.waitForTimeout(200);
  assert.equal(
    await p
      .getByTestId("filter-scale-option-1:43")
      .getAttribute("aria-checked"),
    "true",
  );
  assert(await p.getByTestId("filter-scale-option-1:32").isVisible());
  await p.keyboard.press("Escape");
  assert.equal(await p.locator("tbody tr").count(), 1);
  assert((await p.locator("tbody").innerText()).includes("Test 060"));
  ok("cars-scale-filter");
  await p.getByTestId("filter-divisions").click();
  await p.getByTestId("filter-divisions-option-category-gt3").click();
  await p.keyboard.press("Escape");
  await p.waitForTimeout(400);
  assert.equal(await p.locator("tbody tr").count(), 1);
  await p.screenshot({
    path: out + "/scale-category-filter.png",
    fullPage: true,
  });
  ok("cars-category-filter");
  await p.getByTestId("filter-scale").click();
  await p.getByTestId("filter-scale-all").click();
  await p.keyboard.press("Escape");
  await p.getByTestId("filter-divisions").click();
  await p.getByTestId("filter-divisions-all").click();
  await p.keyboard.press("Escape");
  await p.waitForTimeout(400);
  assert.equal(await p.locator("tbody tr").count(), 50);
  ok("cars-clear-filter");

  const page1 = await api("?scale=1:32&limit=10"),
    page2 = await api("?scale=1:32&limit=10&offset=10");
  assert.equal(page1.data.length, 10);
  assert.equal(page2.data.length, 10);
  assert(!page1.data.some((x) => page2.data.some((y) => y.id === x.id)));
  const sorted = await api("?sortBy=scale&sortOrder=desc&limit=100");
  const values = sorted.data.map((x) => x.scale).filter(Boolean);
  assert.deepEqual(values, [...values].sort().reverse());
  ok("cars-pagination-sort");
  await p.getByTestId("filter-scale").click();
  await p.getByTestId("filter-scale-option-1:32").click();
  await p.getByTestId("filter-scale-option-1:43").click();
  await p.waitForTimeout(200);
  for (const scale of ["1:32", "1:43"])
    assert.equal(
      await p
        .getByTestId("filter-scale-option-" + scale)
        .getAttribute("aria-checked"),
      "true",
    );
  await p.keyboard.press("Escape");
  ok("cars-multiselect");
  await p.getByTestId("filter-scale").click();
  await p.getByTestId("filter-scale-all").click();
  await p.keyboard.press("Escape");
  await p
    .getByRole("checkbox", { name: "Gelöschte Einträge anzeigen" })
    .check();
  await p.waitForTimeout(200);
  await p.getByTestId("filter-scale").click();
  await p.getByTestId("filter-scale-option-1:64").waitFor();
  assert.equal(await p.getByTestId("filter-scale-option-1:43").count(), 0);
  await p.getByTestId("filter-scale-option-1:64").click();
  await p.keyboard.press("Escape");
  await p.waitForTimeout(200);
  assert.equal(await p.locator("tbody tr").count(), 1);
  ok("cars-deleted-filter");
  await p.goto(process.env.GUARD_BASE_URL + "/local-regressions.html");
  await p.waitForFunction(() => window.harnessReady);
  const plans=p.getByLabel("Rennvorlage",{exact:true});
  await plans.locator('option[value="Langstrecke"]').waitFor({state:"attached"});
  assert.match(await plans.locator('option[value="Familienrunde"]').textContent(),/12 Runden/);
  await plans.selectOption("Langstrecke");
  await p.getByText(/Vorschau · Langstrecke/).waitFor();
  assert.match(await plans.locator('option:checked').textContent(),/30 Min\. · 1 Pflichtstopp · Regen möglich · Schäden möglich · Reifenverschleiß/);
  const start = p.getByRole("button", { name: /^Start(en)?$/, exact: true });
  await start.waitFor();
  assert(await start.isDisabled());
  assert(
    await p.evaluate(() => {
      const b = [...document.querySelectorAll("button")].find((b) =>
        /^Start(en)?$/.test(b.textContent.trim()),
      );
      return !!(
        b.compareDocumentPosition(document.querySelector("table")) &
        Node.DOCUMENT_POSITION_FOLLOWING
      );
    }),
  );
  const beforeStart=p.getByRole("region",{name:"Vor dem Start"});
  await beforeStart.getByText("1 vollständig zugeordnet").waitFor();
  assert.equal(await beforeStart.getByRole("link").count(),4);
  await p.screenshot({path:path.join(out,"start-preview.png")});
  ok("session-start-block");
  await switchScale(132);
  const secondGallery = p.getByRole("button",{name:"Auto nach Bild auswählen · Regler 2", exact:true});
  assert(await secondGallery.isDisabled());
  await p.locator("tbody tr").nth(1).getByRole("combobox").first().click();
  await p.getByRole("option",{name:/Weitere Person/}).click();
  assert.equal(await p.evaluate(()=>window.calls.saved.drivers.find(d=>d.driverId==="extra").carId), null);
  await switchScale(124);
  await p.getByTestId("scale-mismatch").waitFor();
  assert(await secondGallery.isEnabled());
  await secondGallery.click();
  await p.getByRole("dialog").getByText("Ford GT", {exact:true}).waitFor();
  assert.equal(await p.getByRole("dialog").getByText("Carrera Testauto").count(),0);
  await p.keyboard.press("Escape");
  await p.getByTestId("digital-all").click();
  await p.getByTestId("scale-mismatch").waitFor({state:"detached"});
  ok("digital-controller-choices");
  await p.evaluate(() => window.renderCase("ready"));
  await p.waitForTimeout(100);
  assert(await start.isEnabled());
  await start.click();
  assert.equal(await p.evaluate(() => window.calls.start), 1);
  assert(await p.getByText("Testfahrer", { exact: true }).isVisible());
  assert((await p.getByText("Carrera Testauto", { exact: true }).count()) > 0);
  await p.waitForTimeout(200);
  assert.equal(await p.locator("table img").count(), 0);
  assert((await p.locator("table svg").count()) >= 2);
  await p.getByRole("button",{name:"Auto nach Bild auswählen · Regler 2",exact:true}).click();
  const gallery=p.getByRole("dialog");
  assert.equal(await gallery.getByText("Carrera Testauto").count(),0);
  await gallery.getByRole("button",{name:/Ford GT/}).click();
  assert.equal(await p.evaluate(()=>window.calls.saved.drivers.find(d=>d.controller===1).carId),"second");
  await p.locator("tbody tr").nth(1).getByRole("combobox").first().click();
  await p.getByRole("option",{name:/Weitere Person/}).click();
  assert.equal(await p.evaluate(()=>window.calls.saved.drivers.find(d=>d.driverId==="extra").carId),"second");
  ok("assignment-previews");
  await p.evaluate(()=>window.renderCase("service"));
  await p.locator("summary").filter({hasText:"Testfahrer – Regenreifen vorgemerkt · Box anfahren"}).click();
  assert.equal(await p.getByRole("button",{name:/Regenreifen/}).getAttribute("aria-pressed"),"true");
  await p.evaluate(()=>window.renderCase("working"));
  await p.locator("summary").filter({hasText:"noch 4 s · stehen bleiben"}).waitFor();
  const previousViewport=p.viewportSize();
  for (const [mode,width,height,count] of [["board2",1280,720,2],["board6",1366,768,6]]){
    await p.setViewportSize({width,height});
    await p.evaluate(m=>window.renderCase(m),mode);
    const rows=p.getByTestId("leaderboard-row");
    await rows.nth(count-1).waitFor({timeout:5000});
    await p.waitForTimeout(500);
    await p.screenshot({path:path.join(out,mode+".png")});
    const bottom=await rows.last().evaluate(n=>n.getBoundingClientRect().bottom);
    assert(bottom<=height-32,mode+" bottom "+bottom);
    assert.equal(await rows.count(),count);
  }
  await p.setViewportSize(previousViewport);
  await p.evaluate(() => window.renderCase("reset"));
  const reset = p.getByRole("button", { name: "Zurücksetzen", exact: true });
  await reset.click();
  assert.equal(await p.evaluate(() => window.calls.reset), 0);
  await p
    .getByRole("dialog")
    .getByRole("button", { name: "Zurücksetzen", exact: true })
    .click();
  ok("session-reset-confirm");
  const pending = p.getByRole("button", {
    name: "Wird zurückgesetzt …",
    exact: true,
  });
  assert(await pending.isDisabled());
  await pending.dispatchEvent("click");
  assert.equal(await p.evaluate(() => window.calls.reset), 1);
  await p.evaluate(() => window.resolveReset({ success: false }));
  await p.getByRole("alert").waitFor();
  assert((await p.getByRole("alert").innerText()).includes("CU-Verbindung"));
  assert(await reset.isEnabled());
  ok("session-reset");
  await p.evaluate(() => window.renderCase("offline"));
  await p.getByRole("button", { name: /^Start(en)?$/, exact: true }).click();
  await p.getByTestId("start-devices").waitFor();
  assert(await p.getByText("Test-CU", { exact: true }).isVisible());
  assert.equal(await p.evaluate(() => window.calls.connect || 0), 0);
  await p
    .getByTestId("start-devices")
    .getByRole("button", { name: "Verbinden", exact: true })
    .click();
  assert.equal(await p.evaluate(() => window.calls.connect), 1);
  assert.equal(await p.evaluate(() => window.calls.start), 2);
  ok("session-connect-picker");
  const virtualState={session:"grid",active:false,autoReady:true,usb:true,nonce:"grid",
    pauseRevision:0,roster:["Andi","Fritz","Dom"].map((name,id)=>({name,id})),
    slots:[{mode:"human"},{mode:"track"},{mode:"track"}],
    cars:[{id:1,name:"Fritz",paused:false},{id:2,name:"Dom",paused:false}]};
  const mockDrivers=async route=>{
    const cmd=route.request().postDataJSON()||{};
    if(cmd.action==="auto"){virtualState.autoReady=false;virtualState.active=true;}
    if(cmd.action==="pause"){
      assert.equal(cmd.owner,"desk");
      assert.equal(cmd.revision,virtualState.pauseRevision++);
      for(const car of virtualState.cars)if(cmd.id===null || cmd.id===car.id) car.paused=cmd.paused;
    }
    await route.fulfill({json:{...virtualState,owner:cmd.action==="auto"?"desk":undefined}});
  };
  await p.route("**/api/virtual-drivers",mockDrivers);
  await p.evaluate(()=>window.renderCase("virtual"));
  const buttonFor=name=>p.getByRole("button",{name,exact:true});
  await buttonFor("Pause · Fritz").click();
  await buttonFor("Weiterfahren · Fritz").waitFor();
  assert.equal(await buttonFor("Pause · Andi").count(),0);
  assert(await buttonFor("Pause · Dom").isVisible());
  assert.equal(await p.locator("aside.fixed").count(),0);
  await p.getByRole("button",{name:/Alle pausieren/}).click();
  await buttonFor("Weiterfahren · Dom").waitFor();
  await p.getByLabel("Testeingabe").press("v");
  assert(await buttonFor("Weiterfahren · Dom").isVisible());
  await p.getByLabel("Testeingabe").blur();
  await p.keyboard.press("v");
  await buttonFor("Pause · Fritz").waitFor();
  await buttonFor("Pause · Dom").waitFor();
  await p.keyboard.press("v");
  await buttonFor("Weiterfahren · Fritz").waitFor();
  await buttonFor("Weiterfahren · Fritz").click();
  await buttonFor("Pause · Fritz").waitFor();
  assert(await buttonFor("Weiterfahren · Dom").isVisible());
  ok("virtual-individual-all-key");
  await p.evaluate(() => window.renderCase("analysis"));
  await p.getByTestId("lap-analysis").waitFor();
  await p.unroute("**/api/virtual-drivers",mockDrivers);
  const handset=await browser.newPage({viewport:{width:360,height:740},hasTouch:true});
  let stops=0;
  const one={name:"Anna Test",car:"Porsche",controller:2,phase:"race",light:0,position:2,count:4,
    laps:13,best:8634,last:9150,fuel:4,elapsed:132000,penalty:"Noch 2 Rd.",recent:[{number:13,time:9150}],stop:"ready"};
  one.strategy={radio:true,flag:"green",economy:{range:3,due:2,target:15,stops:1}};
  await handset.addInitScript(()=>{
    window.calls=[];
    window.wakeRequests=0;
    Object.defineProperty(navigator,"wakeLock",{configurable:true,value:{async request(kind) {
      if (kind!=="screen" || window.rejectLock) throw Error("blocked");
      window.wakeRequests++;
      const handle=new EventTarget();
      handle.release=async()=>{handle.released=true;handle.dispatchEvent(new Event("release"))};
      window.testHandle=handle;
      return handle;
    }}});
    Object.defineProperty(window,"speechSynthesis",{configurable:true,value:{getVoices:()=>[{localService:true,lang:"de-DE"}],cancel(){},speak(a){window.localVoice=a.voice.localService;window.calls.push(a.text)}}});
    Object.defineProperty(window,"SpeechSynthesisUtterance",{configurable:true,value:class {constructor(text){this.text=text}}});
  });
  let chaosCalls=0;
  one.chaos={state:"ready",key:"once"};
  await handset.route("**/api/fahrer/chaos",async route=>{
    assert.equal(route.request().method(),"POST");
    assert.equal(route.request().headers()["x-chaos"],"once");
    chaosCalls++;one.chaos={state:"stopped"};one.light=1;
    await route.fulfill({status:202,json:{pending:true}});
  });
  one.event={rain:true,rainLeft:80,tyres:"Trockenreifen",limit:7,base:10,fault:"Motorproblem",options:[{key:"wet",label:"Regenreifen",seconds:6},{key:"engine",label:"Motorreparatur",seconds:10}]};
  await handset.route("**/api/fahrer/service/wet",async route=>{
    assert.equal(route.request().method(),"POST");
    assert.equal(route.request().headers()["x-fahrer"],"one");
    one.event.task="wet";one.event.remaining=6;
    await route.fulfill({json:one});
  });
  let preparing=true;
  const handRequest=async route=>{
    assert.equal(route.request().headers()["x-fahrer"],"one");
    if(route.request().method()==="POST"){stops++;one.stop="paused";}
    await route.fulfill({json:preparing?{waiting:true,name:one.name,strategy:{radio:true}}:one});
  };
  await handset.route("**/api/fahrer/live",handRequest);
  await handset.route("**/api/fahrer/stop",handRequest);
  await handset.goto(process.env.GUARD_BASE_URL+"/api/fahrer/#one");
  await handset.locator("#waiting").waitFor();
  await handset.locator("#keepAwake").check();
  await handset.locator("#wakeState").getByText("Aktiv",{exact:true}).waitFor();
  await handset.evaluate(()=>window.testHandle.release());
  await handset.locator("#wakeRetry").waitFor();
  await handset.evaluate(()=>window.rejectLock=true);
  await handset.locator("#wakeRetry").tap();
  assert.equal(await handset.locator("#wakeState").innerText(),"Nicht aktiv");
  await handset.evaluate(()=>window.rejectLock=false);
  await handset.locator("#wakeRetry").tap();
  await handset.evaluate(()=>{
    Object.defineProperty(document,"hidden",{configurable:true,value:true});
    document.dispatchEvent(new Event("visibilitychange"));
  });
  assert(await handset.evaluate(()=>window.testHandle.released));
  await handset.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event("visibilitychange"))});
  await handset.waitForFunction(()=>window.wakeRequests===3);

  await handset.locator("#talk").tap();
  await handset.locator("#fuelCalls").uncheck();
  preparing=false;
  await handset.getByText("Anna Test",{exact:true}).waitFor({timeout:5000});
  assert.equal(await handset.locator("#talk").getAttribute("aria-pressed"),"true");
  assert.equal(await handset.locator("#fuelCalls").isChecked(),false);
  assert.equal(await handset.locator("#wakeState").innerText(),"Aktiv");
  await handset.locator("#awake summary").tap();
  await handset.locator("#keepAwake").uncheck();
  assert(await handset.evaluate(()=>window.testHandle.released));
  await handset.locator("#awake summary").tap();
  await handset.locator("#radio summary").tap();
  await handset.locator("#talk").tap();
  await handset.locator("#radio summary").tap();
  await handset.evaluate(()=>window.calls=[]);
  assert.equal(await handset.locator("#best").textContent(),"8,634 s");
  assert.equal(await handset.locator("#penalty").textContent(),"Noch 2 Rd.");
  assert(await handset.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  for(const [width,height] of [[320,568],[568,320],[360,740]]){
    await handset.setViewportSize({width,height});
    assert(await handset.evaluate(()=>{
      const top=document.querySelector("footer").getBoundingClientRect().top;
      return document.documentElement.scrollWidth<=innerWidth && [...document.querySelectorAll("#actions button")].every(b=>{
        const r=b.getBoundingClientRect();
        return r.top>=0 && r.bottom<=top && r.height>=44;
      }) && document.querySelector("#stop").getBoundingClientRect().bottom<=innerHeight;
    }),"Boxenarbeit und Stopp "+width+"x"+height);
  }
  await handset.screenshot({path:path.join(out,"phone.png")});
  assert.match(await handset.locator('#strategy').textContent(),/Box in 2/);
  await handset.locator('#radio summary').tap();
  const voices=await handset.evaluate(()=>window.speechSynthesis.getVoices());
  await handset.evaluate(()=>window.speechSynthesis.getVoices=()=>[{lang:"de-DE",localService:false}]);
  await handset.locator('#talk').tap();
  assert.equal(await handset.evaluate(()=>window.localVoice),false);
  assert.equal(await handset.locator('#talk').getAttribute('aria-pressed'),'true');
  assert(await handset.locator('#voiceGuide').isHidden());
  await handset.locator('#talk').tap();
  await handset.evaluate(()=>{window.calls=[];window.speechSynthesis.getVoices=()=>[{lang:"en-US",localService:true}]});
  await handset.locator('#talk').tap();
  assert(await handset.locator('#voiceGuide').isVisible());
  assert.equal(await handset.locator('#voiceGuide a').count(),2);
  assert.equal(await handset.locator('#talk').getAttribute('aria-pressed'),'false');
  await handset.locator('#voiceHelp').tap();
  await handset.evaluate(v=>{window.speechSynthesis.getVoices=()=>[{lang:"de-DE",localService:false},...v]},voices);
  await handset.locator('#voiceTest').tap();
  assert.equal(await handset.evaluate(()=>window.localVoice),true);
  assert.equal(await handset.locator('#talk').getAttribute('aria-pressed'),'false');
  await handset.locator('#talk').tap();
  assert.deepEqual(await handset.evaluate(()=>window.calls),["Stimmtest. Der Boxenfunk ist bereit.","Boxenfunk bereit"]);
  await handset.locator("#fuelCalls").check();
  await handset.locator("#fuelTest").tap();
  assert.match(await handset.evaluate(()=>window.calls.at(-1)),/3 Runden.*2 Runden tanken/);
  const announcements=await handset.evaluate(()=>{
    const d={name:"Anna Test",controller:2,light:0,fuel:4,position:2,strategy:{radio:true,flag:"green"}};
    const send=(change)=>{Object.assign(d,change);window.raceRadio(structuredClone(d))};
    const due={state:"due",overdue:0,violations:0,seconds:2,limit:9};
    send({});window.calls=[];
    send({fuel:3});send({pit:true,fuel:4});send({fuel:7});send({fuel:15});send({pit:false});
    send({light:1,pitPenalty:due});send({light:0});
    send({pitPenalty:{...due,overdue:1,limit:6},fuel:2});
    send({pit:true,pitPenalty:{...due,state:"repair"}});
    send({pitPenalty:{...due,state:"invalid",violations:1},fuel:3});
    send({pitPenalty:{...due,state:"ready",violations:1}});
    return window.calls;
  });
  assert.match(announcements.join("|"),/Tankreserve.*Tankvorgang läuft.*Tank voll.*Tanken beendet.*Bahn gestoppt.*Chaos-Boxenstopp.*Stufe 6.*Reparatur läuft.*ungültig.*Ohne Tanken ausfahren/);
  assert.equal(announcements.filter(a=>a.includes("Tankvorgang läuft")).length,1);
  assert(!announcements.slice(5).some(a=>a.includes("Jetzt tanken")));
  await handset.locator('#radio summary').tap();
  await handset.getByRole("button",{name:/Regenreifen/}).tap();
  await handset.getByText(/Box anfahren/).waitFor({timeout:4000});
  one.event.working=true;
  await handset.getByText(/stehen bleiben/).waitFor({timeout:4000});
  ok("phone-service-choice");
  await handset.locator("#stop").tap();
  await handset.getByText("Virtuelle Fahrer pausiert",{exact:true}).waitFor({timeout:4000});
  assert.equal(stops,1);
  assert(await handset.locator("#stop").isDisabled());
  await handset.locator("#chaos").tap();
  await handset.getByText(/CU-Stopp bestätigt/).waitFor({timeout:4000});
  assert.equal(chaosCalls,1);
  assert.equal(stops,1);
  assert(await handset.locator("#chaos").isDisabled());
  await handset.close();
  ok("phone-driver-stop");

  const analysis = p.getByTestId("lap-analysis");
  await analysis.waitFor();
  assert.equal(await analysis.getByTestId("analysis-line").count(), 2);
  assert.equal(await analysis.getByTestId("analysis-incident").count(), 1);
  const radios = analysis.getByRole("radio");
  await radios.nth(1).click();
  assert.equal(await analysis.getByTestId("analysis-end").count(), 2);
  await radios.nth(2).click();
  assert.equal(await analysis.getByTestId("analysis-row").count(), 2);
  assert.equal(
    (
      await analysis.getByTestId("analysis-incidents").first().innerText()
    ).trim(),
    "1",
  );
  ok("lap-analysis");
  await p.evaluate(() => window.renderCase("decimal"));
  await p.getByTestId("decimal-cell").waitFor();
  assert.equal(
    (await p.getByTestId("decimal-cell").innerText()).trim(),
    "9,123s",
  );
  assert((await p.getByTestId("entity-card").innerText()).includes("9,123s"));
  ok("driver-decimals");
  const delayed = [];
  await p.route("**/regression-data?**", async (route) => {
    const u = new URL(route.request().url());
    const query = u.searchParams.get("query");
    const offset = u.searchParams.get("offset");
    const body = {
      success: true,
      data: [{ id: query + "-" + offset }],
      total: 100,
      hasMore: true,
      scales: [query],
    };
    if (query === "slow" || offset === "1") {
      delayed.push(() => route.fulfill({ json: body }));
      return;
    }
    await route.fulfill({ json: body });
  });
  await p.evaluate(() => window.renderCase("list"));
  await p.getByTestId("list-result").waitFor();
  await p.waitForFunction(() =>
    document
      .querySelector('[data-testid="list-result"]')
      .textContent.includes("initial-0"),
  );
  await p.evaluate(() => window.setQuery("slow"));
  await p.waitForTimeout(100);
  await p.evaluate(() => window.setQuery("fast"));
  await p.waitForFunction(() =>
    document
      .querySelector('[data-testid="list-result"]')
      .textContent.includes("fast-0"),
  );
  await delayed.shift()();
  await p.waitForTimeout(100);
  assert((await p.getByTestId("list-result").innerText()).includes("fast-0"));
  await p.evaluate(() => window.loadMore());
  await p.waitForTimeout(100);
  await p.evaluate(() => window.setQuery("new"));
  await p.waitForFunction(() =>
    document
      .querySelector('[data-testid="list-result"]')
      .textContent.includes("new-0"),
  );
  await delayed.shift()();
  await p.waitForTimeout(100);
  const result = JSON.parse(await p.getByTestId("list-result").innerText());
  assert.deepEqual(result.ids, ["new-0"]);
  assert.equal(result.loadingMore, false);
  ok("stale-responses");
  await p.evaluate(() => window.renderCase("status"));
  const popup = p.getByRole("dialog");
  await popup.getByText(/^v[\d.]+ · CU-USB · \/dev\/ttyUSB0$/).waitFor();
  await popup.getByText(/CU verbunden · CU-USB/).waitFor();
  await p.keyboard.press("Escape");
  await popup.waitFor({state:"hidden"});
  assert(await p.evaluate(() => window.statusEvents === null));
  await p.evaluate(() => window.showStatus(true));
  await popup.getByText(/CU verbunden · CU-USB/).waitFor();
  assert.equal(await popup.getByText(/CU verbunden/).count(), 1);
  assert.equal(await popup.getByText(/getrennt/i).count(), 0);
  await p.evaluate(() => window.statusEvents["cu:status"]({start:0,mode:5}));
  await popup.getByText(/CU-Status: Bahn freigegeben/).waitFor();
  await p.evaluate(() => window.changeDevice({socketConnected:false,connectionState:"serverDisconnected"}));
  await popup.getByText(/Echtzeitverbindung getrennt.*Browser/).waitFor();
  assert.equal(await popup.getByText(/CU getrennt/).count(), 0);
  await p.evaluate(() => window.changeDevice({socketConnected:true,connectionState:"live"}));
  await popup.getByText(/Echtzeitverbindung hergestellt/).nth(1).waitFor();
  assert.equal(await popup.getByText(/CU verbunden/).count(), 1);
  await p.evaluate(() => window.changeDevice({deviceAddress:null,connectionState:"cuDisconnected"}));
  await popup.getByText("CU getrennt", {exact:true}).waitFor();
  await p.evaluate(() => window.changeDevice({deviceAddress:"AA:BB:CC:DD:EE:FF",connectionState:"live"}));
  await popup.getByText(/^v[\d.]+ · CU-Bluetooth$/).waitFor();
  await p.evaluate(() => window.changeDevice({deviceAddress:"SIMULATOR",deviceType:"simulator"}));
  await popup.getByText(/^v[\d.]+ · Simulator$/).waitFor();
  ok("status-usb-websocket");
  const plannerState = await fetch(process.env.GUARD_BASE_URL + '/api/addons/track-planner').then(r=>r.json());
  assert(plannerState.data.compatible);
  const enabled = await fetch(process.env.GUARD_BASE_URL+'/api/addons/track-planner',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({enabled:true})});
  assert(enabled.ok);
  await p.goto(process.env.GUARD_BASE_URL+'/tracks/test-track');
  await expectApproved();
  await p.getByTestId('track-profile-actions').getByRole('button').first().click();
  await p.getByTestId('enable-track-editor').click();
  await p.getByTestId('planner-addon-frame').waitFor();
  const plannerFrame=p.frameLocator('[data-testid="planner-addon-frame"]');
  await plannerFrame.getByRole('button',{name:'Speichern',exact:true}).waitFor();
  await p.waitForTimeout(800);
  assert((await plannerFrame.locator('#root').innerText()).length>100);
  assert.equal(await p.getByTestId('planner-addon-host').getByRole('alert').count(),0);
  ok('planner-bridge');
  await p.goto(process.env.GUARD_BASE_URL+'/settings');
  await expectApproved();
  await p.getByTestId('settings-voice').waitFor();
  await p.getByTestId('offline-voices').waitFor();
  assert(await p.locator('summary').getByText('Renngeräusche',{exact:true}).isVisible());
  assert(await p.locator('summary').getByText('Datensicherung und Rücksicherung',{exact:true}).isVisible());
  const finder=p.getByRole("searchbox",{name:"Einstellungen suchen"});
  await finder.fill("wetter");
  assert(await p.locator("summary").filter({hasText:"Zufällige Rennereignisse"}).isVisible());
  await finder.fill("QR Code");
  assert(await p.locator("section").getByRole("link",{name:"Fahrerdisplays"}).first().isVisible());
  await finder.fill("Regen");
  assert(await p.locator("summary").filter({hasText:"Zufällige Rennereignisse"}).isVisible());
  assert(!(await p.locator("summary").filter({hasText:"Chaos-Diagnose"}).isVisible()));
  await p.getByRole("button",{name:"Alle",exact:true}).first().click();
  await p.screenshot({path:path.join(out,"settings-preview.png")});
  await p.goto(process.env.GUARD_BASE_URL+"/settings#chaos");
  await p.reload();
  await expectApproved();
  await p.locator("details#chaos[open]").waitFor();
  await p.locator("#chaos > summary").click();
  await p.route("**/api/rennzentrale/live",async route=>{
    const response=await route.fetch();
    const json=await response.json();
    Object.assign(json.health,{streak:2,timeouts:2,history:[{at:Date.now(),reason:"CU-Zeitüberschreitung",ms:250}]});
    await route.fulfill({json});
  });
  await p.goto(process.env.GUARD_BASE_URL+"/rennzentrale");
  await expectApproved();
  await p.getByText(/2 fehlgeschlagene Abfragen/).waitFor({timeout:6000});
  await p.getByText("CU-Diagnose und Fehlerverlauf",{exact:true}).click();
  await p.getByText(/CU-Zeitüberschreitung · 250 ms/).waitFor();
  await p.unroute("**/api/rennzentrale/live");
  await p.getByRole("button",{name:"Strategie",exact:true}).click();
  await p.getByLabel("1:1-Rennen · Handregler automatisch angleichen",{exact:true}).check();
  await p.getByLabel("1:1-Freies Fahren · Handregler automatisch angleichen",{exact:true}).check();
  await p.getByLabel("Reifenverschleiß",{exact:true}).check();
  await p.getByRole("button",{name:"Strategie speichern"}).click();
  await p.getByText("Gespeichert",{exact:true}).first().waitFor();
  assert.equal((await (await fetch(process.env.GUARD_BASE_URL+"/api/rennzentrale")).json()).options.wear,true);
  assert.equal((await (await fetch(process.env.GUARD_BASE_URL+"/api/rennzentrale")).json()).options.duelPractice,true);
  await p.screenshot({path:path.join(out,"strategie.png")});
  await p.goto(process.env.GUARD_BASE_URL+"/settings");
  await expectApproved();
  ok('local-settings');
  assert.equal(await p.getByText(/Ghostcar-Diagnose/).count(),0);
  const controlSummary=p.locator("summary").filter({hasText:"Virtueller Handregler"});
  const endpoint="/api/virtual-controller";
  const vc=await fetch(process.env.GUARD_BASE_URL+endpoint);
  assert(vc.ok);assert.equal((await vc.json()).phase,"idle");
  const requests=[];
  let state={phase:"idle",usb:true,free:true,events:[]};
  await p.route("**"+endpoint,async route=>{
    if(route.request().method()==="POST"){
      const body=route.request().postDataJSON();requests.push(body);
      if(body.action==="check")state={...state,phase:"ready",token:"test",green:true,version:"5339"};
      if(body.action==="stop")state={...state,phase:"idle"};
    }
    await route.fulfill({json:state});
  });
  await controlSummary.click();
  const gas=p.getByRole("button",{name:"Gasimpuls",exact:true});
  await gas.waitFor();assert(await gas.isDisabled());
  await p.getByRole("button",{name:"CU prüfen · ohne Gas"}).click();
  await p.getByLabel("Reglerplatz",{exact:false}).first().selectOption("6");
  assert(await gas.isDisabled());
  await p.getByLabel(/Die Bahn ist frei/).check();
  const pulse=p.waitForRequest(r=>r.method()==="POST"&&r.url().endsWith(endpoint));
  await gas.click();
  assert.deepEqual((await pulse).postDataJSON(),{action:"pulse",slot:6,gas:2,lane:false,ms:150,token:"test",confirmed:true});
  assert.deepEqual(requests.map(r=>r.action),["check","pulse"]);
  await p.getByRole("button",{name:/Impuls abbrechen/}).click();
  await p.getByText(/USB verbunden · Inaktiv/).waitFor();
  await controlSummary.click();
  ok("virtual-controller");
  const eventPanel=p.locator("summary").filter({hasText:"Zufällige Rennereignisse"});
  await eventPanel.click();
  const enabledEvents=p.getByLabel("Zufällige Ereignisse aktivieren");
  await enabledEvents.waitFor();
  assert(!(await enabledEvents.isChecked()));
  await enabledEvents.check();
  await p.getByLabel("Motorreparatur (s)").fill("12");
  await p.getByRole("button",{name:"Ereignisse speichern"}).click();
  await p.getByText("Ereignisse gespeichert.").waitFor();
  await eventPanel.click();
  ok("race-events-settings");
  const driverPanel=p.locator("summary").filter({hasText:"Virtuelle Fahrer"});
  await driverPanel.click();
  await p.getByLabel("Neuer virtueller Fahrer").fill("Testpilot "+Date.now());
  await p.getByRole("button",{name:"Virtuellen Fahrer anlegen"}).click();
  await p.getByText("Virtueller Fahrer angelegt",{exact:true}).waitFor();
  const pilotId=await p.getByLabel("Fahrerprofil",{exact:true}).inputValue();
  assert(pilotId);
  assert(await p.getByLabel("Dynamisch im Rennen").isChecked());
  await p.getByLabel("Dynamisch im freien Fahren").check();
  const occupancy = p.getByLabel("Boxenbelegung prüfen", { exact: true });
  assert(await occupancy.isChecked());
  await occupancy.uncheck();
  await p.getByLabel("Tanken ab (von 15)").selectOption("5");
  await p.getByLabel("K1 vor Box",{exact:true}).selectOption("1");
  await p.getByText("Fahrprofil speichern",{exact:true}).click();
  await p.getByText("Fahrprofil gespeichert",{exact:true}).waitFor();
  const profiles=await (await fetch(process.env.GUARD_BASE_URL+"/api/virtual-drivers/profiles")).json();
  const pilot=profiles.profiles.find(d=>d.id===pilotId);
  assert.equal(pilot.config.racePace,true);
  assert.equal(pilot.config.practicePace,true);
  assert.equal(pilot.config.k1,1);
  assert.equal(pilot.config.checkPitOccupancy, false);
  assert.equal(pilot.config.fuelAt,5);assert.equal(pilot.config.autoFuel,true);
  const idle=await (await fetch(process.env.GUARD_BASE_URL+"/api/virtual-drivers")).json();
  assert(idle.slots.every(d=>d.mode==="human"));
  assert.equal(idle.active,false);
  await driverPanel.click();
  await driverPanel.click();
  await p.locator("summary").filter({hasText:"Testfahrt-Diagnose"}).click();
  await p.getByRole("button",{name:"Aufzeichnung starten",exact:true}).click();
  await p.getByText(/Aufzeichnung aktiv · noch/).waitFor();
  await p.getByRole("button",{name:"Aufzeichnung stoppen",exact:true}).click();
  await p.getByText(/Aufzeichnung aus · 0 Einträge/).waitFor();
  await driverPanel.click();
  ok("driver-diagnosis");
  ok("virtual-drivers");
  await p.getByRole("link",{name:"Fahrerdisplays",exact:true}).first().click();
  await p.getByRole("heading",{name:"Fahrerdisplays",exact:true}).waitFor();
  const opened=p.waitForResponse(r=>r.url().includes("/api/fahrer/displays/")&&r.request().method()==="POST");
  await p.getByRole("button",{name:"QR-Code anzeigen"}).click();
  assert(await p.getByRole("group",{name:"Schnellwahl Fahrer"}).isVisible());
  await p.getByLabel("Größere Schrift").check();
  await p.getByRole("button",{name:"Anzeige speichern"}).click();
  await p.getByText(/Gespeichert · Das Handy/).waitFor();
  const displayInfo=await (await opened).json();
  const second=await browser.newPage({viewport:{width:360,height:740}});
  await second.goto(process.env.GUARD_BASE_URL+"/api/fahrer/#"+displayInfo.token);
  await second.locator("#waiting").waitFor();
  await second.locator("#voiceTest").waitFor();
  assert(await second.locator("#stop").isDisabled());
  assert(await second.locator("#chaos").isDisabled());
  assert(await second.getByLabel("Größere Schrift").isChecked());
  await second.getByLabel("Größere Schrift").uncheck();
  await second.getByText("Anzeige gespeichert",{exact:true}).waitFor();
  await p.waitForFunction(()=>![...document.querySelectorAll("label")].find(n=>n.textContent.includes("Größere Schrift")).querySelector("input").checked);
  await second.screenshot({path:path.join(out,"vorstart.png")});
  await p.getByText("● Verbunden",{exact:true}).waitFor();
  p.once("dialog",d=>d.accept());
  await p.getByRole("button",{name:"Verbindung trennen",exact:true}).click();
  await second.getByText(/Link abgelaufen/).waitFor();
  await second.close();
  await p.getByRole("link",{name:"Rennereignisse",exact:true}).first().click();
  await p.getByLabel("Motorreparatur (s)").waitFor();
  assert.equal(await p.getByLabel("Motorreparatur (s)").inputValue(),"12");
  await p.getByRole("link",{name:"Virtuelle Fahrer",exact:true}).first().click();
  await p.getByRole("heading",{name:"Virtuelle Fahrer"}).waitFor();
  const rename=p.getByLabel("Name des virtuellen Fahrers");
  await rename.fill("Dom Test");
  await p.getByRole("button",{name:"Fahrprofil speichern",exact:true}).click();
  await p.getByText("Fahrprofil gespeichert",{exact:true}).waitFor();
  await p.reload();
  await expectApproved();
  await p.getByRole("button",{name:/Dom Test/}).waitFor();
  assert.equal(await p.getByLabel("Fahrerprofil",{exact:true}).inputValue(),pilotId);
  assert.equal(await occupancy.isChecked(), false);
  assert.equal(await p.getByLabel("Tanken ab (von 15)").inputValue(),"5");
  ok("virtual-driver-rename");
  const auto=p.getByLabel("Bevorzugtes Auto",{exact:true});
  await auto.selectOption({index:1});
  const carChoice=await auto.inputValue();
  await p.getByTestId("assigned-car").waitFor();
  await auto.selectOption({index:0});
  await p.getByRole("button",{name:"Auto nach Bild auswählen"}).click();
  await p.locator("fieldset button[aria-pressed]").filter({has:p.locator("span.break-words")}).first().click();
  assert.equal(await auto.inputValue(),carChoice);
  await p.getByRole("button",{name:"Zuordnung und Profil speichern"}).click();
  await p.getByLabel("Regler zum Anlernen").waitFor();
  await p.reload();
  await expectApproved();
  await p.getByLabel("Regler zum Anlernen").selectOption("4");
  assert.equal(await auto.inputValue(),carChoice);
  const pairButton=p.getByRole("button",{name:/Auto anlernen/});
  assert(await pairButton.isDisabled());
  const onlyCar=p.getByLabel(/Nur das ausgewählte Auto/);
  await onlyCar.check();assert(await pairButton.isEnabled());
  await p.getByTestId("assigned-car").waitFor();
  await p.getByLabel("Regler zum Anlernen").selectOption("2");
  assert(await pairButton.isDisabled());
  const missing=await fetch(process.env.GUARD_BASE_URL+"/api/virtual-drivers/pair",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({driverId:pilotId,carId:carChoice,slot:2})});
  assert.equal(missing.status,400);
  ok("virtual-driver-car");
  await p.goto(process.env.GUARD_BASE_URL+'/settings');
  await expectApproved();
  await p.locator("summary").filter({hasText:"Automatische Chaos"}).click();
  const modeSelect=p.getByLabel("Freigabe der Originalgeschwindigkeit");
  await modeSelect.selectOption("pit");
  await p.getByText(/60 %, 40 % und 30 %/).waitFor();
  await p.getByText(/Steigt der Tankstand vor der Ausfahrt/).waitFor();
  await modeSelect.selectOption("lap");
  const extra=p.getByLabel("Zusatzstrafe bei Übertragung");
  const showButton=p.getByLabel("Schalter für Zusatzstrafe während der Chaos-Pause anzeigen");
  assert(await showButton.isChecked());
  await showButton.uncheck();
  await extra.uncheck();
  await p.getByText("Die normale Strafe kann ohne Zuschlag übertragen werden.").waitFor();
  await extra.check();
  await p.getByLabel("Höhe der Zusatzstrafe").selectOption("custom");
  await p.getByLabel("Zusätzliche Runden").fill("3");
  const saved=p.waitForResponse(r=>r.url().endsWith("/api/chaos-penalty") && r.request().method()==="PUT");
  await extra.locator("xpath=ancestor::form").getByText("Speichern",{exact:true}).click();
  const savedRules=await (await saved).json();
  assert.equal(savedRules.trigger,"separate");
  assert.equal(savedRules.extraLaps,3);
  assert.equal(savedRules.showExtraButton,false);
  assert.equal(savedRules.extraEnabled,true);
  const choice={token:"test-stop",showExtraButton:false,extraEnabled:true,trigger:0,assigned:0,duration:1,transferDuration:4,unit:"Rd.",
    drivers:Array.from({length:6},(_,id)=>({id,name:"Pilot "+(id+1),active:true}))};
  const {serverId} = await (await fetch(process.env.GUARD_BASE_URL+"/api/bluetooth/status")).json();
  assert(serverId);
  await p.route("**/api/bluetooth/status",r=>r.fulfill({json:{connected:true,deviceType:"controlUnit",
    lastStatusAt:Date.now(),serverTime:Date.now(),serverId,lastStatus:{start:1,mode:5,pit:[],fuel:[]},chaosChoice:choice}}));
  await p.route("**/api/chaos-penalty/assign",r=>r.fulfill({json:{success:true}}));
  await p.reload();
  await expectApproved();
  await p.getByText("Auslöser",{exact:true}).waitFor();
  await p.getByRole("button",{name:/Pilot [1-6]/}).nth(5).waitFor();
  assert.equal(await p.getByRole("button",{name:/Pilot [1-6]/}).count(),6);
  const transfer=p.waitForRequest(r=>r.url().endsWith("/api/chaos-penalty/assign"));
  await p.getByRole("button",{name:/Pilot 4/}).click();
  assert.deepEqual((await transfer).postDataJSON(),{token:"test-stop",controller:3});
  await p.route("**/api/chaos-penalty/extra",r=>r.fulfill({json:{success:true}}));
  assert.equal(await p.getByRole("button",{name:"Zusatzstrafe AN"}).count(),0);
  choice.showExtraButton=true;
  await p.reload();
  await expectApproved();
  const toggle=p.waitForRequest(r=>r.url().endsWith("/api/chaos-penalty/extra"));
  await p.getByRole("button",{name:"Zusatzstrafe AN"}).click();
  assert.deepEqual((await toggle).postDataJSON(),{token:"test-stop",enabled:false});
  const clearPenalty=p.waitForRequest(r=>r.url().endsWith("/api/chaos-penalty/assign"));
  await p.getByRole("button",{name:/Keiner · keine Strafe/}).click();
  assert.deepEqual((await clearPenalty).postDataJSON(),{token:"test-stop",controller:null});
  ok("chaos-transfer");
  // Drive the real draft editor and the preference API in the isolated database.
  await p.unroute("**/api/bluetooth/status");
  const presetApi = async (path, method="GET", body) => {
    const response = await fetch(process.env.GUARD_BASE_URL + "/api/" + path, {
      method, headers:{"Content-Type":"application/json"}, body:body && JSON.stringify(body),
    });
    const data = await response.json();
    assert(response.ok && data.success, data.error || path);
    return data.data;
  };
  const draft = await presetApi("sessions","POST",{type:"practice",trackId:"test-track",name:"Vorwahltest"});
  const draftPath = "sessions/" + draft.id;
  const slot = {controller:0,gridPos:4,driverId:pilotId};
  await presetApi(draftPath+"/drivers","PUT",{drivers:[{...slot,carId:"regression-0"}]});
  await p.goto(process.env.GUARD_BASE_URL+"/race");
  await expectApproved();
  await scale132.click();
  const presetPanel = p.getByTestId("session-section");
  await presetPanel.getByText("Test 000",{exact:false}).first().waitFor();
  const checkSlot = async (system,carId) => {
    await p.getByTestId("controller-preset").filter({hasText:"DIGITAL "+system+" · "+(carId?1:0)+" von 6"}).waitFor();
    const actual = (await presetApi(draftPath)).drivers;
    assert.equal(actual.length,1);
    const {driverId,controller,gridPos,carId:assigned} = actual[0];
    assert.deepEqual({driverId,controller,gridPos,carId:assigned},{...slot,carId});
  };
  await switchScale(124);
  await checkSlot("124",null);
  await p.getByRole("button",{name:"Auto nach Bild auswählen · Regler 1",exact:true}).click();
  await p.getByRole("dialog").getByRole("button",{name:/Test 124/}).click();
  await checkSlot("124","regression-scale-24");
  await switchScale(132);
  await checkSlot("132","regression-0");
  await p.reload();
  assert.equal(await storedScale(), "1:32");
  await expectApproved();
  assert.equal((await presetApi(draftPath)).drivers[0].carId, "regression-0");
  await checkSlot("132","regression-0");
  await switchScale(124, "escape");
  await checkSlot("132","regression-0");
  ok("digital-voltage-confirmation");
  await switchScale(124);
  await checkSlot("124","regression-scale-24");
  await p.screenshot({path:out+"/controller-presets.png"});
  await presetPanel.locator("tbody tr").first().getByRole("combobox").nth(1).click();
  await p.getByRole("option",{name:"---",exact:true}).click();
  await checkSlot("124",null);
  await switchScale(132);
  await checkSlot("132","regression-0");
  await switchScale(124);
  await checkSlot("124",null);
  ok("controller-scale-restore");
  // A fresh server process must require confirmation even in a reused tab.
  await p.route("**/api/bluetooth/status",r=>r.fulfill({json:{
    connected:false, serverTime:Date.now(), serverId:"simulated-restart"
  }}));
  await p.evaluate(() => window.dispatchEvent(new Event("pageshow")));
  await startup.waitFor();
  assert.equal(await presetPanel.count(),0);
  assert.equal(await storedScale(),"1:24");
  await p.keyboard.press("Escape");
  await p.keyboard.press("Enter");
  await p.mouse.click(10,10);
  assert(await startup.isVisible());
  await p.screenshot({path:out + "/startup-voltage.png"});
  await p.getByTestId("startup-132").click();
  assert.equal(await storedScale(), "1:24");
  await p.getByTestId("startup-124").click();
  await confirmStartup(132);
  await checkSlot("132","regression-0");
  ok("startup-voltage-confirmation");
  assert.equal(errors.length, 0, errors.join("\n"));
  await browser.close();

  // Exercise a real restore exclusively in the disposable guard instance.
  const proof = JSON.parse(fs.readFileSync(path.join(process.env.GUARD_HOST, ".guard-sandbox.json")));
  assert(proof.token && proof.token === process.env.RACEHUBOS_GUARD_SANDBOX_TOKEN);
  assert.equal(new URL(process.env.GUARD_BASE_URL).hostname, "127.0.0.1");
  const callApi = async (route, method = "GET", body) => {
    const response = await fetch(process.env.GUARD_BASE_URL + "/api/" + route, {
      method, headers: { "Content-Type": "application/json" },
      body: body && JSON.stringify(body),
    });
    const result = await response.json();
    assert(response.ok, route + " " + JSON.stringify(result.error));
    return result;
  };
  const settingsSnapshot = async () => ({
    events: await callApi("race-events"),
    rules: await callApi("chaos-penalty"),
    sectors: (await callApi("sector-timing")).data.enabled,
    config: (await callApi("virtual-drivers/profiles")).profiles.find(d => d.id === pilotId).config,
  });
  const Database = require('better-sqlite3');
  const zip = new (require('jszip'))();
  const master = new Database(':memory:');
  master.exec("CREATE TABLE DriverItems (Driver TEXT); CREATE TABLE CarItems (Car TEXT); CREATE TABLE CourseItems (Course TEXT); INSERT INTO DriverItems VALUES ('Testfahrer XP')");
  zip.file('Database.SQLite/CPV2Stamm', master.serialize());
  master.close();
  const form = new FormData();
  form.set('file', new Blob([await zip.generateAsync({type:'nodebuffer'})]), 'probe.zip');
  const response = await fetch(process.env.GUARD_BASE_URL + '/api/data/cockpit/preview', {method:'POST', body:form});
  const imported = await response.json();
  assert(response.ok, imported.error);
  assert.equal(imported.data.rows.drivers[0].data.name, 'Testfahrer XP');
  ok("cockpit-worker-preview");
  const original = await settingsSnapshot();
  const archive = await callApi("data/backup", "POST", {});
  const backup = await callApi("data/download/" + archive.id);
  assert.equal(original.events.repairSeconds,12);
  const changed = {
    events:{...original.events,enabled:false},
    rules: { ...original.rules, race: !original.rules.race },
    sectors: !original.sectors,
    config: { ...original.config, checkPitOccupancy: true, fuelAt: original.config.fuelAt === 4 ? 5 : 4 },
  };
  await callApi("race-events","PUT",changed.events);
  await callApi("chaos-penalty", "PUT", changed.rules);
  await callApi("sector-timing", "PUT", { enabled: changed.sectors });
  await callApi("virtual-drivers/profiles", "PUT", { driverId: pilotId, config: changed.config });
  assert.deepEqual(await settingsSnapshot(), changed);
  const preview = await callApi("data/restore/preview", "POST", { backup });
  await callApi("data/restore", "POST", { id: preview.id, confirmed: true });
  assert.deepEqual(await settingsSnapshot(), original);
  ok("restore-driver-preferences");
  fs.writeFileSync(
    out + "/checks.json",
    JSON.stringify({ checks, errors }, null, 2),
  );
})().catch(async (e) => {
  if (global.debugPage)
    await global.debugPage
      .screenshot({ path: out + "/failure.png", fullPage: true })
      .catch(() => {});
  if (global.browser) await global.browser.close().catch(() => {});
  fs.writeFileSync(out + "/checks-failure.txt", String(e.stack));
  console.error(e);
  process.exit(1);
});
