export const PUBLIC_AVATAR_MAX_BYTES = 1024 * 1024;

export function validateHumanizerAvatar(value) {
  const invalid = () => { throw Object.assign(new Error("Choose a PNG, JPG, WEBP or GIF image up to 1 MB."), { statusCode: 400, expose: true }); };
  if (typeof value !== "string" || value.length > Math.ceil(PUBLIC_AVATAR_MAX_BYTES / 3) * 4 + 64) invalid();
  const match = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match) invalid();
  const bytes = Buffer.from(match[2], "base64");
  if (!bytes.length || bytes.length > PUBLIC_AVATAR_MAX_BYTES || bytes.toString("base64") !== match[2]) invalid();
  const mime = match[1];
  const valid = mime === "image/png" ? bytes.length >= 24 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) && bytes.toString("ascii", 12, 16) === "IHDR" && bytes.readUInt32BE(16) > 0 && bytes.readUInt32BE(20) > 0
    : mime === "image/jpeg" ? bytes.length >= 4 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
      : mime === "image/webp" ? bytes.length >= 16 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP"
        : bytes.length >= 10 && ["GIF87a", "GIF89a"].includes(bytes.toString("ascii", 0, 6)) && bytes.readUInt16LE(6) > 0 && bytes.readUInt16LE(8) > 0;
  if (!valid) invalid();
  return value;
}
