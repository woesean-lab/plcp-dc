import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import * as limits from "../shared/humanizer-avatar.mjs";

const source = fs.readFileSync(new URL("../src/components/HumanizerAvatarUpload.tsx", import.meta.url), "utf8");
const ast = ts.createSourceFile("upload.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let choose, drop;
function visit(node) {
  if (ts.isFunctionDeclaration(node) && node.name?.text === "chooseFiles") choose = node.getText(ast);
  if (ts.isJsxAttribute(node) && node.name.getText(ast) === "onDrop") drop = node.initializer.expression.getText(ast);
  ts.forEachChild(node, visit);
}
visit(ast);
const file = (patch = {}) => ({ type: "image/png", size: 1024, name: "avatar.png", data: "data:image/png;base64,test", ...patch });
function fixture(bitmap) {
  const changes = [], errors = [], reading = []; let decoded = 0, closed = 0;
  const scope = { ...limits, disabled: false, inFlight: { current: false }, generation: { current: 0 }, reader: { current: null },
    setError: value => errors.push(value), setReading() {}, onReading: value => reading.push(value), onChange: value => changes.push(value), setFilename() {},
    FileReader: class { readAsDataURL(value) { this.result = value.data; this.onload(); } },
    createImageBitmap: async value => { decoded++; return { width: 128, height: 128, close() { closed++; }, ...await bitmap?.(value) }; }
  };
  const code = ts.transpileModule(`${choose};this.choose = chooseFiles;`, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  vm.runInNewContext(code, scope);
  return { scope, changes, errors, reading, choose: scope.choose, decoded: () => decoded, closed: () => closed };
}

test("multi-file, empty, oversized and unsupported uploads cannot replace the selected avatar", async () => {
  const api = fixture();
  for (const files of [[file(), file()], [file({ size: 0 })], [file({ size: limits.AVATAR_MAX_BYTES + 1 })], [file({ type: "image/svg+xml" })], [file({ type: "" })]]) await api.choose(files);
  assert.equal(api.decoded(), 0); assert.deepEqual(api.changes, []);
  assert.equal(api.errors.filter(Boolean).length, 5);
});

test("oversized dimensions release decoded bitmap memory and never reach the preview", async () => {
  const api = fixture(async () => ({ width: 4097 }));
  await api.choose([file()]); assert.deepEqual(api.changes, []); assert.equal(api.closed(), 1);
  assert.deepEqual(api.reading, [true, false]); assert.match(api.errors.at(-1), /4096/);
});

test("duplicate selections and unmounted editors cannot publish stale asynchronous uploads", async () => {
  let release; const gate = new Promise(resolve => { release = resolve; });
  const api = fixture(async () => { await gate; });
  const pending = api.choose([file()]);
  await api.choose([file({ name: "second.png" })]);
  assert.equal(api.decoded(), 1);
  api.scope.generation.current++; release(); await pending;
  assert.deepEqual(api.changes, []); assert.equal(api.closed(), 1);
});

test("drops prevent browser navigation; disabled editors ignore dropped files", () => {
  let prevented = 0; const picked = [], dragging = [];
  const scope = { blocked: false, chooseFiles: files => picked.push(files), setDragging: value => dragging.push(value) };
  const onDrop = vm.runInNewContext(`(${drop})`, scope);
  const files = [file()]; const event = { preventDefault() { prevented++; }, dataTransfer: { files } };
  onDrop(event); scope.blocked = true; onDrop(event);
  assert.equal(prevented, 2); assert.deepEqual(picked, [files]); assert.deepEqual(dragging, [false, false]);
});
