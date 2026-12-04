import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import * as jsx from "react/jsx-runtime";

const compile = path => ts.transpileModule(fs.readFileSync(new URL(path, import.meta.url), "utf8"), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
const parser = { exports: {}, Error }; vm.runInNewContext(compile("../src/lib/bot-sync-proxy-input.ts"), parser);
const parse = (ids, value) => JSON.parse(JSON.stringify(parser.exports.parseBotSyncProxyLines(ids, value)));
const ids = ["123456789012345678", "123456789012345679", "123456789012345680"];
const proxies = ["socks5://user:pass@proxy-one.example:1080", "http://user:pass@proxy-two.example:8080"];

test("bulk proxy lines preserve account order across Windows text files, BOM and trailing newlines", () => {
  assert.deepEqual(parse(ids, `\uFEFF ${proxies[0]} \r\n${proxies[1]}\r\n\r\n`), [{ userId: ids[0], proxyUrl: proxies[0] }, { userId: ids[1], proxyUrl: proxies[1] }]);
  assert.deepEqual(parse(ids, " \n\n"), []);
});

test("blank rows and excess proxies cannot silently shift or drop account assignments", () => {
  assert.throws(() => parse(ids, `\n${proxies[0]}`), /Line 1 is empty/);
  assert.throws(() => parse(ids, `${proxies[0]}\n \n${proxies[1]}`), /Line 2 is empty/);
  assert.throws(() => parse(ids, Array(4).fill(proxies[0]).join("\n")), /at most 3 proxy lines/);
  assert.throws(() => parse(Array(251).fill(ids[0]), Array(251).fill(proxies[0]).join("\n")), /at most 250 proxy lines/);
  assert.throws(() => parse(ids, "x".repeat(2001)), /Line 1 is too long/);
});

const component = compile("../src/components/BotSyncProxyWarning.tsx");
const text = node => typeof node === "string" || typeof node === "number" ? String(node) : Array.isArray(node) ? node.map(text).join("") : node?.props ? text(node.props.children) : "";
const nodes = (node, type) => !node ? [] : Array.isArray(node) ? node.flatMap(item => nodes(item, type)) : node?.props ? [...(node.type === type ? [node] : []), ...nodes(node.props.children, type)] : [];
function fixture(props = {}) {
  const slots = [], saved = [];
  let cursor = 0, tree;
  const dependencies = {
    react: {
      useState(initial) { const id = cursor++; if (!(id in slots)) slots[id] = initial; return [slots[id], value => { slots[id] = typeof value === "function" ? value(slots[id]) : value; }]; },
      useRef(initial) { const id = cursor++; return slots[id] ||= { current: initial }; },
      useId() { return `proxy-test-${cursor++}`; },
      useEffect(fn) { const id = cursor++; if (!(id in slots)) slots[id] = { cleanup: fn() }; }
    },
    "react/jsx-runtime": jsx, "lucide-react": { LoaderCircle: "svg", TriangleAlert: "svg", Upload: "svg" },
    "./ui/button": { Button: "button" }, "./ui/secret-field": { SecretField: "secret" }, "./ListPagination": { PaginatedList: "list" },
    "../lib/bot-sync-proxy-input": parser.exports, "./BotSyncProgress.css": {}
  };
  const scope = { exports: {}, Error, require: name => { assert.ok(name in dependencies, name); return dependencies[name]; } };
  vm.runInNewContext(component, scope);
  function render() { cursor = 0; tree = scope.exports.BotSyncProxyWarning({ count: 3, accountIds: ids, onSave: values => saved.push(JSON.parse(JSON.stringify(values))), ...props }); }
  render();
  return { saved, render,
    get tree() { return tree; },
    button(label) { const item = nodes(tree, "button").find(node => text(node) === label); assert.ok(item, `Missing ${label}`); return item.props; },
    paste(value) { nodes(tree, "textarea").find(node => node.props["aria-label"] === "Bulk account proxies").props.onChange({ target: { value } }); render(); },
    submit() { nodes(tree, "form")[0].props.onSubmit({ preventDefault() {} }); },
    file(file) { nodes(tree, "input")[0].props.onChange({ currentTarget: { files: [file], value: "file.txt" } }); render(); },
    async flush() { await new Promise(resolve => setImmediate(resolve)); render(); },
    stop() { slots.forEach(slot => slot?.cleanup?.()); }
  };
}

test("bulk mode saves one ordered batch and keeps entries after a save attempt", () => {
  const f = fixture();
  assert.equal(f.button("Bulk upload")["aria-pressed"], true);
  f.paste(proxies.join("\n"));
  assert.equal(f.button("Save proxies (2)").disabled, false);
  f.submit(); f.render();
  assert.deepEqual(f.saved[0], parse(ids, proxies.join("\n")));
  assert.equal(f.button("Save proxies (2)").disabled, false, "the parent can show a server error without losing input");
  assert.equal(f.saved.length, 1);
  f.button("Per account").onClick(); f.render();
  f.submit(); assert.deepEqual(f.saved[1], f.saved[0]);
  f.button("Bulk upload").onClick(); f.render();
  f.submit(); assert.deepEqual(f.saved[2], f.saved[0]);
});

test("invalid bulk input and saving/locked states cannot submit proxy records", () => {
  const f = fixture();
  f.paste(`${proxies[0]}\n\n${proxies[1]}`);
  assert.match(text(f.tree), /Line 2 is empty/);
  f.submit(); assert.equal(f.saved.length, 0);
  for (const props of [{ disabled: true }, { saving: true }, { locked: true }]) {
    const blocked = fixture(props); blocked.paste(proxies[0]); blocked.submit();
    assert.equal(blocked.saved.length, 0); assert.equal(blocked.button("Upload .txt").disabled, true);
  }
});

test("text file loading fills the bulk input without saving and blocks submission until reading finishes", async () => {
  const f = fixture(); let finish;
  f.file({ size: 100, text: () => new Promise(resolve => { finish = resolve; }) });
  assert.equal(f.button("Reading file…").disabled, true);
  f.submit(); assert.equal(f.saved.length, 0);
  finish(proxies.join("\r\n")); await f.flush();
  assert.equal(f.button("Save proxies (2)").disabled, false); assert.equal(f.saved.length, 0);
  f.submit(); assert.deepEqual(f.saved[0], parse(ids, proxies.join("\n")));
  f.stop();
});

test("oversize or unreadable files retain existing text and cannot accidentally submit stale entries", async () => {
  const f = fixture(); f.paste(proxies[0]);
  f.file({ size: 2 * 1024 * 1024, text: () => assert.fail("Oversize files must not be read") });
  f.submit(); assert.equal(f.saved.length, 0); assert.match(text(f.tree), /up to 1 MB/);
  f.file({ size: 10, text: async () => { throw Error("read failed"); } }); await f.flush();
  f.submit(); assert.equal(f.saved.length, 0); assert.match(text(f.tree), /Could not read the file/);
  f.paste(proxies[0]); f.submit(); assert.equal(f.saved.length, 1);
});
