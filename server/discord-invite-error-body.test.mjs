import assert from "node:assert/strict";
import test from "node:test";
import { readDiscordInviteErrorBody } from "./discord-invite-error-body.mjs";

function htmlResponse(body, status = 429) {
  return new Response(body, { status, headers: { "content-type": "text/html; charset=UTF-8" } });
}

test("Discord JSON keeps the previous payload semantics for 429 and 403", async () => {
  const limited = { retry_after: 12.345, global: true, code: 20028 };
  const denied = { code: 50001, message: "Missing Access" };
  assert.deepEqual(await readDiscordInviteErrorBody(Response.json(limited, { status: 429 })), {
    payload: limited, nonJsonResponse: false
  });
  assert.deepEqual(await readDiscordInviteErrorBody(Response.json(denied, { status: 403 })), {
    payload: denied, nonJsonResponse: false
  });
  assert.deepEqual(await readDiscordInviteErrorBody(htmlResponse(JSON.stringify(limited))), {
    payload: limited, nonJsonResponse: false
  });
});

test("Cloudflare HTML code markers yield only their recognized numeric value", async () => {
  const limited = `<title>Access denied | discord.com used Cloudflare to restrict access</title>
    <div id="cf-error-details"><h1><span data-translate="error">Error</span><span>1015</span></h1>
    <p>You are being rate limited</p><p>Unrelated text never enters the diagnostic.</p></div>`;
  assert.deepEqual(await readDiscordInviteErrorBody(htmlResponse(limited)), {
    payload: {}, nonJsonResponse: true, cloudflareHtmlErrorCode: 1015
  });

  for (const code of [1006, 1007, 1008, 1106]) {
    const blocked = `<span class='other cf-error-code additional'>Error code: ${code}</span>`;
    assert.deepEqual(await readDiscordInviteErrorBody(htmlResponse(blocked, 403)), {
      payload: {}, nonJsonResponse: true, cloudflareHtmlErrorCode: code
    });
  }
});

test("unlabeled numbers, near misses and unrecognized Cloudflare codes stay unclassified", async () => {
  for (const html of [
    "<html><h1>Error 1015</h1></html>",
    '<span class="not-cf-error-code">1015</span>',
    '<span data-class="cf-error-code">1015</span>',
    '<span data-translate="error">Error</span><span>1006</span>',
    '<span class="cf-error-code">10150</span>',
    '<span class="cf-error-code">1020</span>'
  ]) {
    assert.deepEqual(await readDiscordInviteErrorBody(htmlResponse(html)), {
      payload: {}, nonJsonResponse: true
    });
  }
});

test("commented and raw-text markers stay unclassified even when the HTML sample cuts them off", async () => {
  const marker = '<span class="cf-error-code">1006</span>';
  const expected = { payload: {}, nonJsonResponse: true };
  for (const [open, close] of [["<!--", "-->"], ["<script>", "</script>"], ["<style>", "</style>"]]) {
    assert.deepEqual(await readDiscordInviteErrorBody(htmlResponse(`${open}${marker}${close}`)), expected);
    assert.deepEqual(await readDiscordInviteErrorBody(htmlResponse(`${open}${marker}${"x".repeat(40 * 1024)}${close}`)), expected);
    const visibleCode = `${open}${marker}${close}<span class="cf-error-code">1015</span>`;
    assert.deepEqual(await readDiscordInviteErrorBody(htmlResponse(visibleCode)), {
      ...expected, cloudflareHtmlErrorCode: 1015
    });
  }
});

test("HTML inspection stops after the bounded prefix", async () => {
  let pulls = 0;
  let canceled = false;
  const encoder = new TextEncoder();
  const body = new ReadableStream({
    pull(controller) {
      pulls++;
      controller.enqueue(encoder.encode(pulls === 1 ? "x".repeat(40 * 1024) : '<span class="cf-error-code">1015</span>'));
    },
    cancel() { canceled = true; }
  }, { highWaterMark: 0 });
  assert.deepEqual(await readDiscordInviteErrorBody(htmlResponse(body)), {
    payload: {}, nonJsonResponse: true
  });
  assert.equal(pulls, 1);
  assert.equal(canceled, true);
});

test("failed or malformed bodies keep the non-JSON fallback", async () => {
  const body = new ReadableStream({ start(controller) { controller.error(new Error("Interrupted body")); } });
  assert.deepEqual(await readDiscordInviteErrorBody(htmlResponse(body)), { payload: {}, nonJsonResponse: true });
  assert.deepEqual(await readDiscordInviteErrorBody(new Response("invalid", { status: 429 })), {
    payload: {}, nonJsonResponse: true
  });
});
