// public/result-kit.js 的历史记录“分享结果”（寻根之旅）：
// - save 时随记录存下的 shareKey（交卷时由 App.tsx 用真实 rootShareKey 算出），
//   能在 rk.cloud.links.v1 里找到有效链接的记录才显示复制按钮；
// - 点复制拿到的是点击时现查的链接，剪贴板失败时有 textarea 兜底，提示文案分成功/失败。
// root-journey 不配 shareKeyOf：云端 key 里含 33 个原始答案 + 4 个发展答案，
// 记录里只有完成时间（rec.k = completedAt），推不出来，
// 所以旧记录（没存 key）不显示按钮，只有修复后新交卷的记录能再分享。
// 旧记录也不走 IndexedDB 匹配：kit 的 shareKeyOf 是同步的，IndexedDB 是异步的，
// 塞不进历史渲染；且应用存档（root-journey-mvp / journey / current-device）
// 只留最新一条，那条的链接在结果页本来就能复制，收益不值得重构。
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

// ---- 真实 TS 代码：rootShareKey / rootOrderKey / rootNickname ----
function loadTS(path, transform = (source) => source, requireMap = {}) {
  const source = transform(readFileSync(new URL(path, import.meta.url), "utf8"));
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  const localRequire = (id) => requireMap[id] || createRequire(import.meta.url)(id);
  runInNewContext(compiled, { module, exports: module.exports, require: localRequire, Date, Set, Map, Array, Math, Number, String, Object, JSON, Intl, globalThis, btoa: globalThis.btoa, Uint8Array }, { filename: path });
  return module.exports;
}

const family = loadTS("../src/components/FamilyPatternTest.tsx", (source) => source.slice(0, source.indexOf("export function FamilyPatternTest")).replace(/^import .*\n/gm, "") + "\nexport { calculate, patternDimensions };");
const payload = loadTS("../src/lib/cloud-payload.ts", (source) => source, { "../components/FamilyPatternTest": family });
const client = loadTS("../src/lib/cloud-client.ts");
const share = loadTS("../src/lib/cloud-share.ts", (source) => source, { "./cloud-client": client, "./cloud-payload": payload });
const { rootShareKey } = share;
const { rootOrderKey } = client;
const { rootNickname } = payload;

function answers33() {
  return Array.from({ length: 33 }, (_, index) => (index % 5) + 1);
}
function devAnswers() {
  return [2, 4, 1, 5];
}

const KEY_A = rootShareKey("林深", { answers: answers33(), developmentAnswers: devAnswers() });
const KEY_C = rootShareKey("翔叔", { answers: Array(33).fill(1), developmentAnswers: [1, 1, 1, 1] });
const URL_A = "https://xiangshu3721.github.io/mindtest-web/r/#rptA123.secretAAA";
const URL_D = "https://xiangshu3721.github.io/mindtest-web/r/#rptD456.secretDDD";

// ---- result-kit.js 加载器（仿 5loves tests/result-kit.test.mjs） ----
function memoryStorage() {
  const data = new Map();
  return {
    getItem(key) { return data.has(key) ? data.get(key) : null; },
    setItem(key, value) { data.set(key, String(value)); },
    removeItem(key) { data.delete(key); },
  };
}

async function loadKit(copied, opts = {}) {
  const source = await readFile(new URL("../public/result-kit.js", import.meta.url), "utf8");
  const listeners = {};
  const created = [];
  function makeEl(tag) {
    const el = {
      tagName: String(tag).toUpperCase(),
      className: "", innerHTML: "", textContent: "", value: "",
      style: {}, dataset: {}, children: [],
      setAttribute() {}, getAttribute() { return null; },
      appendChild(child) { this.children.push(child); return child; },
      removeChild() {},
      addEventListener(type, fn) { this._listeners = this._listeners || {}; this._listeners[type] = fn; },
      querySelector(sel) {
        if (sel === ".rk-toast") return created.find((c) => c.className === "rk-toast") || null;
        return null;
      },
      querySelectorAll() { return []; },
      focus() {}, select() {}, click() {},
    };
    created.push(el);
    return el;
  }
  const doc = {
    head: { appendChild() {} },
    body: { appendChild(child) { return child; }, removeChild() {} },
    documentElement: { style: {} },
    createElement: makeEl,
    execCommand() { return false; },
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    querySelector(sel) {
      if (sel === ".rk-toast") return created.find((c) => c.className === "rk-toast") || null;
      if (sel === ".rk-dlg") return null;
      return null;
    },
    querySelectorAll() { return []; },
  };
  const win = {
    localStorage: memoryStorage(),
    navigator: opts.clipboard === false ? {} : { clipboard: { writeText: async (t) => { copied.push(t); } } },
    location: { hostname: "xiangshu3721.github.io", host: "xiangshu3721.github.io", pathname: "/" },
  };
  const factory = new Function("window", "document", "localStorage", "navigator", "location", source + "\n;return window.ResultKit;");
  const RK = factory(win, doc, win.localStorage, win.navigator, win.location);
  return { RK, win, doc, listeners, created };
}

