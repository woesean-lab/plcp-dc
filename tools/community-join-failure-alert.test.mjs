import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const compilerOptions = {
  jsx: ts.JsxEmit.React,
  module: ts.ModuleKind.CommonJS,
  target: ts.ScriptTarget.ES2020
};
const Button = ({ variant: _variant, size: _size, ...props }) => React.createElement("button", props);
const Icon = () => null;
const source = fs.readFileSync(new URL("../src/components/CommunityJoinFailureDetails.tsx", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, { compilerOptions });
const exports = {};
vm.runInNewContext(outputText, {
  React, exports,
  require(name) {
    if (name === "lucide-react") return { Play: Icon, TriangleAlert: Icon };
    if (name === "./ui/button") return { Button };
    throw new Error(`Unexpected import ${name}`);
  }
});
const { shouldShowCommunityJoinFailureAlert, CommunityJoinFailureAlert } = exports;
const diagnostics = count => ({ consecutiveFailures: count, inviteCheck: "valid", checkedAt: "2026-12-22T01:00:00Z" });

test("the orange warning starts at the third failure and preserves explicit red warning precedence", () => {
  for (const count of [1, 2, 3, 4, 5]) {
    assert.equal(shouldShowCommunityJoinFailureAlert({ status: "PROCESS", joinFailureDiagnostics: diagnostics(count) }), count >= 3);
  }
  assert.equal(shouldShowCommunityJoinFailureAlert({ status: "PAUSED", waitingCode: "repeated_join_failures" }), true);
  assert.equal(shouldShowCommunityJoinFailureAlert({ status: "PAUSED", waitingCode: "manual_pause", joinFailureDiagnostics: diagnostics(4) }), true);
  for (const waitingCode of ["discord_invite_not_found", "discord_guild_invites_limited"]) {
    assert.equal(shouldShowCommunityJoinFailureAlert({ status: "PAUSED", waitingCode, joinFailureDiagnostics: diagnostics(5) }), false);
  }
  for (const status of ["INVITES PAUSED", "COMPLETED", "PARTIAL", "ERROR", "CANCELLED"]) {
    assert.equal(shouldShowCommunityJoinFailureAlert({ status, joinFailureDiagnostics: diagnostics(5) }), false);
  }
});

test("both orange warning variants keep details inside the band and offer Resume only when paused", () => {
  for (const variant of ["admin", "monitor"]) {
    const active = renderToStaticMarkup(React.createElement(CommunityJoinFailureAlert, { variant, diagnostics: diagnostics(4) }));
    assert.match(active, /data-tone="warning"/);
    assert.match(active, /Consecutive failures: <strong>4<\/strong>/);
    assert.doesNotMatch(active, /Resume delivery|before resuming|<button/);

    let resumed = 0;
    const onResume = () => { resumed += 1; };
    const pausedProps = { variant, diagnostics: diagnostics(5), onResume };
    const paused = renderToStaticMarkup(React.createElement(CommunityJoinFailureAlert, pausedProps));
    assert.match(paused, /data-action="resume"/);
    assert.match(paused, /Consecutive failures: <strong>5<\/strong>/);
    assert.match(paused, /<button[^>]*>Resume delivery<\/button>/);
    const resumeButton = React.Children.toArray(CommunityJoinFailureAlert(pausedProps).props.children).find(child => child.type === Button);
    resumeButton.props.onClick();
    assert.equal(resumed, 1);

    const loading = renderToStaticMarkup(React.createElement(CommunityJoinFailureAlert, { ...pausedProps, resuming: true }));
    assert.match(loading, /<button[^>]*disabled=""[^>]*>Resuming\.\.\.<\/button>/);
  }
});

test("the order and monitor pages keep one Resume action and no loose failure diagnostics", () => {
  for (const file of ["OrderPage.tsx", "PublicOrderPage.tsx"]) {
    const page = fs.readFileSync(new URL(`../src/pages/${file}`, import.meta.url), "utf8");
    assert.match(page, /onResume=\{resumeFromJoinFailureAlert \? \(\) => void handleToggleDeliveryPause\(\) : undefined\}/);
    assert.match(page, /isCommunity(?:Order|Provider) && !resumeFromJoinFailureAlert \? \(\s*<Button/);
    assert.doesNotMatch(page, /<CommunityJoinFailureDetails\b/);
  }
});
