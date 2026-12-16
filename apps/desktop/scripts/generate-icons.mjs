#!/usr/bin/env node
/**
 * Generates LocalVeil's desktop icon with only Node built-ins.
 *
 * The shield is rasterized with supersampling, encoded as PNG directly, and
 * packaged into a standard multi-size Windows ICO. No network access, image
 * libraries, browser, or native tooling is involved. The same icon recipe is
 * kept here as source so the checked-in build/icon.* artifacts are
 * reproducible.
 */
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const desktopRoot = fileURLToPath(new URL('..', import.meta.url));
const buildDir = join(desktopRoot, 'build');
const distDir = join(desktopRoot, 'dist');
const ICON_SIZES = [16, 32, 48, 64, 128, 256];

const SHIELD = [
  [0.5, 0.16],
  [0.76, 0.23],
  [0.76, 0.52],
  [0.67, 0.69],
  [0.5, 0.86],
  [0.33, 0.69],
  [0.24, 0.52],
  [0.24, 0.23],
];
const CHECKMARK = [
  [0.34, 0.5],
  [0.45, 0.61],
  [0.67, 0.37],
];

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function lerp(start, end, amount) {
  return start + (end - start) * amount;
}

function insideRoundedRect(x, y) {
  const left = 0.04;
  const right = 0.96;
  const top = 0.04;
  const bottom = 0.96;
  const radius = 0.18;
  const qx = Math.abs(x - (left + right) / 2) - ((right - left) / 2 - radius);
  const qy = Math.abs(y - (top + bottom) / 2) - ((bottom - top) / 2 - radius);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) <= radius;
}

function insidePolygon(x, y, points) {
  let inside = false;
  for (let index = 0, previous = points.length - 1; index < points.length; previous = index, index += 1) {
    const currentPoint = points[index];
    const previousPoint = points[previous];
    if (currentPoint === undefined || previousPoint === undefined) {
      continue;
    }
    const [currentX, currentY] = currentPoint;
    const [previousX, previousY] = previousPoint;
    const crosses =
      currentY > y !== previousY > y &&
      x <
        ((previousX - currentX) * (y - currentY)) /
          (previousY - currentY) +
          currentX;
    if (crosses) {
      inside = !inside;
    }
  }
  return inside;
}

function distanceToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lengthSquared = dx * dx + dy * dy;
  const t =
    lengthSquared === 0
      ? 0
      : clamp(((px - x1) * dx + (py - y1) * dy) / lengthSquared, 0, 1);
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function insideCheckmark(x, y) {
  for (let index = 1; index < CHECKMARK.length; index += 1) {
    const start = CHECKMARK[index - 1];
    const end = CHECKMARK[index];
    if (start === undefined || end === undefined) {
      continue;
    }
    if (
      distanceToSegment(x, y, start[0], start[1], end[0], end[1]) <=
      0.058
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Returns a packed 0xRRGGBB color for a covered subpixel, or -1 for
 * transparency outside the rounded icon tile.
 */
function sampleColor(x, y) {
  if (!insideRoundedRect(x, y)) {
    return -1;
  }

  const gradient = clamp((x + y - 0.08) / 1.84, 0, 1);
  let red = lerp(59, 79, gradient);
  let green = lerp(130, 70, gradient);
  let blue = lerp(246, 229, gradient);
  const glow =
    Math.max(0, 1 - Math.hypot(x - 0.28, y - 0.22) / 0.72) * 0.16;
  red += (255 - red) * glow;
  green += (255 - green) * glow;
  blue += (255 - blue) * glow;

  if (insidePolygon(x, y, SHIELD)) {
    red = 248;
    green = 250;
    blue = 252;
    if (insideCheckmark(x, y)) {
      red = 30;
      green = 58;
      blue = 138;
    }
  }

  return (
    (Math.round(clamp(red, 0, 255)) << 16) |
    (Math.round(clamp(green, 0, 255)) << 8) |
    Math.round(clamp(blue, 0, 255))
  );
}

function renderRgba(size) {
  const supersampling = size >= 256 ? 3 : 4;
  const rgba = Buffer.alloc(size * size * 4);
  const totalSamples = supersampling * supersampling;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let covered = 0;
      let red = 0;
      let green = 0;
      let blue = 0;
      for (let sy = 0; sy < supersampling; sy += 1) {
        for (let sx = 0; sx < supersampling; sx += 1) {
          const normalizedX = (x + (sx + 0.5) / supersampling) / size;
          const normalizedY = (y + (sy + 0.5) / supersampling) / size;
          const packed = sampleColor(normalizedX, normalizedY);
          if (packed < 0) {
            continue;
          }
          covered += 1;
          red += (packed >> 16) & 0xff;
          green += (packed >> 8) & 0xff;
          blue += packed & 0xff;
        }
      }
      if (covered === 0) {
        continue;
      }
      const offset = (y * size + x) * 4;
      rgba[offset] = Math.round(red / covered);
      rgba[offset + 1] = Math.round(green / covered);
      rgba[offset + 2] = Math.round(blue / covered);
      rgba[offset + 3] = Math.round((covered / totalSamples) * 255);
    }
  }
  return rgba;
}

const CRC_TABLE = new Uint32Array(256);
for (let index = 0; index < 256; index += 1) {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) {
    value = (value & 1) !== 0 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  }
  CRC_TABLE[index] = value >>> 0;
}

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuffer = Buffer.from(type, 'ascii');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 0);
  return Buffer.concat([length, typeBuffer, data, crc]);
}

