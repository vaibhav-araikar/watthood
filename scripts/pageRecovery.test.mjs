import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as app from '../frontend/src/whPageRecovery.mjs';
import * as ops from '../admin/src/whPageRecovery.mjs';

const origin = 'https://app.example.test:4444';
const asset = '/assets/DriverRoute-Ab12_Xyz.js';
const failure = {message: 'Failed to fetch dynamically imported module: ' + origin + asset};

function harness(handler, viewport, failOpen = false) {
  let reloads = 0;
  class Element extends EventTarget {
    children = [];
    attrs = {};
    styles = {};
    style = {setProperty: (key, value) => { this.styles[key] = value; }};
    setAttribute(k,v) { this.attrs[k] = v; }
    append(...nodes) { this.children.push(...nodes); }
    remove() { body.children = body.children.filter(el => el !== this); }
    showModal() {
      if (failOpen) throw Error('unavailable');
      this.open = true;
    }
    close() { this.open = false; this.dispatchEvent(new Event('close')); }
    addEventListener(name, fn, opts) {
      if (name === 'click') this.click = (trusted=true) => fn({isTrusted: trusted});
      else super.addEventListener(name, fn, opts);
    }
  }
  const body = new Element();
  const win = new EventTarget();
  win.visualViewport = viewport;
  win.location = {origin, reload: () => reloads++};
  win.document = {body, createElement: () => new Element(), getElementById: id => body.children.find(el => el.id === id)};
  const handlers = new Map();
  const listen = win.addEventListener.bind(win);
  win.addEventListener = (type,fn,...args) => { handlers.set(type,fn);listen(type,fn,...args); };
  const remove = handler.installPageRecovery(win);
  const emit = (payload=failure) => win.dispatchEvent(Object.assign(new Event('vite:preloadError',{cancelable:true}),{payload}));
  return {emit, body, win, remove, resource:target=>handlers.get('error')({target}), count:()=>reloads};
}

