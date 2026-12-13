import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

test("order preview waits for a completed invite and preserves full-field paste and server ID entry", async () => {
  const homePath = new URL("../src/pages/HomePage.tsx", import.meta.url);
  const home = ts.createSourceFile(homePath.pathname, fs.readFileSync(homePath, "utf8"), ts.ScriptTarget.Latest, true);
  const functionNames = new Set(["updateOrderInvite", "handleOrderInvitePaste", "handleOrderInviteKeyDown"]);
  const code = [];
  function extract(node) {
    if (ts.isFunctionDeclaration(node) && functionNames.has(node.name?.text)) code.push(node.getText(home));
    if (ts.isVariableDeclaration(node) && node.name.getText(home) === "isOrderTargetCommitted") {
      code.push(`function isTargetReady() { return ${node.initializer.getText(home)}; }`);
    }
    if (ts.isVariableDeclaration(node) && node.name.getText(home) === "canCheckOrderAvailability") {
      code.push(`function canCheckAvailability() { return ${node.initializer.getText(home)}; }`);
    }
    if (ts.isCallExpression(node) && node.expression.getText(home) === "useEffect") {
      const effect = node.arguments[0].getText(home);
      if (effect.includes("void refreshAvailability(requestId)")) code.push(`const checkAvailability = ${effect};`);
      if (effect.includes("resolveDiscordGuildInfo(orderInvite,")) code.push(`const checkBoostConversion = ${effect};`);
    }
    ts.forEachChild(node, extract);
  }
  extract(home);
  const discordPath = new URL("../src/lib/discord.ts", import.meta.url);
  const discord = ts.createSourceFile(discordPath.pathname, fs.readFileSync(discordPath, "utf8"), ts.ScriptTarget.Latest, true);
  for (const statement of discord.statements) {
    if (ts.isFunctionDeclaration(statement) && ["isGuildId", "extractDiscordInviteCode"].includes(statement.name?.text)) {
      code.push(statement.getText(discord));
    }
  }

  const availabilityTargets = [];
  const boostConversionTargets = [];
  const scheduled = [];
  const noop = () => {};
  const scope = vm.createContext({ URL, activeTab: "create", selectedIsCommunity: true, selectedIsBoost: false,
    form: { serverId: "" }, committedOrderTarget: null, orderInvite: "", availabilityRequestRef: { current: 0 },
    canConvertBoostInvite: false, convertedBoostServerId: undefined,
    setResolvedOrderInvite: noop, setBoostInviteConversionError: noop, setAvailability: noop,
    setAvailabilityMaximum: noop, setCommunityAvailability: noop, setCheckingAvailability: noop,
    setCommittedOrderTarget: value => { scope.committedOrderTarget = value; },
    setForm: update => { scope.form = update(scope.form); scope.orderInvite = scope.form.serverId.trim(); },
    window: { setTimeout: callback => scheduled.push(callback), clearTimeout: noop },
    refreshAvailability: () => availabilityTargets.push(scope.orderInvite),
    resolveDiscordGuildInfo: async target => { boostConversionTargets.push(target); return { guildId: "111111111111111111" }; } });
  const source = ts.transpileModule(code.join("\n"), { compilerOptions: { target: ts.ScriptTarget.ES2020 } })
    .outputText.replace(/^export /gm, "");
  vm.runInContext(source, scope);

  async function runPreview() {
    vm.runInContext(`isOrderTargetCommitted = isTargetReady();
      canCheckOrderAvailability = canCheckAvailability();
      checkAvailability();
      checkBoostConversion();`, scope);
    for (const callback of scheduled.splice(0)) await callback();
  }

  scope.updateOrderInvite("Part");
  await runPreview();
  assert.deepEqual(availabilityTargets, []);
  scope.updateOrderInvite("PartialTypedCode");
  let submitted = true;
  scope.handleOrderInviteKeyDown({ key: "Enter", nativeEvent: { isComposing: false }, preventDefault() { submitted = false; } });
  assert.equal(submitted, false);
  await runPreview();

  function paste(value, selectionStart, selectionEnd) {
    let pasteHandled = false;
    scope.handleOrderInvitePaste({ currentTarget: { value: scope.form.serverId, selectionStart, selectionEnd },
      clipboardData: { getData: () => value }, preventDefault() { pasteHandled = true; } });
    return pasteHandled;
  }

  assert.equal(paste("123", 1, 6), false);
  for (const pasted of ["https://discord.gg/MixedCase?source=chat", "Raw-Code"]) {
    assert.equal(paste(pasted, 0, scope.form.serverId.length), true);
    await runPreview();
  }

  scope.updateOrderInvite("123456789012345678");
  await runPreview();
  assert.deepEqual(availabilityTargets, ["PartialTypedCode", "MixedCase", "Raw-Code", "123456789012345678"]);

  Object.assign(scope, { selectedIsCommunity: false, selectedIsBoost: true, canConvertBoostInvite: true });
  scope.updateOrderInvite("BoostDraft");
  await runPreview();
  assert.equal(availabilityTargets.at(-1), "BoostDraft");
  assert.deepEqual(boostConversionTargets, []);
  scope.setCommittedOrderTarget(scope.orderInvite);
  await runPreview();
  assert.deepEqual(boostConversionTargets, ["BoostDraft"]);
});
