import sharp from "sharp";
import { AVATAR_MAX_BYTES, AVATAR_MAX_EDGE, AVATAR_MAX_FRAME_PIXELS, AVATAR_MAX_TOTAL_PIXELS, AVATAR_MAX_FRAMES } from "../shared/humanizer-avatar.mjs";

export const PUBLIC_AVATAR_MAX_BYTES = AVATAR_MAX_BYTES;
const invalidAvatar = () => Object.assign(new Error("Choose a valid PNG, JPG, WEBP or GIF image up to 1 MB and 4096 × 4096 pixels."), { statusCode: 400, expose: true });
let activeTransforms = 0;

export function validateHumanizerAvatar(value) {
  const invalid = () => { throw invalidAvatar(); };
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

// Decode untrusted raster input and forward a new image, never the original bytes.
export async function sanitizeHumanizerAvatar(value) {
  validateHumanizerAvatar(value);
  if (activeTransforms >= 2) throw Object.assign(new Error("Avatar processing is busy. Please try again."), { statusCode: 503 });
  activeTransforms++;
  try {
    const [header, encoded] = value.split(",");
    const mime = header.slice(5, header.indexOf(";"));
    const format = mime === "image/jpeg" ? "jpeg" : mime.slice(6);
    const image = sharp(Buffer.from(encoded, "base64"), { animated: true, failOn: "warning", limitInputPixels: AVATAR_MAX_TOTAL_PIXELS });
    try {
      const metadata = await image.metadata();
      const frames = metadata.pages ?? 1;
      const height = metadata.pageHeight ?? metadata.height;
      if (metadata.format !== format || !metadata.width || !height || metadata.width > AVATAR_MAX_EDGE || height > AVATAR_MAX_EDGE
        || frames > AVATAR_MAX_FRAMES || metadata.width * height > AVATAR_MAX_FRAME_PIXELS
        || metadata.width * height * frames > AVATAR_MAX_TOTAL_PIXELS) throw invalidAvatar();
      // Keep GIF animation; strip EXIF/XMP/ICC and trailing content by re-encoding.
      const output = await image.autoOrient().resize({ width: 512, height: 512, fit: "inside", withoutEnlargement: true })
        .toFormat(format).timeout({ seconds: 5 }).toBuffer();
      if (!output.length || output.length > AVATAR_MAX_BYTES) throw invalidAvatar();
      return `data:${mime};base64,${output.toString("base64")}`;
    } finally { image.destroy(); }
  } catch (error) {
    if (error.statusCode === 503) throw error;
    throw invalidAvatar();
  } finally { activeTransforms--; }
}