test('both separately built sites ship identical recovery logic and CSS',()=>{
  for (const ext of ['mjs','css']) {
    const read = key => readFileSync(new URL('../'+key+'/src/whPageRecovery.'+ext,import.meta.url));
    assert.ok(read('admin').equals(read('frontend')));
  }
});
for (const [label,handler] of [['customer',app],['admin',ops]]) {
  test(label+' accepts local hashed JS and CSS import failures',()=>{
    assert.ok(handler.missingImport(failure,origin));
    assert.ok(handler.missingImport('Unable to preload CSS for /assets/page-abcdefgh.css',origin));
    assert.ok(handler.missingImport('error loading dynamically imported module: '+origin+asset,origin));
  });
  test(label+' excludes foreign origins, API failures and unrelated exceptions',()=>{
    for (const path of ['https://elsewhere.example'+asset,'//app.example.test:4444'+asset,
        asset+'?private=1',asset+'#fragment',asset+'/../b-abcdefgh.js','/assets/other.js','/api/v1/auth/login',
        '/assets/photo-abcde123.png','/assets/wh-jakarta-latin-abcde123.woff2']) {
      assert.equal(handler.missingImport('Failed to fetch dynamically imported module: '+path,origin),false);
    }
    const h=harness(handler);
    for (const msg of ['Not authenticated','Failed to fetch',null,'Missing key '+origin+asset,{message:123}])h.emit(msg);
    assert.equal(h.body.children.length,0);
    assert.equal(h.count(),0);
  });
  test(label+' keeps errors visible to other handlers and offers one safe dismissal',()=>{
    const h=harness(handler);
    assert.ok(h.emit()); h.emit();
    assert.equal(h.body.children.length,1);
    const d=h.body.children[0], [stay,reload]=d.children[2].children;
    assert.ok(d.open && stay.autofocus);
    assert.match(d.children[1].textContent,/unsaved changes/);
    assert.ok(!d.children[1].textContent.includes('assets'));
    reload.click(false);
    assert.equal(h.count(),0);
    stay.click();
    assert.equal(h.count(),0);
    assert.equal(h.body.children.length,0);
    h.emit(); h.remove(); h.emit();
    assert.equal(h.body.children.length,0);
  });
  test(label+' filters resource errors by type and local origin',()=>{
    const h=harness(handler);
    h.resource({tagName:'IMG',src:origin+asset});
    h.resource({tagName:'LINK',rel:'stylesheet',href:'https://external.example/assets/x-1234abcd.css'});
    h.resource({tagName:'SCRIPT',type:'module',src:origin+'/api/v1/login'});
    assert.equal(h.body.children.length,0);
    h.resource({tagName:'LINK',rel:'stylesheet',href:origin+'/assets/x-1234abcd.css'});
    assert.ok(h.body.children[0].open);
    h.body.children[0].close();
    h.resource({tagName:'SCRIPT',type:'module',src:origin+asset});
    assert.ok(h.body.children[0].open);
    assert.equal(h.count(),0);
  });
  test(label+' requires a deliberate reload and ignores repeated activation',()=>{
    const h=harness(handler); h.emit();
    const reload=h.body.children[0].children[2].children[1];
    assert.equal(h.count(),0);
    reload.click(); reload.click();
    assert.equal(h.count(),1);
  });
  test(label+' centers a notice in the visible 390 by 844 area of a wider document',()=>{
    const view = Object.assign(new EventTarget(), {width:390, height:844, offsetLeft:0, offsetTop:0});
    const h = harness(handler, view);
    Object.assign(h.win, {innerWidth:1074, innerHeight:2324});
    h.emit();
    const d = h.body.children[0];
    assert.deepEqual(d.styles, {
      '--wh-recovery-w':'390px', '--wh-recovery-h':'844px',
      '--wh-recovery-x':'195px', '--wh-recovery-y':'422px'
    });
    Object.assign(view, {offsetLeft:36.25, offsetTop:113});
    view.dispatchEvent(new Event('scroll'));
    assert.equal(d.styles['--wh-recovery-x'], '231.25px');
    assert.equal(d.styles['--wh-recovery-y'], '535px');
    Object.assign(view, {width:320, height:400, offsetLeft:0, offsetTop:70});
    view.dispatchEvent(new Event('resize'));
    assert.deepEqual(d.styles, {
      '--wh-recovery-w':'320px', '--wh-recovery-h':'400px',
      '--wh-recovery-x':'160px', '--wh-recovery-y':'270px'
    });
    d.children[2].children[0].click();
    view.width = 844;
    view.dispatchEvent(new Event('resize'));
    assert.equal(d.styles['--wh-recovery-w'], '320px');
    assert.equal(h.count(), 0);
  });
  test(label+' ignores transient invalid sizes and stops tracking on disposal',()=>{
    const view = Object.assign(new EventTarget(), {width:0,height:0,offsetLeft:0,offsetTop:0});
    const h = harness(handler, view);
    h.emit();
    const d = h.body.children[0];
    assert.deepEqual(d.styles, {});
    Object.assign(view, {width:1280, height:900});
    h.win.dispatchEvent(new Event('resize'));
    assert.equal(d.styles['--wh-recovery-x'], '640px');
    view.offsetTop = NaN;
    view.dispatchEvent(new Event('scroll'));
    assert.equal(d.styles['--wh-recovery-y'], '450px');
    h.remove();
    Object.assign(view, {offsetTop:30, width:390});
    view.dispatchEvent(new Event('scroll'));
    h.win.dispatchEvent(new Event('resize'));
    assert.equal(d.styles['--wh-recovery-x'], '640px');
    assert.equal(h.body.children.length, 0);
    assert.equal(h.count(), 0);
  });
  test(label+' keeps the CSS fallback and removes a dialog that cannot open',()=>{
    const h = harness(handler);
    h.emit();
    assert.deepEqual(h.body.children[0].styles, {});
    h.remove();
    const view = Object.assign(new EventTarget(), {width:390,height:844,offsetLeft:0,offsetTop:0});
    const fail = harness(handler,view,true);
    fail.emit();
    assert.equal(fail.body.children.length,0);
    assert.equal(fail.count(),0);
    fail.remove();
  });
}