function encodePng(size, rgba) {
  const stride = size * 4;
  const scanlines = Buffer.alloc((stride + 1) * size);
  for (let y = 0; y < size; y += 1) {
    scanlines[y * (stride + 1)] = 0;
    rgba.copy(
      scanlines,
      y * (stride + 1) + 1,
      y * stride,
      (y + 1) * stride,
    );
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(scanlines, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * Encodes a 32-bit bottom-up DIB (BITMAPINFOHEADER + BGRA pixels + AND mask),
 * the classic ICO payload used for sizes below 256px. Windows Explorer and
 * older icon consumers handle these without needing PNG decoding.
 */
function encodeDib(size, rgba) {
  const pixelBytes = size * size * 4;
  const maskRowBytes = Math.ceil(size / 32) * 4;
  const maskBytes = maskRowBytes * size;
  const dib = Buffer.alloc(40 + pixelBytes + maskBytes);
  dib.writeUInt32LE(40, 0);
  dib.writeInt32LE(size, 4);
  dib.writeInt32LE(size * 2, 8);
  dib.writeUInt16LE(1, 12);
  dib.writeUInt16LE(32, 14);
  dib.writeUInt32LE(0, 16);
  dib.writeUInt32LE(pixelBytes + maskBytes, 20);

  let pixelOffset = 40;
  for (let y = size - 1; y >= 0; y -= 1) {
    for (let x = 0; x < size; x += 1) {
      const source = (y * size + x) * 4;
      dib[pixelOffset] = rgba[source + 2];
      dib[pixelOffset + 1] = rgba[source + 1];
      dib[pixelOffset + 2] = rgba[source];
      dib[pixelOffset + 3] = rgba[source + 3];
      pixelOffset += 4;
    }
  }
  const maskOffset = 40 + pixelBytes;
  for (let row = 0; row < size; row += 1) {
    const y = size - 1 - row;
    const rowStart = maskOffset + row * maskRowBytes;
    for (let x = 0; x < size; x += 1) {
      const alpha = rgba[(y * size + x) * 4 + 3];
      if (alpha < 128) {
        dib[rowStart + (x >> 3)] |= 0x80 >> (x & 7);
      }
    }
  }
  return dib;
}

function encodeIco(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  const entries = [];
  let offset = 6 + images.length * 16;
  for (const image of images) {
    const entry = Buffer.alloc(16);
    entry[0] = image.size >= 256 ? 0 : image.size;
    entry[1] = image.size >= 256 ? 0 : image.size;
    entry[2] = 0;
    entry[3] = 0;
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(image.data.length, 8);
    entry.writeUInt32LE(offset, 12);
    entries.push(entry);
    offset += image.data.length;
  }
  return Buffer.concat([header, ...entries, ...images.map((image) => image.data)]);
}

mkdirSync(buildDir, { recursive: true });
mkdirSync(distDir, { recursive: true });

const iconPng = encodePng(512, renderRgba(512));
const icoImages = ICON_SIZES.map((size) => ({
  size,
  data:
    size >= 256
      ? encodePng(size, renderRgba(size))
      : encodeDib(size, renderRgba(size)),
}));
const iconIco = encodeIco(icoImages);

writeFileSync(join(buildDir, 'icon.png'), iconPng);
writeFileSync(join(buildDir, 'icon.ico'), iconIco);
copyFileSync(join(buildDir, 'icon.png'), join(distDir, 'icon.png'));

console.log(
  `LocalVeil desktop icon: build/icon.png (${iconPng.length} bytes), ` +
    `build/icon.ico (${iconIco.length} bytes, ` +
    `${ICON_SIZES.join('/')}px)`,
);
