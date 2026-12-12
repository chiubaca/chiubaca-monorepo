#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import exifr from "exifr";
import sharp from "sharp";
import { z } from "zod";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "../..");
const photosDir = path.join(root, "apps/chiubaca.com/public/photos");
const thumbsDir = path.join(photosDir, "thumbs");
const outputFile = path.join(root, "apps/chiubaca.com/src/data/photos.ts");

const THUMB_WIDTH = 600;
const BLUR_WIDTH = 20;
const CONCURRENCY = 8;

const photoSchema = z.object({
  filename: z.string(),
  thumb: z.string(),
  blurDataUrl: z.string().nullable(),
  date: z.string().datetime().nullable(),
  caption: z.string(),
  width: z.number().nullable(),
  height: z.number().nullable(),
});

const supportedExts = new Set([".jpg", ".jpeg", ".png", ".webp", ".gif"]);

function writeEmptyModule() {
  fs.writeFileSync(
    outputFile,
    "export const photos = [] as { filename: string; thumb: string; blurDataUrl: string | null; date: string | null; caption: string; width: number | null; height: number | null }[];\n",
  );
}

function extractDate(exif) {
  if (!exif?.DateTimeOriginal) return null;
  return new Date(exif.DateTimeOriginal).toISOString();
}

function orientDimensions(width, height, orientation) {
  if (width && height && orientation && [5, 6, 7, 8].includes(orientation)) {
    return { width: height, height: width };
  }
  return { width: width || null, height: height || null };
}

async function generateThumbAndBlur(filePath, thumbPath) {
  const meta = await sharp(filePath).metadata();
  const dims = orientDimensions(meta.width, meta.height, meta.orientation);

  const srcStat = fs.statSync(filePath);
  const needsThumb = !fs.existsSync(thumbPath) || fs.statSync(thumbPath).mtimeMs < srcStat.mtimeMs;

  if (needsThumb) {
    await sharp(filePath)
      .rotate()
      .resize({ width: THUMB_WIDTH, withoutEnlargement: true })
      .webp({ quality: 80 })
      .toFile(thumbPath);
  }

  const blurBuf = await sharp(filePath)
    .rotate()
    .resize({ width: BLUR_WIDTH, withoutEnlargement: true })
    .blur(1.2)
    .webp({ quality: 25 })
    .toBuffer();

  return {
    ...dims,
    blurDataUrl: `data:image/webp;base64,${blurBuf.toString("base64")}`,
  };
}

async function parsePhoto(file) {
  const filePath = path.join(photosDir, file);
  const thumbFile = `${file}.webp`;
  const thumbPath = path.join(thumbsDir, thumbFile);

  let date = null;
  let caption = "no caption";
  let width = null;
  let height = null;
  let blurDataUrl = null;
  let thumb = `/photos/${file}`;

  try {
    const exif = await exifr.parse(filePath, {
      pick: ["DateTimeOriginal", "ImageDescription", "ImageWidth", "ImageHeight", "Orientation"],
    });
    date = extractDate(exif);
    caption = exif?.ImageDescription?.trim() || "no caption";
    const exifDims = orientDimensions(exif?.ImageWidth, exif?.ImageHeight, exif?.Orientation);
    width = exifDims.width;
    height = exifDims.height;
  } catch {
    // Ignore EXIF read failures and fall back to image metadata below.
  }

  try {
    const processed = await generateThumbAndBlur(filePath, thumbPath);
    width = processed.width ?? width;
    height = processed.height ?? height;
    blurDataUrl = processed.blurDataUrl;
    thumb = `/photos/thumbs/${thumbFile}`;
  } catch (err) {
    console.warn(`⚠️  Failed to optimize ${file}: ${err.message}`);
  }

  return {
    filename: file,
    thumb,
    blurDataUrl,
    date,
    caption,
    width,
    height,
  };
}

async function main() {
  if (!fs.existsSync(photosDir)) {
    writeEmptyModule();
    console.log("⚠️  No photos directory found, wrote empty module");
    return;
  }

  const files = fs
    .readdirSync(photosDir)
    .filter(
      (f) =>
        supportedExts.has(path.extname(f).toLowerCase()) &&
        fs.statSync(path.join(photosDir, f)).isFile(),
    );

  if (files.length === 0) {
    writeEmptyModule();
    console.log("⚠️  No photos found, wrote empty module");
    return;
  }

  fs.mkdirSync(thumbsDir, { recursive: true });

  const entries = [];
  for (let i = 0; i < files.length; i += CONCURRENCY) {
    const batch = files.slice(i, i + CONCURRENCY);
    const parsed = await Promise.all(batch.map((file) => parsePhoto(file)));
    for (const raw of parsed) {
      entries.push(photoSchema.parse(raw));
    }
  }

  entries.sort((a, b) => {
    if (!a.date && !b.date) return 0;
    if (!a.date) return 1;
    if (!b.date) return -1;
    return new Date(b.date).getTime() - new Date(a.date).getTime();
  });

  const ts = `export const photos = ${JSON.stringify(entries, null, 2)} as const;\n`;

  fs.mkdirSync(path.dirname(outputFile), { recursive: true });
  fs.writeFileSync(outputFile, ts);
  console.log(
    `✅ Photo module written (${entries.length} photos, thumbnails in public/photos/thumbs/)`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
