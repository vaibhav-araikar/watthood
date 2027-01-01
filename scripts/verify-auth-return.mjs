// Run in the disposable Step 363 snapshot only. No credentials or production API.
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
import { fixture } from "./authReturnFixture.mjs";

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
      name: "watthood-local-auth-return", enforce: "pre",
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
  const click = selector => evaluate(q(selector) + ".click()");
  const submit = async () => {
    await wait(q("form button[type=submit]:enabled"));
    await click("form button[type=submit]");
  };
  const login = ".wh-login-page #password";
  const flag = {findCharger:true};
  async function screen(path, selector, intent = flag) {
    await wait("location.pathname===" + JSON.stringify(path) + " && " + q(selector));
    assert.equal(await evaluate("!location.search && !location.hash && isSecureContext"), true);
    assert.deepEqual(await evaluate("history.state?.usr ?? null"), intent);
    assert.equal(await evaluate("window.whAuthLab.unexpected"), false);
  }
  async function visit(path) {
    await evaluate("window.__oldAuth=true");
    const nav = await call("Page.navigate", {url:origin+path});
    assert.ok(!nav.errorText);
    await wait('!window.__oldAuth && !document.hidden && document.readyState==="complete" && window.whAuthLab && '+q(login));
    await screen("/login", login, path === "/discover" ? flag : null);
  }
  async function fill(selector, value) {
    await evaluate('(()=>{const el=' + q(selector) + ';' +
      'Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(el,'+JSON.stringify(value)+');' +
      'el.dispatchEvent(new Event("input",{bubbles:true}))})()');
    await wait(q(selector) + ".value===" + JSON.stringify(value));
  }
  async function credentials() {
    await fill("#email", "member@example.test");
    await fill("#password", "local-demo-password-only");
  }
  async function checkCalls(expected) {
    assert.deepEqual(await evaluate("window.whAuthLab.calls"), expected.map(k=>"/auth/"+k));
    assert.equal(await evaluate("window.whAuthLab.unexpected"), false);
    assert.deepEqual(watch.issues(), []);
  }
  await call("Page.bringToFront");
  await call("Emulation.setFocusEmulationEnabled", {enabled:true});
  for (const [width,height] of [[1280,900],[390,844],[320,640]]) {
    phase = width + " protected entry";
    await call("Emulation.setDeviceMetricsOverride", {width,height,deviceScaleFactor:1,mobile:width<800});
    await call("Emulation.setEmulatedMedia", {features:[{name:"prefers-reduced-motion",value:width===320?"reduce":"no-preference"}]});
    await visit("/discover");
    phase = width + " forgot and return";
    await click(".wh-auth-forgot a");
    await screen("/forgot-password", ".wh-forgot-back");
    await click(".wh-forgot-back");
    await screen("/login", login);

    phase = width + " registration";
    await click('.wh-auth-switch a[href="/register"]');
    await screen("/register", "#confirmPassword");
    await fill("#name", "Sample Driver");
    await evaluate('(()=>{const el=document.querySelector("#wh-country");el.value="US";el.dispatchEvent(new Event("change",{bubbles:true}))})()');
    await wait(q("#wh-country")+'.value==="US"');
    await fill("#phone", "2025550126");
    await credentials();
    await fill("#confirmPassword", "local-demo-password-only");
    await submit();
    await screen("/register", ".wh-auth-success a");
    await click(".wh-auth-success a");
    await screen("/login", login);
    assert.equal(await evaluate(q(login)+".value"), "");

    phase = width + " unverified login";
    await credentials();
    await submit();
    await screen("/verify", ".wh-verify-page button.wh-verify-wide");
    await click(".wh-verify-page button.wh-verify-wide");
    await screen("/verify", "#verification-code:enabled");
    phase = width + " refused code";
    await fill("#verification-code", "111111");
    await submit();
    await screen("/verify", ".wh-verify-page [role=alert]");
    await wait(q("#verification-code:enabled")+'?.value===""');
    assert.equal(await evaluate("window.whAuthLab.verified"),false);
    phase = width + " verified charger return";
    await fill("#verification-code", "246810");
    await submit();
    await screen("/discover", ".wh-gps", null);
    await checkCalls(["refresh","register","login","otp/request","otp/verify","otp/verify","refresh"]);

    phase = width + " existing verified account";
    await visit("/discover");
    await evaluate("window.whAuthLab.verified=true");
    await credentials();
    await submit();
    await screen("/discover", ".wh-gps", null);
    await checkCalls(["refresh","login"]);

    phase = width + " independent login";
    await visit("/login");
    await evaluate("window.whAuthLab.verified=true");
    await credentials();
    await submit();
    await screen("/", "#home", null);
    await checkCalls(["refresh","login"]);
    console.log("PASS | "+width+"px | charger return after signup, code retry and verified login | direct sign-in opens home");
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
  console.log("PASS | auth return fixture closed | synthetic accounts only");
}
if (import.meta.main) run().catch(() => {
  console.error("STOP | auth return | "+phase);
  process.exitCode=1;
});
