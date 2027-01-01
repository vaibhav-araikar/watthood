// Run in the disposable Step 365 snapshot only. No credentials or production API.
import assert from "node:assert/strict";
import { realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { setTimeout as delay } from "node:timers/promises";
import { customer, openRouting, route } from "./stagingRouting.mjs";
import { certificate, bundle } from "./verify-staging-routing.mjs";
import { withBrowser, monitor } from "./stagingBrowser.mjs";
import { fixture } from "./discoveryFixture.mjs";

let phase = "snapshot";
async function labBundle(root) {
  const dir = join(root, "frontend");
  const prod = await bundle(root, "frontend");
  process.chdir(dir);
  const require = createRequire(join(dir, "package.json"));
  const vite = await import(pathToFileURL(require.resolve("vite")).href);
  const seen = new Set();
  const replacements = new Map(Object.entries(fixture).map(([file, code]) =>
    [vite.normalizePath(join(dir, "src", file)), code]));
  const result = await vite.build({
    root: dir, mode: "production", envDir: false, logLevel: "warn",
    plugins: [{
      name: "watthood-local-discovery", enforce: "pre",
      load(id) {
        const path = vite.normalizePath(id);
        if (!replacements.has(path)) return null;
        seen.add(path);
        return replacements.get(path);
      },
    }],
    build: { write: false, sourcemap: false, emptyOutDir: false },
  });
  assert.equal(seen.size, replacements.size);
  const files = new Map();
  for (const build of [result].flat()) {
    for (const output of build.output) {
      const name = output.fileName;
      assert.equal(route(customer, "GET", name === "index.html" ? "/" : "/" + name), name);
      files.set(name, Buffer.from(output.type === "chunk" ? output.code : output.source));
    }
  }
  assert.ok(files.has("index.html"));
  if (prod.has("favicon.svg")) files.set("favicon.svg", prod.get("favicon.svg"));
  return files;
}

async function exercise(call, watch, port) {
  const origin = "https://" + customer + ":" + port;
  async function evaluate(expression) {
    const r = await call("Runtime.evaluate", {expression, returnByValue:true, awaitPromise:true});
    assert.ok(!r.exceptionDetails);
    return r.result.value;
  }
  async function wait(condition) {
    const until = Date.now() + 15000;
    while (Date.now() < until) {
      if (await evaluate("Boolean(" + condition + ")")) return;
      await delay(60);
    }
    throw Error("Timed out");
  }
  const q = s => "document.querySelector(" + JSON.stringify(s) + ")";
  const button = text => "Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()===" + JSON.stringify(text) + ")";
  const click = selector => evaluate(q(selector) + ".click()");
  const callCount = op => "window.whLab.calls.filter(c=>c.op===" + JSON.stringify(op) + ").length";
  const submit = () => click(".wh-discovery-primary");
  const card = q(".wh-discovery-card");
  const link = q(".wh-discovery-details a");
  const address = q(".wh-details-address");
  const price = 'input[step="0.01"]';
  const latitude = '.wh-discovery-manual input[min="-90"]';
  async function visit(path, ready) {
    await evaluate("window.__oldDiscovery=true");
    const url = origin + path;
    const nav = await call("Page.navigate", {url});
    assert.ok(!nav.errorText);
    await wait('!window.__oldDiscovery && !document.hidden && document.readyState==="complete" && location.href===' +
      JSON.stringify(url) + " && window.whLab && (" + ready + ")");
  }
  async function change(selector, value) {
    await evaluate('(()=>{const el=' + q(selector) + ';' +
      'Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(el,'+JSON.stringify(value)+');' +
      'el.dispatchEvent(new Event("input",{bubbles:true}))})()');
  }
  async function release() {
    assert.equal(await evaluate("whLab.held.signal.aborted"), true);
    await evaluate("whLab.held.release()");
    await evaluate("new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))");
  }
  async function fits() {
    assert.equal(await evaluate("document.documentElement.scrollWidth<=document.documentElement.clientWidth+1"), true);
  }
  const pin = 'whLab.markers.find(m=>m.map && m.title.startsWith("Approximate"))';
  await call("Page.bringToFront");
  await call("Emulation.setFocusEmulationEnabled", {enabled:true});
  for (const [width,height] of [[1280,900],[390,844],[320,640]]) {
    phase = width + " discovery fixture";
    await call("Emulation.setDeviceMetricsOverride", {width,height,deviceScaleFactor:1,mobile:width<800});
    phase = width + " home and nearby";
    await visit("/", q(".wh-hood-cta"));
    await fits();
    assert.equal(await evaluate(q(".wh-hood-cta")+".getAttribute('href')"),"/discover");
    await click(".wh-hood-cta");
    const gps = q(".wh-gps");
    await wait(gps);
    assert.equal(await evaluate("whLab.gpsCount===0 && whLab.mapCount===0 && whLab.calls.length===0"),true);
    await evaluate('whLab.gpsMode="denied"');
    await click(".wh-gps");
    await wait(q(".wh-discovery-error")+'?.textContent.includes("permission")');
    assert.equal(await evaluate(callCount("nearby")),0);
    await fits();
    await evaluate('whLab.gpsMode="ok"; whLab.more=true');
    await click(".wh-gps");
    await wait(card+" && "+q(".wh-result-header select"));
    assert.equal(await evaluate('whLab.calls.length===1 && whLab.mapCount===0 && whLab.calls[0].args.lat==="19.012000" && whLab.calls[0].args.lng==="72.880000"'),true);
    assert.equal(await evaluate('getComputedStyle('+q(".wh-discovery-results")+').maxHeight'), "none");
    assert.equal(await evaluate('Array.from(document.querySelectorAll(".wh-discovery button:not([hidden]),.wh-discovery select")).filter(el=>el.getClientRects().length).every(el=>el.getBoundingClientRect().height>=44)'),true);
    await evaluate('(()=>{const el='+q(".wh-result-header select")+';el.value="price";el.dispatchEvent(new Event("change",{bubbles:true}))})()');
    await wait(card+'.textContent.includes("6.00")');
    assert.equal(await evaluate(callCount("nearby")),1);
    await fits();
    phase = width + " empty and retry";
    await evaluate('whLab.more=false; whLab.empty=true');
    await submit();
    await wait(button("Search within 20 km"));
    await evaluate('whLab.empty=false');
    await evaluate(button("Search within 20 km")+".click()");
    await wait(card);
    assert.equal(await evaluate("whLab.calls.at(-1).args.radiusKm"),20);
    await evaluate("whLab.problem=503");
    await submit();
    await wait(q(".wh-discovery-error")+" && !"+card);
    await evaluate("whLab.problem=0");
    await submit();
    await wait(card);
    await click(".wh-discovery-card");
    await wait(link);
    await click(".wh-back-results");
    await wait("!"+link+" && "+card);
    await evaluate("whLab.noMap=true");
    await click(".wh-map-toggle");
    await wait(q('.wh-discovery-map [role="alert"]')+" && "+card);
    await fits();
    phase = width + " late GPS";
    await evaluate('whLab.gpsMode="waiting"');
    await click(".wh-gps");
    await wait("whLab.finishGPS && !"+card);
    await click(".wh-discovery-manual summary");
    await change(latitude, "20");
    await evaluate("whLab.finishGPS()");
    await wait(q(latitude)+'.value==="20" && !'+card);
    assert.equal(await evaluate(callCount("nearby")),5);
    console.log("PASS | "+width+"px | GPS denial, nearby list, sort, empty, retry, map failure and late GPS");

    phase = width + " discovery fixture";
    await visit("/discover", q(".wh-gps"));
    await click(".wh-map-toggle");
    await wait("whLab.pick && "+q(".wh-discovery-area:enabled"));
    await click(".wh-place-toggle");
    await wait("whLab.place");
    phase = width + " late place result";
    await evaluate("whLab.place()");
    await wait("whLab.resolvePlace && " + q(".wh-gps:disabled"));
    await evaluate("whLab.pick(19,72)");
    await wait(q(latitude)+'.value==="19" && '+q(".wh-discovery-primary:enabled"));
    await evaluate("whLab.resolvePlace()");
    await click(".wh-discovery-locationbar button[aria-expanded]");
    await wait(q("#wh-filter-options:not([hidden]) "+price));
    await change(price, "8.999");
    phase = width + " price precision";
    await submit();
    await wait(q(".wh-discovery-error")+'?.textContent.includes("decimal")');
    assert.equal(await evaluate(callCount("nearby")),0);
    await change(price, "8.50");
    await submit();
    phase = width + " listing and map";
    await wait(card + " && " + pin);
    assert.equal(await evaluate("whLab.calls[0].args.maxPricePaise===850 && whLab.calls[0].args.lat==='19.000000'"), true);
    assert.deepEqual(await evaluate(pin+".position"), {lat:19.01,lng:72.88});
    await evaluate(pin+".click()");
    await wait(link);
    assert.equal(await evaluate(link+".getAttribute('href')"),"/book/"+"a".repeat(24));
    await fits();
    phase = width + " filter edit";
    await click(".wh-filter-toggle");
    await wait(q("#wh-filter-options:not([hidden]) "+price));
    await change(price,"9");
    await wait("!"+link+" && !"+card+" && !"+pin);
    phase = width + " late search";
    await evaluate('whLab.hold="nearby"');
    await submit();
    await wait("whLab.held && "+q(".wh-discovery-primary:disabled"));
    await evaluate("whLab.pick(20,73)");
    await wait(q(latitude)+'.value==="20" && '+q(".wh-discovery-primary:enabled"));
    await release();
    assert.equal(await evaluate("!"+card+" && !"+link),true);
    phase = width + " search this area";
    await evaluate("whLab.pan(19.1,72.7)");
    await click(".wh-discovery-area");
    await wait(card);
    assert.equal(await evaluate("whLab.calls.at(-1).args.lng"),"72.700000");
    phase = width + " late details";
    await evaluate('whLab.held=null;whLab.hold="details"');
    await click(".wh-discovery-card");
    await wait("whLab.held");
    await click(".wh-discovery-manual summary");
    await change(latitude,"21");
    await wait("!"+card);
    await release();
    assert.equal(await evaluate("!"+link),true);
    phase = width + " changed price";
    await evaluate("whLab.changed=true");
    await submit();
    await wait(card);
    await click(".wh-discovery-card");
    await wait(q('.wh-discovery-results [role="alert"]')+'?.textContent.includes("changed")');
    assert.equal(await evaluate("!"+link+" && !"+card),true);
    await click(".wh-filter-toggle");
    await wait(q("#wh-filter-options:not([hidden]) "+price));
    await click("#wh-filter-options .wh-reset-filters");
    await wait(q(price)+'.value===""');
    await fits();
    console.log("PASS | "+width+"px | map, filters, listing changes and late responses");

    phase = width + " saved search radius";
    await visit("/discover", q(".wh-gps"));
    const radiusInput = q(".wh-radius-input");
    const radiusButton = km => '[data-radius-km="' + km + '"]';
    const radiusActive = km => q(radiusButton(km))+'?.getAttribute("aria-pressed")==="true"';
    await wait(radiusActive(10));
    await evaluate('whLab.updateCharging(20,"mi")');
    await wait(radiusActive(20)+' && '+radiusInput+'.value==="12.4"');
    await click(".wh-filter-toggle");
    await wait(q("#wh-filter-options:not([hidden]) .wh-radius-input"));
    await fits();
    assert.equal(await evaluate('Array.from(document.querySelectorAll("[data-radius-km]")).filter(el=>el.getBoundingClientRect().width>=44 && el.getBoundingClientRect().height>=44).length'),5);
    assert.equal(await evaluate(q(".wh-filter-toggle")+'.textContent.trim()'),"Filters");
    assert.equal(await evaluate("whLab.gpsCount + whLab.mapCount + whLab.calls.length"),0);
    phase = width + " saved radius during a location prompt";
    await evaluate('whLab.gpsMode="waiting"');
    await click(".wh-gps");
    await wait('whLab.finishGPS && '+q('.wh-gps:disabled'));
    await evaluate('whLab.updateCharging(5,"km")');
    await evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))");
    assert.equal(await evaluate(radiusActive(20)),true);
    await evaluate("whLab.finishGPS()");
    await wait(card+'?.textContent.includes("1.2 mi") && '+q(".wh-results-range")+'?.textContent.includes("12.4 mi")');
    assert.equal(await evaluate("whLab.calls[0].args.radiusKm"),20);
    await click(".wh-discovery-card");
    await wait(link+" && "+q(".wh-discovery-details")+'?.textContent.includes("1.2 mi")');
    await click(".wh-back-results");
    await wait("!"+link);
    phase = width + " miles, invalid input and manual reset";
    await click(".wh-filter-toggle");
    await wait(q("#wh-filter-options:not([hidden]) .wh-radius-input"));
    await click(radiusButton(30));
    await wait("!"+card+" && "+radiusActive(30));
    await change(".wh-radius-input","32");
    await submit();
    await wait(q(".wh-discovery-error")+'?.textContent.includes("31.1 mi")');
    assert.equal(await evaluate(callCount("nearby")),1);
    await change(".wh-radius-input","5");
    await submit();
    await wait(card);
    assert.equal(await evaluate("whLab.calls.at(-1).args.radiusKm"),8.04672);
    await click(".wh-filter-toggle");
    await wait(q("#wh-filter-options:not([hidden]) .wh-reset-filters"));
    await click("#wh-filter-options .wh-reset-filters");
    await wait(radiusActive(5)+' && '+radiusInput+'.value==="5" && !'+card);
    assert.equal(await evaluate(callCount("nearby")),2);
    await evaluate("whLab.empty=true");
    await submit();
    await wait(button("Search within 10 km"));
    assert.equal(await evaluate("whLab.calls.at(-1).args.radiusKm"),5);
    await evaluate("whLab.empty=false");
    await evaluate(button("Search within 10 km")+".click()");
    await wait(card+'?.textContent.includes("2 km")');
    assert.equal(await evaluate("whLab.calls.at(-1).args.radiusKm"),10);
    assert.equal(await evaluate("whLab.gpsCount===1 && whLab.mapCount===0"),true);
    await fits();

    phase = width + " preference arriving during a search";
    await visit("/discover", q(".wh-gps"));
    await evaluate('whLab.hold="nearby"');
    await click(".wh-gps");
    await wait("whLab.held && "+q(".wh-discovery-primary:disabled"));
    await evaluate('whLab.updateCharging(30,"mi")');
    await evaluate("whLab.held.release()");
    await wait(card+' && '+q(".wh-results-range")+'?.textContent.includes("10 km")');
    assert.equal(await evaluate("whLab.calls.length===1 && whLab.calls[0].args.radiusKm===10"),true);
    await click(".wh-filter-toggle");
    await wait(q("#wh-filter-options:not([hidden]) .wh-reset-filters"));
    await click("#wh-filter-options .wh-reset-filters");
    await wait(radiusActive(30)+' && '+radiusInput+'.value==="18.6"');
    await evaluate("whLab.empty=true");
    await submit();
    await wait(button("Search within 31.1 mi"));
    await evaluate(button("Search within 31.1 mi")+".click()");
    await wait(radiusActive(50)+' && '+q(".wh-results-range")+'?.textContent.includes("31.1 mi")');
    assert.equal(await evaluate('whLab.calls.at(-1).args.radiusKm===50 && !document.querySelector(".wh-discovery-empty button:not(.wh-reset-filters)")'),true);
    await fits();
    console.log("PASS | "+width+"px | saved radius, miles, delayed preferences, custom distance, reset and expansion");

    phase = width + " saved plug selection";
    const plugs = ".wh-ev-trigger", typeTwo = '[data-plug="type2"]';
    await visit("/discover", q(plugs));
    assert.equal(await evaluate("whLab.vehicleReads===0"),true);
    await evaluate('whLab.garage=[{id:"d".repeat(24),isDefault:true,connectorTypes:["type1"],nickname:"Private example"},'+
      '{id:"e".repeat(24),connectorTypes:["type2","other"]}];true');
    await click(plugs);
    await wait(q(typeTwo));
    assert.equal(await evaluate('whLab.vehicleReads===1 && !whLab.calls.length && !whLab.gpsCount && '+
      'document.querySelectorAll("[data-plug]").length===2 && !document.body.textContent.includes("Private example")'),true);
    await fits();
    await click(typeTwo);
    await wait(q(".wh-ev-clear")+" && "+q(".wh-connector-filter")+'.value==="type2"');
    assert.equal(await evaluate("!whLab.gpsCount && !whLab.calls.length && !"+q(typeTwo)),true);
    await click(".wh-gps");
    await wait(card);
    assert.equal(await evaluate('whLab.calls[0].args.connector'),"type2");
    assert.deepEqual(await evaluate('Object.keys(whLab.calls[0].args).sort()'),["connector","lat","limit","lng","radiusKm"]);
    await click(".wh-discovery-card");
    await wait(link);
    assert.equal(await evaluate(link+'.getAttribute("href")'),"/book/"+"a".repeat(24));
    await fits();
    phase = width + " fresh vehicle check after navigation";
    await evaluate("whLab.garage=whLab.garage.slice(0,1);true");
    await click(".wh-discovery-details a");
    await wait(q(".wh-requested-plug")+'?.textContent.includes("Type 2")');
    assert.equal(await evaluate(q(".wh-reserve-flow select")+".value"),"");
    assert.equal(await evaluate('whLab.vehicleReads===2 && !whLab.attempts && !'+q(".wh-reserve-check")),true);
    await fits();
    phase = width + " retry and late vehicle response";
    await visit("/discover",q(plugs));
    await evaluate("whLab.vehicleFailure=true");
    await click(plugs);
    await wait(q(".wh-ev-retry"));
    await evaluate("whLab.vehicleFailure=false;whLab.garage=[];true");
    await click(".wh-ev-retry");
    await wait(q("#wh-ev-picker a")+'?.textContent.includes("Add a vehicle")');
    await click(plugs);
    await wait(q("#wh-ev-picker[hidden]"));
    await evaluate('whLab.garage=null;whLab.hold="vehicles"');
    await click(plugs);
    await wait("whLab.held");
    await click(plugs);
    await wait(q("#wh-ev-picker[hidden]"));
    await release();
    assert.equal(await evaluate("!"+q(typeTwo)+" && !whLab.calls.length && whLab.vehicleReads===3"),true);
    phase = width + " stale or unsupported plug";
    await evaluate("whLab.wrongPlug=true");
    await click(plugs);
    await wait(q('[data-plug="type1"]'));
    await click('[data-plug="type1"]');
    await wait(q(".wh-connector-filter")+'.value==="type1"');
    await click(".wh-gps");
    await wait(q(".wh-discovery-error")+'?.textContent.includes("selected connector")');
    assert.equal(await evaluate("!"+card),true);
    await click(".wh-ev-clear");
    await wait(q(".wh-connector-filter")+'.value===""');
    await evaluate("whLab.wrongPlug=false;whLab.otherOnly=true");
    await submit();
    await wait(card);
    await click(".wh-discovery-card");
    await wait(q(".wh-discovery-details [role=status]")+'?.textContent.includes("cannot be booked")');
    assert.equal(await evaluate("!"+link+" && !whLab.attempts"),true);
    await fits();
    assert.deepEqual(watch.issues(),[]);
    console.log("PASS | "+width+"px | saved EV plugs, vehicle recheck, retry, late results and unsupported connectors");

    phase = width + " booking vehicle and date";
    const bookingPath="/book/"+"a".repeat(24);
    const checkButton=".wh-reserve-check", slot=".wh-reserve-slots button";
    const duration=".wh-reserve-duration", send=".wh-reserve-submit";
    const dayControl=".wh-reserve-date", chooseCar=".wh-reserve-flow select";
    async function selectIndex(selector, index) {
      await evaluate('(()=>{const el='+q(selector)+';el.selectedIndex='+index+';el.dispatchEvent(new Event("change",{bubbles:true}))})()');
    }
    async function tomorrow() {
      // Choose a full future day even if midnight IST is near.
      await wait(q(dayControl)+'?.options.length>=4');
      await selectIndex(dayControl,2);
    }
    await visit(bookingPath,q(checkButton));
    assert.equal(await evaluate(q(chooseCar)+'.value'),"d".repeat(24));
    await fits();
    await selectIndex(chooseCar,2);
    await wait('!'+q(checkButton)+' && document.body.textContent.includes("no matching plug")');
    await selectIndex(chooseCar,1);
    await tomorrow();
    phase = width + " booking stale and empty slots";
    await evaluate('whLab.hold="availability"');
    await click(checkButton);
    await wait('whLab.held && '+q(checkButton+':disabled'));
    await selectIndex(dayControl,3);
    await release();
    assert.equal(await evaluate('!'+q(slot)),true);
    await evaluate('whLab.empty=true');
    await click(checkButton);
    await wait('document.body.textContent.includes("No slots available")');
    await evaluate('whLab.empty=false');
    await click(checkButton);
    await wait(q(slot));
    await click(slot);
    await wait(q(duration));
    assert.equal(await evaluate(q(duration)+'.options.length'),2);
    assert.equal(await evaluate('!'+q(send)+' && '+callCount("create")+'===0'),true);
    await selectIndex(duration,1);
    await wait(q('.wh-reserve-cost')+'?.textContent.includes("62.90")');
    await fits();
    phase = width + " booking return and rate change";
    await evaluate('window.dispatchEvent(new PageTransitionEvent("pageshow",{persisted:true}))');
    await wait('!'+q(slot)+' && !'+q(duration)+' && '+q(".wh-reserve-alert"));
    await evaluate('whLab.enableWrite=true;whLab.taken=true');
    await click(checkButton);
    await wait(q(slot));
    await click(slot);
    await wait(q(send));
    await click(send);
    await wait('!'+q(send)+' && '+q(".wh-reserve-alert")+'?.textContent.includes("taken")');
    await evaluate('whLab.taken=false;whLab.rejectRate=true');
    await click(checkButton);
    await wait(q(slot));
    await click(slot);
    await wait(q(send));
    await click(send);
    await wait('!'+q(send)+' && '+q(".wh-reserve-alert")+'?.textContent.includes("rate")');
    phase = width + " booking same request retry";
    await visit(bookingPath,q(checkButton));
    await tomorrow();
    await evaluate("whLab.enableWrite=true;whLab.connectSession=true");
    await click(checkButton);
    await wait(q(slot));
    await click(".wh-reserve-slots button:last-child");
    await wait(q(send));
    assert.equal(await evaluate(q(duration)+".options.length"),1);
    await click(slot);
    await wait(q(duration)+".options.length===2");
    await selectIndex(duration,1);
    await wait(q('.wh-reserve-cost')+'?.textContent.includes("62.90")');
    assert.equal(await evaluate('Array.from(document.querySelectorAll(".wh-reserve select,.wh-reserve button")).every(el=>el.getBoundingClientRect().height>=44)'),true);
    await evaluate('whLab.hold="create"');
    await click(send);
    await wait(button("Retry same request"));
    assert.equal(await evaluate(q(dayControl)+'.disabled && whLab.attempts.length===1'),true);
    await evaluate('window.dispatchEvent(new PageTransitionEvent("pageshow",{persisted:true}))');
    await wait(button("Retry same request"));
    await evaluate(q(send)+'.click();'+q(send)+'.click()');
    await wait("whLab.held && "+q(send+":disabled"));
    assert.equal(await evaluate("whLab.attempts.length===2 && whLab.attempts.every(b=>JSON.stringify(b)===whLab.saved && b.reviewed.pricePerKWhPaise===850 && b.reviewed.powerKW===7.4)"),true);
    await evaluate("whLab.held.release()");
    await wait(q(".wh-reserve-success")+'?.textContent.includes("Waiting for host approval")');
    assert.equal(await evaluate(q(".wh-reserve-success a")+'.getAttribute("href")'),"/bookings/"+"b".repeat(24));
    assert.equal(await evaluate('!'+q(send)+' && '+callCount("create")+'===2'),true);
    await fits();
    assert.deepEqual(watch.issues(),[]);
    console.log("PASS | "+width+"px | booking, slot gaps, disabled submission, rate change and same-key retry");

    // Continue from the successful same-key retry without resetting this booking.
    phase = width + " one reservation, two participants";
    const detailsPath="/bookings/"+"b".repeat(24);
    const tripPath=detailsPath+"/charging";
    const switchPage=async (role,path,ready)=>{
      await evaluate("whLab.switchPage("+JSON.stringify(role)+","+JSON.stringify(path)+")");
      await wait(ready);
      await fits();
    };
    const press=async label=>{
      const b=button(label);
      await wait(b+" && !"+b+".disabled");
      await evaluate(b+".click()");
    };
    const hostTrip = ready=>switchPage("host","/host"+tripPath,ready);
    const driverTrip = ready=>switchPage("driver",tripPath,ready);
    const upload = async (kind,reading)=>{
      phase=width+" paired "+kind+" meter upload";
      await wait(q("#wh-host-reading")+" && "+q(".wh-charge-pick"));
      // Suppress the system chooser. The real input receives a generated PNG.
      await evaluate(`(async()=>{
        const input=document.querySelector('#wh-host-photo');
        input.click=()=>{};
        document.querySelector('.wh-charge-pick').click();
        const items=new DataTransfer();
        items.items.add(new File([await whLab.photo("${kind}")],"meter.png",{type:"image/png"}));
        input.files=items.files;
        input.dispatchEvent(new Event("change",{bubbles:true}));
      })()`);
      await wait('document.body.textContent.includes("Photo selected")');
      await change("#wh-host-reading",reading);
      await press("Review reading");
      await fits();
      await press("Send reading");
      await wait(q(".wh-host-charge .wh-charge-reading"));
    };
    const inspectMeter = async kind=>{
      phase=width+" paired "+kind+" meter verification";
      await driverTrip(button("View meter photo"));
      await press("View meter photo");
      await wait(button("Confirm reading"));
      assert.equal(await evaluate(q(".wh-charge-reading canvas")+".width"),520);
      await fits();
      await press("Confirm reading");
      await press("Yes, confirm reading");
    };
    await click(".wh-reserve-success a");
    await wait(q(".wh-details .wh-history-requested"));
    assert.equal(await evaluate("!!"+q(".wh-trip-session")+" || !!"+button("Reveal location")),false);
    await switchPage("host","/host/bookings",q(".wh-host-accept"));
    await press("Accept booking");
    await press("Confirm acceptance");
    await wait(q(".wh-host-accepted"));
    await fits();
    await click(".wh-host-accepted");
    await wait(q(".wh-host-charge .wh-handoff-slot"));
    assert.equal(await evaluate(q(".wh-handoff-slot")+'.textContent.includes("IST")'),true);
    await switchPage("driver",detailsPath,q(".wh-details .wh-history-confirmed"));
    await click(".wh-trip-session");
    await wait(q(".wh-handoff-slot"));
    assert.equal(await evaluate("!!"+button("Check in at charger")),false);
    phase=width+" check-in and single-use authorization";
    await evaluate("whLab.trip.arrive()");
    await click(".wh-charge-refresh");
    await press("Check in at charger");
    await press("Generate authorization token");
    await wait(q(".wh-charge-secret code"));
    await fits();
    assert.equal(await evaluate('document.querySelectorAll(".wh-charge-secret code span").length'),8);
    await evaluate("whLab.sampleCode="+q(".wh-charge-secret code")+".textContent");
    await hostTrip(q("#wh-host-token"));
    assert.equal(await evaluate('document.body.textContent.includes(whLab.sampleCode)'),false);
    await change("#wh-host-token","ABCD");
    assert.equal(await evaluate(button("Verify authorization")+".disabled"),true);
    await evaluate(`(()=>{
      const el=document.querySelector("#wh-host-token");
      const grouped=whLab.sampleCode.match(/.{8}/g).join(" ").toUpperCase();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(el,grouped);
      el.dispatchEvent(new Event("input",{bubbles:true}));
      delete whLab.sampleCode;
    })()`);
    await press("Verify authorization");
    await upload("initial","1450.200");
    await inspectMeter("initial");
    await wait(q(".wh-charge-hero h2")+'?.textContent.includes("Ready to start")');
    await hostTrip(q(".wh-charge-start"));
    await press("Start session");
    await press("Record start");
    await wait(q(".wh-host-charge .wh-charge-stop"));
    await driverTrip(q(".wh-charge:not(.wh-host-charge) .wh-charge-stop"));
    await press("Stop session");
    await press("Record stop");
    await wait(q(".wh-charge-hero h2")+'?.textContent.includes("Charging stopped")');
    await hostTrip(q(".wh-host-charge #wh-host-reading"));
    await upload("final","1456.450");
    await inspectMeter("final");
    await wait(q(".wh-charge-complete"));
    assert.equal(await evaluate("!!"+q(".wh-receipt")),false);
    await press("Complete session");
    await press("Confirm completion");
    await wait(q(".wh-receipt"));
    phase=width+" matching receipts and host return";
    await evaluate('whLab.driverBill='+q(".wh-charge-hero")+".textContent");
    await hostTrip(q(".wh-host-charge .wh-receipt"));
    assert.equal(await evaluate("whLab.driverBill==="+q(".wh-charge-hero")+'.textContent && whLab.driverBill.includes("₹53.13")'),true);
    for(const [op,n] of Object.entries({hostAction:1,checkIn:1,issue:1,verifyAuthorization:1,
      submitReading:2,evidence:2,verify:2,start:1,stop:1,complete:1})){
      assert.equal(await evaluate(callCount(op)),n,op);
    }
    await click(".wh-host-charge header a");
    await wait(q(".wh-host-highlight .wh-history-completed"));
    await fits();
    assert.deepEqual(watch.issues(),[]);
    console.log("PASS | "+width+"px | one booking, host acceptance, check-in, two meter photos, stop and matching receipts");

    phase = width + " host access and charger filters";
    await visit("/host/bookings?denied", 'document.body.textContent.includes("Host access required")');
    assert.equal(await evaluate(callCount("history")),0);
    await visit("/account/chargers",q(".wh-ch-cards article"));
    await click(".wh-ch-stats button:nth-child(2)");
    await wait('document.querySelectorAll(".wh-ch-cards article").length===2');
    await selectIndex(".wh-ch-filters select",8);
    await wait('document.querySelectorAll(".wh-ch-cards article").length===1 && '+
      q(".wh-ch-cards")+'.textContent.includes("South bay")');
    await click(".wh-ch-card-footer button");
    await wait('whLab.opened==="c".repeat(24)');
    await fits();

    phase = width + " host confirmation and resume";
    const accept = ".wh-host-accept", confirmHost = ".wh-host-confirm";
    await visit("/host/bookings",q(accept));
    assert.equal(await evaluate('document.body.textContent.includes("private-value")'),false);
    assert.equal(await evaluate(q(accept)+'.getBoundingClientRect().height>=44'),true);
    await fits();
    await click(accept);
    await wait(q(confirmHost));
    await fits();
    await click(".wh-host-back");
    await wait(q(accept));
    assert.equal(await evaluate(callCount("hostAction")),0);
    await click(".wh-host-reject");
    await wait(q(confirmHost));
    await evaluate('for(const t of ["pagehide","pageshow"])window.dispatchEvent(new PageTransitionEvent(t,{persisted:true}))');
    await wait(q(accept)+' && !'+q(confirmHost)+' && '+callCount("history")+'===2');
    await evaluate('whLab.conflict=true');
    await click(accept);
    await wait(q(confirmHost));
    await click(confirmHost);
    await wait(q(".wh-history-error")+'?.textContent.includes("Booking changed")');
    await evaluate('whLab.conflict=false');
    await click(".wh-history-error button");
    await wait(q(accept));
    phase = width + " slow host action and list retry";
    await evaluate('whLab.hold="hostAction"');
    await click(accept);
    await wait(q(confirmHost));
    await evaluate('(()=>{const b='+q(confirmHost)+';b.click();b.click()})()');
    await wait('whLab.held && '+q(".wh-host-refresh")+'.disabled && '+q(".wh-host-bookings select")+'.disabled');
    assert.equal(await evaluate(callCount("hostAction")),2);
    await evaluate('whLab.failList=true;whLab.held.release()');
    await wait(q(".wh-host-success")+'?.textContent.includes("accepted") && '+q(".wh-history-error"));
    await fits();
    await evaluate("whLab.failList=false");
    await click(".wh-history-error button");
    await wait(q(".wh-host-empty"));
    await selectIndex(".wh-host-bookings select",2);
    await wait(q(".wh-history-confirmed")+" && "+q(".wh-host-session"));
    await click(".wh-host-cancel");
    await wait(q(confirmHost));
    await fits();
    await click(confirmHost);
    await wait(q(".wh-host-success")+'?.textContent.includes("cancelled") && '+q(".wh-host-empty"));
    assert.equal(await evaluate(callCount("hostAction")),3);
    assert.deepEqual(watch.issues(),[]);
    console.log("PASS | "+width+"px | host filters, resume, conflict, guarded approval and cancellation");

    phase = width + " charging start";
    const chargingPath = "/bookings/"+"b".repeat(24)+"/charging";
    const confirmSession = ".wh-charge-confirm";
    const amount = q(".wh-charge-amount");
    async function confirmAction(selector) {
      await click(selector);
      await wait(q(confirmSession));
      await fits();
      await click(confirmSession);
    }
    await visit("/host"+chargingPath,q(".wh-charge-start"));
    await click(".wh-charge-start");
    await wait(q(confirmSession));
    await click(".wh-charge-review .wh-charge-secondary");
    await wait(q(".wh-charge-start"));
    assert.equal(await evaluate(callCount("start")),0);
    await confirmAction(".wh-charge-start");
    await wait(q(".wh-charge-stop")+' && '+amount+'?.textContent==="₹17.85"');
    await fits();
    await change("#wh-host-reading","1452.299");
    await wait(q(".wh-charge-actions form [role=alert]"));
    assert.equal(await evaluate(q(".wh-charge-submit")+".disabled"),true);
    phase = width + " stop and recovery";
    await evaluate('whLab.hold="stop"');
    await confirmAction(".wh-charge-stop");
    await wait('whLab.held && '+q(".wh-charge-refresh")+'.disabled');
    await evaluate('for(const t of ["pagehide","pageshow"])window.dispatchEvent(new PageTransitionEvent(t,{persisted:true}))');
    assert.equal(await evaluate("whLab.held.signal.aborted"),false);
    await evaluate("whLab.held.release()");
    await wait(q(".wh-charge-actions h3")+'?.textContent.includes("final")');
    assert.equal(await evaluate(callCount("stop")),1);
    await fits();
    phase = width + " verified photo and subtotal";
    await visit(chargingPath+"?stage=review",button("View meter photo"));
    assert.equal(await evaluate(amount+'.textContent'),"₹17.85");
    await evaluate('whLab.badPhoto=true;'+button("View meter photo")+'.click()');
    await wait(q(".wh-charge-error"));
    assert.equal(await evaluate("!!"+button("Confirm reading")),false);
    await evaluate('whLab.badPhoto=false');
    await click(".wh-charge-error button");
    await wait(button("View meter photo"));
    await evaluate(button("View meter photo")+".click()");
    await wait(button("Confirm reading"));
    await fits();
    assert.equal(await evaluate(q(".wh-charge-reading canvas")+".width"),560);
    await confirmAction(".wh-charge-reading .wh-charge-buttons button");
    await wait(q(".wh-charge-complete")+' && '+amount+'?.textContent==="₹53.13"');
    assert.equal(await evaluate("!!"+q(".wh-receipt")),false);
    await confirmAction(".wh-charge-complete");
    await wait(q(".wh-charge-hero h2")+'?.textContent.includes("Session complete")');
    assert.equal(await evaluate(amount+'.textContent'),"₹53.13");
    assert.equal(await evaluate(callCount("verify")+"===1 && "+callCount("complete")+"===1"),true);
    await fits();
    assert.deepEqual(watch.issues(),[]);
    console.log("PASS | "+width+"px | charging start, stop, photo integrity, meter and subtotal");

    phase = width + " completed session receipt";
    await wait(q(".wh-receipt button"));
    assert.equal(await evaluate(q(".wh-receipt")+'.textContent.includes("BBBBBBBB")'),true);
    // Capture the generated Blob in this disposable page. Never write a user download.
    await evaluate(`(()=>{
      URL.createObjectURL=(blob)=>{whLab.receipt=blob;return "blob:sample"};
      HTMLAnchorElement.prototype.click=function(){whLab.filename=this.download};
    })()`);
    await click(".wh-receipt button");
    assert.equal(await evaluate("whLab.filename"),"WattHood-BBBBBBBB.txt");
    const receiptText=await evaluate("whLab.receipt.text()");
    assert.ok(receiptText.includes("6.250 kWh") && receiptText.includes("₹53.13"));
    assert.ok(!receiptText.includes("b".repeat(24)) && !receiptText.includes("private-value"));
    await fits();

    phase = width + " driver history";
    const pickStatus=".wh-trip-tools select", openCard=".wh-trip-open";
    await visit("/bookings",q(".wh-history-confirmed")+" && "+q(".wh-history-completed"));
    assert.equal(await evaluate('document.body.textContent.includes("private-value")'),false);
    await fits();
    await evaluate('whLab.hold="history"');
    await selectIndex(pickStatus,1);
    await wait("whLab.held");
    await selectIndex(pickStatus,2);
    await wait(q(".wh-history-confirmed")+" && !"+q(".wh-history-completed"));
    await release();
    assert.equal(await evaluate(q(openCard)+'.getAttribute("href")'),"/bookings/"+"b".repeat(24)+"?status=confirmed");
    await click(openCard);
    await wait(q(".wh-details .wh-history-confirmed"));
    await click(".wh-details nav a");
    await wait(q(openCard)+" && "+q(pickStatus)+'.value==="confirmed"');
    await selectIndex(pickStatus,1);
    await wait(q(".wh-trip-empty button"));
    await click(".wh-trip-empty button");
    await wait(q(".wh-history-completed"));
    await click(openCard);
    const reviewCancel=button("Cancel booking"), submitCancel=button("Confirm cancellation");
    await wait(reviewCancel);
    await evaluate(button("Reveal location")+".click()");
    await wait(address);
    await evaluate(reviewCancel+".click()");
    await wait(submitCancel+" && !"+address);
    await fits();
    await evaluate(button("Keep booking")+".click()");
    await wait(reviewCancel);
    assert.equal(await evaluate(callCount("cancel")),0);
    phase = width + " cancel once after review";
    await evaluate('whLab.hold="cancel";'+reviewCancel+".click()");
    await wait(submitCancel);
    await evaluate('(()=>{const b='+submitCancel+';b.click();b.click()})()');
    await wait('whLab.held && '+callCount("cancel")+'===1 && '+q(".wh-trip-refresh")+'.disabled');
    await evaluate('for(const t of ["pagehide","pageshow"])window.dispatchEvent(new PageTransitionEvent(t,{persisted:true}))');
    assert.equal(await evaluate("whLab.held.signal.aborted"),false);
    await evaluate("whLab.held.release()");
    await wait(q(".wh-history-cancelled")+" && "+q(".wh-trip-success"));
    assert.equal(await evaluate(callCount("cancel")+"===1 && !"+address+" && !"+button("Reveal location")+" && !"+q(".wh-trip-session")),true);
    await fits();
    assert.deepEqual(watch.issues(),[]);
    console.log("PASS | "+width+"px | driver history, filter return, cancellation once and verified receipt");

    phase = width + " location reveal";
    const reveal = button("Reveal location");
    await visit("/bookings/"+"b".repeat(24),reveal);
    assert.equal(await evaluate("!"+address+" && "+callCount("location")+"===0"),true);
    await evaluate(reveal+".click()");
    await wait(address+'?.textContent.includes("Example test gate")');
    await fits();
    phase = width + " history restoration";
    const restore = 'for(const t of ["pagehide","pageshow"])window.dispatchEvent(new PageTransitionEvent(t,{persisted:true}))';
    await evaluate(restore);
    await wait("!"+address+" && "+reveal+" && "+callCount("bookingDetails")+"===2");
    assert.equal(await evaluate(callCount("location")),1);
    phase = width + " cancelled booking with pending reveal";
    await evaluate('whLab.hold="location"');
    await evaluate(reveal+".click()");
    await wait("whLab.held");
    await evaluate('whLab.status="cancelled";'+restore);
    await wait(q(".wh-history-cancelled")+" && !"+address);
    await release();
    assert.equal(await evaluate("!"+reveal+" && !"+address+" && "+callCount("location")+"===2"),true);
    assert.deepEqual(watch.issues(),[]);
    console.log("PASS | "+width+"px | deliberate reveal, restored tab and cancelled booking");
  }
}

async function run() {
  const root = await realpath(fileURLToPath(new URL("../",import.meta.url)));
  assert.equal(basename(root),"repo");
  assert.equal(dirname(dirname(root)),await realpath(tmpdir()));
  assert.match(basename(dirname(root)),/^WH19-[a-f0-9]{32}$/);
  assert.equal(process.env.NODE_ENV,"production");
  for (const k of Object.keys(process.env)) assert.ok(!/^(?:VITE_|WATTHOOD_|MONGODB_URI)/i.test(k));
  phase = "in-memory test bundle";
  const frontend = await labBundle(root);
  phase = "isolated HTTPS";
  const tls = certificate();
  const router = await openRouting({...tls, frontend, adminFiles:new Map(), offline:true});
  try {
    const watch = monitor(router.port);
    phase = "isolated browser";
    await withBrowser(process.argv[2],tls.cert,watch.accept,call=>exercise(call,watch,router.port));
    assert.deepEqual(watch.issues(),[]);
  } finally { await router.stop(); }
  console.log("PASS | discovery fixture closed | simulated map, location and booking only");
}
if (import.meta.main) run().catch(() => {
  console.error("STOP | discovery browser | "+phase);
  process.exitCode=1;
});