function overlayHtml(created) {
  const ov = created.find((c) => c.className === "rk-ov");
  return ov ? ov.innerHTML : "";
}
function copyButtons(html) {
  return [...html.matchAll(/data-rk-copy="([^"]+)"/g)].map((m) => m[1]);
}
function clickOn(listeners, sel, id) {
  const btn = { getAttribute: () => id };
  const target = { closest: (s) => (s === sel ? btn : null) };
  const ev = { target, preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {} };
  (listeners.click || []).forEach((fn) => fn(ev));
}
async function flush() {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
}

function seedRecords(win) {
  const now = Date.now();
  const recA = { id: "recA", t: now - 86400000, title: "寻根之旅 · 我的生命成长地图", nick: "林深", shareKey: KEY_A, s: { headline: "我的生命成长地图", sub: "", metrics: [], notes: [] } };
  const recB = { id: "recB", t: now - 172800000, title: "寻根之旅 · 我的生命成长地图", nick: "翔叔", k: new Date(now - 172800000).toISOString(), s: { headline: "我的生命成长地图", sub: "", metrics: [], notes: [] } };
  const recC = { id: "recC", t: now - 259200000, title: "寻根之旅 · 我的生命成长地图", nick: "翔叔", shareKey: KEY_C, s: { headline: "我的生命成长地图", sub: "", metrics: [], notes: [] } };
  const recD = { id: "recD", t: now - 345600000, title: "寻根之旅 · 我的生命成长地图", nick: "林深", shareKey: "kD", s: { headline: "我的生命成长地图", sub: "", metrics: [], notes: [] } };
  win.localStorage.setItem("rk.v1.root", JSON.stringify({ v: 1, items: [recA, recB, recC, recD] }));
  win.localStorage.setItem("rk.cloud.links.v1", JSON.stringify({ v: 1, items: {
    [KEY_A]: { reportId: "rptA123", reportUrl: URL_A, status: "active" },
    [KEY_C]: { reportId: "rptC", reportUrl: "https://example.invalid/c", status: "revoked" },
    kD: { reportId: "rptD456", reportUrl: URL_D, status: "active" },
  } }));
}

test("rootShareKey 与云端 key 公式一致，昵称过 rootNickname 归一化", () => {
  const answers = answers33();
  const dev = devAnswers();
  assert.equal(rootShareKey("林深", { answers, developmentAnswers: dev }), rootOrderKey("林深", answers, dev));
  assert.equal(rootShareKey("林深", { answers, developmentAnswers: dev }), `root:林深:${answers.join(",")}:${dev.join(",")}`);
  // 昵称首尾空白去掉、超 12 字截断，都与 ShareResult 用的同一套 rootNickname 一致。
  assert.equal(rootShareKey("  林深  ", { answers, developmentAnswers: dev }), KEY_A);
  const long = "林深林深林深林深林深林深";
  assert.equal(rootShareKey(long, { answers, developmentAnswers: dev }), rootOrderKey(rootNickname(long), answers, dev));
  assert.equal(rootNickname(long).length, 12);
});

