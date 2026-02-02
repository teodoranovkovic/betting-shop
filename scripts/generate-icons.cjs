const fs = require('fs');
const path = require('path');

const { PNG } = require('pngjs');
const { Ico, IcoImage } = require('@fiahfy/ico');
const { Icns, IcnsImage } = require('@fiahfy/icns');

const ROOT = path.resolve(__dirname, '..');
const ASSETS_DIR = path.join(ROOT, 'electron', 'assets');

const INPUT_PNG = path.join(ASSETS_DIR, 'icon.png');
const OUTPUT_ICO = path.join(ASSETS_DIR, 'icon.ico');
const OUTPUT_ICNS = path.join(ASSETS_DIR, 'icon.icns');

function resizeNearest(srcPng, destSize) {
  const { width: srcW, height: srcH, data: src } = srcPng;

  const dest = new PNG({ width: destSize, height: destSize });
  const dst = dest.data;

  for (let y = 0; y < destSize; y += 1) {
    const srcY = Math.floor((y * srcH) / destSize);
    for (let x = 0; x < destSize; x += 1) {
      const srcX = Math.floor((x * srcW) / destSize);

      const srcIdx = (srcY * srcW + srcX) * 4;
      const dstIdx = (y * destSize + x) * 4;

      dst[dstIdx] = src[srcIdx];
      dst[dstIdx + 1] = src[srcIdx + 1];
      dst[dstIdx + 2] = src[srcIdx + 2];
      dst[dstIdx + 3] = src[srcIdx + 3];
    }
  }

  return dest;
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function main() {
  if (!fs.existsSync(INPUT_PNG)) {
    console.error(`Missing input icon: ${INPUT_PNG}`);
    process.exit(1);
  }

  ensureDir(ASSETS_DIR);

  const inputBuf = fs.readFileSync(INPUT_PNG);
  const src = PNG.sync.read(inputBuf);

  if (src.width !== src.height) {
    console.warn(`icon.png is not square (${src.width}x${src.height}); icons may look off.`);
  }

  // Windows .ico supported sizes per @fiahfy/ico
  const icoSizes = [16, 24, 32, 48, 64, 128, 256];
  const ico = new Ico();

  for (const size of icoSizes) {
    const resized = resizeNearest(src, size);
    const pngBuf = PNG.sync.write(resized);
    ico.append(IcoImage.fromPNG(pngBuf));
  }

  fs.writeFileSync(OUTPUT_ICO, ico.data);

  // macOS .icns PNG-based types
  const icns = new Icns();
  const icnsEntries = [
    { size: 16, osType: 'icp4' },
    { size: 32, osType: 'icp5' },
    { size: 64, osType: 'icp6' },
    { size: 128, osType: 'ic07' },
    { size: 256, osType: 'ic08' },
    { size: 512, osType: 'ic09' },
    { size: 1024, osType: 'ic10' },
  ];

  for (const { size, osType } of icnsEntries) {
    const resized = resizeNearest(src, size);
    const pngBuf = PNG.sync.write(resized);
    icns.append(IcnsImage.fromPNG(pngBuf, osType));
  }

  fs.writeFileSync(OUTPUT_ICNS, icns.data);

  console.log('✅ Generated icons:');
  console.log(`- ${path.relative(ROOT, OUTPUT_ICO)}`);
  console.log(`- ${path.relative(ROOT, OUTPUT_ICNS)}`);
}

main();
