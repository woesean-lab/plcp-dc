import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import * as jsx from "react/jsx-runtime";

const source = fs.readFileSync(new URL("../src/components/MonitorHumanizer.tsx", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;

function fixture() {
  let current;
  const notices = [];
  const react = {
    useState(initial) {
      const owner = current, index = owner.cursor++;
      if (!owner.slots[index]) owner.slots[index] = { value: typeof initial === "function" ? initial() : initial };
      return [owner.slots[index].value, value => {
        const next = typeof value === "function" ? value(owner.slots[index].value) : value;
        if (!Object.is(next, owner.slots[index].value)) { owner.slots[index].value = next; owner.dirty = true; }
      }];
    },
    useRef(initial) { const owner = current, index = owner.cursor++; return owner.slots[index] ??= { current: initial }; },
    useId() { current.cursor++; return "profile-flow"; },
    useEffect(callback, deps) {
      const owner = current, index = owner.cursor++, previous = owner.slots[index];
      if (!previous || deps.some((value, i) => !Object.is(value, previous[i]))) {
        owner.slots[index] = deps; owner.effects.push(callback);
      }
    }
  };
  const toast = { success: (message, options) => notices.push({ type: "success", message, options }), error: (message, options) => notices.push({ type: "error", message, options }) };
  const ui = new Proxy({}, { get: (_target, name) => String(name) });
  const exports = {};
  vm.runInNewContext(compiled, { exports, require: name => name === "react" ? react : name === "react/jsx-runtime" ? jsx
    : name === "react-hot-toast" ? { __esModule: true, default: toast } : name.endsWith(".css") ? {} : ui });
  function render(component, props) {
    const owner = { slots: [], effects: [], cursor: 0, dirty: true, tree: null, props,
      flush(patch = {}) {
        owner.props = { ...owner.props, ...patch }; owner.dirty = true;
        let turns = 0;
        while (owner.dirty) {
          assert.ok(++turns < 12, "the component must settle");
          owner.dirty = false; owner.cursor = 0; owner.effects = []; current = owner;
          owner.tree = component(owner.props); current = null;
          for (const effect of owner.effects) effect();
        }
        return owner.tree;
      }
    };
    owner.flush(); return owner;
  }
  return { exports, render, notices };
}
function find(tree, predicate) {
  if (!tree || typeof tree !== "object") return null;
  if (predicate(tree)) return tree;
  for (const child of [tree.props?.children].flat(Infinity)) { const result = find(child, predicate); if (result) return result; }
  return null;
}
function text(tree) {
  if (typeof tree === "string" || typeof tree === "number") return String(tree);
  return [tree?.props?.children].flat(Infinity).map(child => child && typeof child === "object" ? text(child) : typeof child === "string" || typeof child === "number" ? String(child) : "").join(" ");
}
const job = (patch = {}) => ({ id: "new-run", status: "running", tokenIndex: null, total: 9, completed: 0, succeeded: 0, partial: 0, failed: 0, canRetry: false, skippedUsername: false, ...patch });
const state = (current = null, running = false) => ({ available: true, canStart: !running && !(current?.total > 0 && current.succeeded === current.total), canStartAll: !running && !current?.succeeded, running, reason: null, job: current });
const props = { state: state(), tokens: [], packages: [{ id: "pack", name: "Example", fields: ["bio"] }], onLoadPackages() {}, onApply() {} };
const submitInput = { mode: "package", packageId: "pack", jobId: "" };

function open(api, view) {
  find(view.tree, node => node.type === "Button" && text(node).includes("Humanize all")).props.onClick(); view.flush();
  return find(view.tree, node => node.type === api.exports.MonitorHumanizerPanel);
}

test("submitted form becomes processing, completion closes it and emits one result notification", () => {
  const api = fixture(), calls = [];
  const view = api.render(api.exports.MonitorHumanizerTokens, { ...props, onApply: input => calls.push(input) });
  open(api, view).props.onApply(submitInput);
  view.flush({ pending: true });
  assert.equal(find(view.tree, node => node.type === api.exports.MonitorHumanizerPanel).props.processing, true);
  view.flush({ pending: false, state: state(job(), true) });
  view.flush({ state: state(job({ status: "completed", completed: 9, succeeded: 9 })) });
  assert.equal(find(view.tree, node => node.type === api.exports.MonitorHumanizerPanel), null);
  assert.equal(calls.length, 1); assert.equal(api.notices.length, 1);
  assert.equal(api.notices[0].type, "success"); assert.match(api.notices[0].message, /9 updated/);
  view.flush(); assert.equal(api.notices.length, 1);
  const trigger = find(view.tree, node => node.type === "Button" && text(node).includes("Humanize all"));
  assert.equal(trigger.props.disabled, true);
  trigger.props.onClick(); view.flush();
  assert.equal(find(view.tree, node => node.type === api.exports.MonitorHumanizerPanel), null);
});

test("fast completion is observed without a running poll, while an old completed job cannot close the form", () => {
  const api = fixture();
  const old = job({ id: "old-run", status: "completed", completed: 9, failed: 9 });
  const view = api.render(api.exports.MonitorHumanizerTokens, { ...props, state: state(old) });
  const panel = open(api, view); assert.equal(panel.props.processing, false);
  panel.props.onApply(submitInput); view.flush({ pending: true });
  view.flush({ pending: false, state: state(old) });
  assert.ok(find(view.tree, node => node.type === api.exports.MonitorHumanizerPanel));
  view.flush({ state: state(job({ status: "completed", completed: 9, succeeded: 8, failed: 1 })) });
  assert.equal(find(view.tree, node => node.type === api.exports.MonitorHumanizerPanel), null);
  assert.equal(api.notices[0].type, "error"); assert.match(api.notices[0].message, /8 updated.*1 failed/);
});

test("closing accepted work preserves the run and its completion notice", () => {
  const api = fixture(), view = api.render(api.exports.MonitorHumanizerTokens, props);
  open(api, view).props.onApply(submitInput);
  view.flush({ state: state(job(), true) });
  find(view.tree, node => node.type === api.exports.MonitorHumanizerPanel).props.onClose(); view.flush();
  assert.equal(find(view.tree, node => node.type === api.exports.MonitorHumanizerPanel), null);
  view.flush({ state: state(job({ status: "completed", completed: 9, succeeded: 9 })) });
  assert.equal(api.notices.length, 1); assert.equal(api.notices[0].type, "success");
});

test("submission rejection leaves the modal editable and permits another submission", () => {
  const api = fixture(), calls = [];
  const view = api.render(api.exports.MonitorHumanizerTokens, { ...props, onApply: input => calls.push(input) });
  open(api, view).props.onApply(submitInput); view.flush({ pending: true });
  view.flush({ pending: false, error: "Submission rejected" });
  const panel = find(view.tree, node => node.type === api.exports.MonitorHumanizerPanel);
  assert.ok(panel); assert.equal(panel.props.processing, false);
  assert.equal(api.notices.length, 0);
  panel.props.onApply(submitInput);
  assert.equal(calls.length, 2);
  view.flush({ error: "", pending: true });
  view.flush({ pending: false, state: state(job({ status: "completed", completed: 9, succeeded: 9 })) });
  assert.equal(find(view.tree, node => node.type === api.exports.MonitorHumanizerPanel), null);
  assert.equal(api.notices.length, 1);
});

test("processing hides the editor and rejected submission restores the same custom draft", () => {
  const api = fixture();
  const panel = api.render(api.exports.MonitorHumanizerPanel, { ...props, onReload() {}, onClose() {} });
  find(panel.tree, node => node.type === "button" && text(node) === "Custom all").props.onClick(); panel.flush();
  find(panel.tree, node => node.props?.["aria-label"] === "Display name").props.onChange({ target: { value: "Saved draft" } }); panel.flush();
  panel.flush({ pending: true });
  assert.equal(find(panel.tree, node => node.props?.["aria-label"] === "Display name"), null);
  assert.match(panel.tree.props.title, /Starting/);
  assert.equal(find(panel.tree, node => node.type === "Button").props.disabled, true);
  panel.flush({ pending: false, state: state(job(), true) });
  assert.equal(find(panel.tree, node => node.props?.["aria-label"] === "Display name"), null);
  assert.equal(find(panel.tree, node => node.type === "Button").props.disabled, false);
  panel.flush({ state: state(), error: "Submission rejected" });
  assert.equal(find(panel.tree, node => node.props?.["aria-label"] === "Display name").props.value, "Saved draft");
  assert.ok(text(panel.tree).includes("Submission rejected"));
});

test("used row buttons and their captions stay inert while untouched profiles and failed-only retry remain usable", () => {
  const api = fixture(), calls = [];
  const tokens = ["success", "partial", "failed", null].map((humanizerState, index) => ({ index, token: "***", provider: "***", joinStatus: "joined", boostStatus: "boosted", slots: 2, humanizerState }));
  const current = job({ status: "completed", total: 4, completed: 3, succeeded: 1, partial: 1, failed: 1, canRetry: true });
  const view = api.render(api.exports.MonitorHumanizerTokens, { ...props, tokens, state: state(current), onApply: input => calls.push(input) });
  assert.equal(find(view.tree, node => node.type === "Button" && text(node).includes("Humanize all")).props.disabled, true);
  const rows = find(view.tree, node => node.type === "PaginatedList").props.children(tokens);
  for (const index of [0]) {
    const label = `Custom humanize token ${index + 1}`;
    assert.equal(find(rows, node => node.props?.["aria-label"] === label).props.disabled, true);
    const caption = find(rows, node => node.props?.className === "monitor-token-custom-control" && find(node, button => button.props?.["aria-label"] === label));
    caption.props.onClick(); view.flush();
    assert.equal(find(view.tree, node => node.type === api.exports.MonitorHumanizerPanel), null);
  }
  assert.equal(find(rows, node => node.props?.["aria-label"] === "Custom humanize token 4").props.disabled, false);
  assert.equal(find(rows, node => node.props?.["aria-label"] === "Custom humanize token 2").props.disabled, false);
  find(view.tree, node => node.type === "Button" && text(node).includes("Retry failed")).props.onClick();
  assert.equal(calls.length, 1); assert.equal(calls[0].retryFailed, true);
});

test("a Partial row opens its custom editor and submits again; all-Partial results keep the bulk button enabled", () => {
  const api = fixture(), calls = [];
  const tokens = [{ index: 0, token: "***", provider: "***", joinStatus: "joined", boostStatus: "boosted", slots: 2, humanizerState: "partial" }];
  const current = job({ status: "completed", total: 1, completed: 1, succeeded: 0, partial: 1 });
  const view = api.render(api.exports.MonitorHumanizerTokens, { ...props, tokens, state: state(current), onApply: input => calls.push(input) });
  assert.equal(find(view.tree, node => node.type === "Button" && text(node).includes("Humanize all")).props.disabled, false);
  const rows = find(view.tree, node => node.type === "PaginatedList").props.children(tokens);
  find(rows, node => node.props?.className === "monitor-token-custom-control").props.onClick(); view.flush();
  const panel = find(view.tree, node => node.type === api.exports.MonitorHumanizerPanel);
  assert.ok(panel); assert.equal(panel.props.state.canStart, true);
  panel.props.onApply({ mode: "custom", tokenIndex: 0, custom: { bio: "Again" }, jobId: current.id });
  assert.equal(calls.length, 1); assert.equal(calls[0].tokenIndex, 0);
});