test("save 时存下 shareKey", async () => {
  const { RK } = await loadKit([]);
  RK.configure({ id: "root", title: "寻根之旅 · 我的生命成长地图" });
  const res = RK.save({ headline: "我的生命成长地图", sub: "", metrics: [], notes: [] }, { shareKey: KEY_A });
  assert.equal(res.ok, true);
  assert.equal(RK.list()[0].shareKey, KEY_A);
  RK.save({ headline: "另一条", sub: "", metrics: [], notes: [] });
  assert.equal("shareKey" in RK.list()[0], false);
});

test("历史列表只给有有效链接的记录显示复制按钮", async () => {
  const { RK, win, created } = await loadKit([]);
  RK.configure({ id: "root", title: "寻根之旅 · 我的生命成长地图" });
  seedRecords(win);
  RK.showHistory();
  // recA：存下的 shareKey 有效；recD：存下的 shareKey 有效；
  // recB：旧记录只有完成时间、没存 key；recC：存了 key 但链接已失效。
  assert.deepEqual(copyButtons(overlayHtml(created)), ["recA", "recD"]);
});

test("链接失效后重新打开历史，按钮跟着消失（现查不缓存）", async () => {
  const { RK, win, created } = await loadKit([]);
  RK.configure({ id: "root", title: "寻根之旅 · 我的生命成长地图" });
  seedRecords(win);
  RK.showHistory();
  assert.deepEqual(copyButtons(overlayHtml(created)), ["recA", "recD"]);
  const links = JSON.parse(win.localStorage.getItem("rk.cloud.links.v1"));
  links.items[KEY_A].status = "revoked";
  win.localStorage.setItem("rk.cloud.links.v1", JSON.stringify(links));
  RK.showHistory();
  assert.deepEqual(copyButtons(overlayHtml(created)), ["recD"]);
});

test("点复制拿到点击时现查的链接并提示已复制", async () => {
  const copied = [];
  const { RK, win, listeners, created, doc } = await loadKit(copied);
  RK.configure({ id: "root", title: "寻根之旅 · 我的生命成长地图" });
  seedRecords(win);
  RK.showHistory();
  clickOn(listeners, "[data-rk-copy]", "recA");
  await flush();
  assert.deepEqual(copied, [URL_A]);
  assert.equal(doc.querySelector(".rk-toast").textContent, "链接已复制");
});

test("详情页也有复制按钮，没有链接的记录不显示", async () => {
  const { RK, win, listeners, created } = await loadKit([]);
  RK.configure({ id: "root", title: "寻根之旅 · 我的生命成长地图" });
  seedRecords(win);
  RK.showHistory();
  clickOn(listeners, "[data-rk-open]", "recA");
  assert.deepEqual(copyButtons(overlayHtml(created)), ["recA"]);
  clickOn(listeners, "[data-rk-back]", "");
  clickOn(listeners, "[data-rk-open]", "recB");
  assert.deepEqual(copyButtons(overlayHtml(created)), []);
});

test("剪贴板不可用时走兜底，复制失败提示再点一次", async () => {
  const copied = [];
  const { RK, win, listeners, doc } = await loadKit(copied, { clipboard: false });
  RK.configure({ id: "root", title: "寻根之旅 · 我的生命成长地图" });
  seedRecords(win);
  RK.showHistory();
  clickOn(listeners, "[data-rk-copy]", "recA");
  await flush();
  assert.deepEqual(copied, []);
  assert.equal(doc.querySelector(".rk-toast").textContent, "没复制上，再点一次");
});

test("交卷接线：App.tsx 用 rootShareKey 算 key 并经 saveRecord 存下", async () => {
  const app = await readFile(new URL("../src/App.tsx", import.meta.url), "utf8");
  const records = await readFile(new URL("../src/lib/records.ts", import.meta.url), "utf8");
  assert.match(app, /import \{ rootShareKey \} from '\.\/lib\/cloud-share'/);
  assert.match(app, /rootShareKey\(nickname, nextAssessment\)/);
  assert.match(app, /saveRecord\(assessmentSummary\(nextAssessment\), nextAssessment\.completedAt, nickname \? rootShareKey\(nickname, nextAssessment\) : undefined\)/);
  assert.match(records, /saveRecord\(summary: RecordSummary, key: string, shareKey\?: string\)/);
  assert.match(records, /k\.save\(summary, \{ key, \.\.\.\(shareKey \? \{ shareKey \} : \{\}\) \}\)/);
});
