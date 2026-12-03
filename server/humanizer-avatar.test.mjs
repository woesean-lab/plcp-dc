import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { sanitizeHumanizerAvatar, validateHumanizerAvatar } from "./humanizer-avatar.mjs";

const dataUrl = (bytes, mime = "image/png") => `data:${mime};base64,${bytes.toString("base64")}`;
const image = (width = 16, height = 16) => sharp({ create: { width, height, channels: 4, background: "#8975ef" } });

test("all supported raster formats are decoded, resized and re-encoded without appended data", async () => {
  for (const format of ["png", "jpeg", "webp", "gif"]) {
    const bytes = await image(640, 320).toFormat(format).toBuffer();
    const mime = `image/${format}`;
    const output = await sanitizeHumanizerAvatar(dataUrl(Buffer.concat([bytes, Buffer.from("private-trailing-data")]), mime));
    validateHumanizerAvatar(output);
    const clean = Buffer.from(output.split(",")[1], "base64");
    assert.equal(clean.includes(Buffer.from("private-trailing-data")), false);
    const metadata = await sharp(clean).metadata();
    assert.equal(metadata.format, format); assert.equal(metadata.width, 512); assert.equal(metadata.height, 256);
  }
});

test("image metadata is removed rather than forwarded to the provider", async () => {
  const bytes = await image().jpeg().withExif({ IFD0: { Artist: "Private photographer", Copyright: "Private copyright" } }).toBuffer();
  assert.ok((await sharp(bytes).metadata()).exif);
  const output = await sanitizeHumanizerAvatar(dataUrl(bytes, "image/jpeg"));
  const clean = Buffer.from(output.split(",")[1], "base64");
  const metadata = await sharp(clean).metadata();
  assert.equal(metadata.exif, undefined); assert.equal(metadata.xmp, undefined); assert.equal(metadata.icc, undefined);
  assert.equal(clean.includes(Buffer.from("Private")), false);
});

test("EXIF orientation is applied before stripping metadata so the avatar stays upright", async () => {
  const bytes = await image(20, 10).jpeg().withMetadata({ orientation: 6 }).toBuffer();
  const output = await sanitizeHumanizerAvatar(dataUrl(bytes, "image/jpeg"));
  const metadata = await sharp(Buffer.from(output.split(",")[1], "base64")).metadata();
  assert.equal(metadata.width, 10); assert.equal(metadata.height, 20); assert.equal(metadata.orientation, undefined);
});

test("valid file signatures cannot bypass full decoding; SVG, URLs, MIME spoofing and oversized data are rejected", async () => {
  const png = await image().png().toBuffer();
  assert.equal(validateHumanizerAvatar(dataUrl(png.subarray(0, 24))), dataUrl(png.subarray(0, 24)));
  for (const input of [dataUrl(png.subarray(0, 24)), dataUrl(png.subarray(0, png.length - 20)),
    dataUrl(Buffer.from([255, 216, 255, 0]), "image/jpeg"), dataUrl(Buffer.from("<svg onload='bad()'/>")),
    dataUrl(png, "image/jpeg"), "data:image/svg+xml;base64,PHN2Zy8+", "https://example.com/avatar.png",
    dataUrl(Buffer.alloc(1024 * 1024 + 1))]) {
    await assert.rejects(sanitizeHumanizerAvatar(input), { statusCode: 400 });
  }
});

async function animation(frames) {
  const data = Buffer.alloc(4 * frames);
  for (let index = 0; index < frames; index++) { data[index * 4 + (index % 2 ? 2 : 0)] = 255; data[index * 4 + 3] = 255; }
  return sharp(data, { raw: { width: 1, height: frames, channels: 4, pageHeight: 1 } }).gif().toBuffer();
}

test("GIF animation is retained; excessive dimensions and frame counts are blocked", async () => {
  const animated = await animation(2);
  const output = await sanitizeHumanizerAvatar(dataUrl(animated, "image/gif"));
  assert.equal((await sharp(Buffer.from(output.split(",")[1], "base64"), { animated: true }).metadata()).pages, 2);
  await assert.rejects(sanitizeHumanizerAvatar(dataUrl(await image(4097, 1).png().toBuffer())), { statusCode: 400 });
  const tooMany = await animation(101);
  assert.equal((await sharp(tooMany, { animated: true }).metadata()).pages, 101);
  await assert.rejects(sanitizeHumanizerAvatar(dataUrl(tooMany, "image/gif")), { statusCode: 400 });
});

test("untrusted images cannot create an unbounded processing queue", async () => {
  const input = dataUrl(await image().png().toBuffer());
  const results = await Promise.allSettled([sanitizeHumanizerAvatar(input), sanitizeHumanizerAvatar(input), sanitizeHumanizerAvatar(input)]);
  assert.equal(results.filter(result => result.status === "fulfilled").length, 2);
  assert.equal(results.find(result => result.status === "rejected").reason.statusCode, 503);
  assert.ok(await sanitizeHumanizerAvatar(input));
});
