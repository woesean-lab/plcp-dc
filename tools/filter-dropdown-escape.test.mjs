import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
const source = fs.readFileSync(new URL("../src/components/ui/filter-dropdown.tsx", import.meta.url), "utf8");
const ast = ts.createSourceFile("filter-dropdown.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const handlers = [];
const blurHandlers = [];
let portalEffect;
function visit(node) {
  if (ts.isJsxAttribute(node) && node.name.getText(ast) === "onKeyDown") handlers.push(node.initializer.expression.getText(ast));
  if (ts.isJsxAttribute(node) && node.name.getText(ast) === "onBlur") blurHandlers.push(node.initializer.expression.getText(ast));
  if (ts.isCallExpression(node) && node.expression.getText(ast) === "useEffect" && node.arguments[0]?.getText(ast).includes('window.addEventListener("scroll"')) {
    portalEffect = node.arguments[0].getText(ast);
  }
  ts.forEachChild(node, visit);
}
visit(ast);
test("Escape dismisses an open filter before the containing dialog; a closed filter leaves Escape available", () => {
  for (const handler of handlers) {
    let prevented = false, stopped = false, opened = true;
    const scope = { isOpen: true, setOpen: value => { opened = value; }, triggerRef: { current: { focus() {} } } };
    const keydown = vm.runInNewContext(`(${handler})`, scope);
    keydown({ key: "Escape", preventDefault() { prevented = true; }, stopPropagation() { stopped = true; } });
    assert.equal(opened, false); assert.equal(prevented, true); assert.equal(stopped, true);
  }
  let prevented = false;
  const closed = vm.runInNewContext(`(${handlers.at(-1)})`, { isOpen: false, setOpen() {} });
  closed({ key: "Escape", preventDefault() { prevented = true; }, stopPropagation() {} });
  assert.equal(prevented, false);
});

function compileHandler(source, scope) {
  const { outputText } = ts.transpileModule(`(${source})`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } });
  return vm.runInNewContext(outputText, scope);
}

class MockNode {
  constructor(parentElement = null) { this.parentElement = parentElement; }
  contains(node) {
    for (let current = node; current; current = current.parentElement) {
      if (current === this) return true;
    }
    return false;
  }
}

function fixture() {
  const trigger = new MockNode(new MockNode());
  const menu = new MockNode();
  const option = new MockNode(menu);
  const outside = new MockNode();
  let opened = true;
  const scope = { Node: MockNode, isOpen: true, portal: true, triggerRef: { current: trigger }, menuRef: { current: menu }, setOpen: value => { opened = value; } };
  return { scope, trigger, menu, option, outside, get opened() { return opened; }, reopen() { opened = true; } };
}

function listenerFixture() {
  const listeners = new Map();
  return {
    listeners,
    addEventListener(type, handler, capture) { listeners.set(type, { handler, capture }); },
    removeEventListener(type, handler, capture) {
      const registered = listeners.get(type);
      assert.equal(registered.handler, handler);
      assert.equal(registered.capture, capture);
      listeners.delete(type);
    },
    dispatch(type, target) { listeners.get(type).handler({ target }); }
  };
}

test("portal dropdown ignores its own scroll and pointer input, while outside scrolling and clicks still close it", () => {
  const f = fixture();
  const window = listenerFixture();
  const document = listenerFixture();
  const cleanup = compileHandler(portalEffect, { ...f.scope, window, document })();
  assert.equal(window.listeners.get("scroll").capture, true);
  for (const target of [f.menu, f.option]) {
    window.dispatch("scroll", target);
    document.dispatch("pointerdown", target);
    assert.equal(f.opened, true);
  }
  document.dispatch("pointerdown", f.trigger);
  assert.equal(f.opened, true);
  window.dispatch("scroll", f.outside);
  assert.equal(f.opened, false);
  f.reopen();
  window.dispatch("scroll", window);
  assert.equal(f.opened, false);
  f.reopen();
  document.dispatch("pointerdown", f.outside);
  assert.equal(f.opened, false);
  f.reopen();
  window.dispatch("resize", window);
  assert.equal(f.opened, false);
  cleanup();
  assert.equal(window.listeners.size, 0);
  assert.equal(document.listeners.size, 0);
});

test("portal dropdown remains open when native scrollbar focus has no related target and closes on outside focus", () => {
  const f = fixture();
  const [menuBlur, triggerBlur] = blurHandlers.map(handler => compileHandler(handler, f.scope));
  for (const [blur, currentTarget] of [[menuBlur, f.menu], [triggerBlur, f.trigger]]) {
    f.reopen();
    for (const relatedTarget of [null, f.trigger, f.option]) {
      blur({ currentTarget, relatedTarget });
      assert.equal(f.opened, true);
    }
    blur({ currentTarget, relatedTarget: f.outside });
    assert.equal(f.opened, false);
  }
  f.reopen();
  compileHandler(blurHandlers.at(-1), { ...f.scope, portal: false })({ currentTarget: f.trigger, relatedTarget: null });
  assert.equal(f.opened, false);
});
