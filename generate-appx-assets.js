const sharp = require('sharp');
const path = require('path');
const fs = require('fs');

const svgInputFile = './assets/icons/phyweb2.svg';
const mainPngFile = './assets/icons/phyweb.png';
const faviconIcoFile = './assets/favicons/phyweb.ico';
const splashBmpFile = './assets/splash.bmp';
const appxOutputDir = './assets/appx';

const SPLASH_WIDTH = 480;
const SPLASH_HEIGHT = 260;

const SVG_DENSITY = 600;
const MAIN_PNG_SIZE = 512;
const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256];
const TARGET_SIZES = [16, 24, 32, 48, 256];

const appxSizes = [
  // --- 1. Les bases obligatoires de l'AppX ---
  { name: 'StoreLogo.png', width: 50, height: 50 },
  { name: 'Square71x71Logo.png', width: 71, height: 71 },
  { name: 'Square150x150Logo.png', width: 150, height: 150 },
  { name: 'Wide310x150Logo.png', width: 310, height: 150 },
  { name: 'Square310x310Logo.png', width: 310, height: 310 },
  { name: 'SplashScreen.png', width: 620, height: 300 },
  { name: 'BadgeLogo.png', width: 24, height: 24 },
  { name: 'Square44x44Logo.png', width: 44, height: 44 },

  // --- 2. Variantes targetsize (standard, unplated et lightunplated) ---
  ...TARGET_SIZES.flatMap(size => [
    { name: `Square44x44Logo.targetsize-${size}.png`, width: size, height: size },
    { name: `Square44x44Logo.targetsize-${size}_altform-unplated.png`, width: size, height: size },
    { name: `Square44x44Logo.targetsize-${size}_altform-lightunplated.png`, width: size, height: size }
  ])
];

function buildIcoBuffer(entries) {
  const headerSize = 6;
  const dirEntrySize = 16;
  const count = entries.length;
  const header = Buffer.alloc(headerSize + dirEntrySize * count);

  header.writeUInt16LE(0, 0); // Reserved
  header.writeUInt16LE(1, 2); // Type: ICO
  header.writeUInt16LE(count, 4);

  let offset = header.length;
  entries.forEach(({ size, buffer }, index) => {
    const pos = headerSize + index * dirEntrySize;
    header.writeUInt8(size >= 256 ? 0 : size, pos);
    header.writeUInt8(size >= 256 ? 0 : size, pos + 1);
    header.writeUInt8(0, pos + 2); // Color palette
    header.writeUInt8(0, pos + 3); // Reserved
    header.writeUInt16LE(1, pos + 4); // Color planes
    header.writeUInt16LE(32, pos + 6); // Bits per pixel
    header.writeUInt32LE(buffer.length, pos + 8);
    header.writeUInt32LE(offset, pos + 12);
    offset += buffer.length;
  });

  return Buffer.concat([header, ...entries.map(e => e.buffer)]);
}

function buildBmpBuffer(rgbData, width, height) {
  const rowSize = Math.ceil((width * 3) / 4) * 4;
  const pixelArraySize = rowSize * height;
  const headerSize = 54;
  const buffer = Buffer.alloc(headerSize + pixelArraySize);

  // BITMAPFILEHEADER (14 octets)
  buffer.write('BM', 0, 2, 'ascii');
  buffer.writeUInt32LE(headerSize + pixelArraySize, 2);
  buffer.writeUInt32LE(0, 6);
  buffer.writeUInt32LE(headerSize, 10);

  // BITMAPINFOHEADER (40 octets)
  buffer.writeUInt32LE(40, 14);
  buffer.writeInt32LE(width, 18);
  buffer.writeInt32LE(height, 22);
  buffer.writeUInt16LE(1, 26); // Plans couleur
  buffer.writeUInt16LE(24, 28); // 24 bits par pixel (requis par NSIS BgImage)
  buffer.writeUInt32LE(0, 30); // BI_RGB (non compressé)
  buffer.writeUInt32LE(pixelArraySize, 34);
  buffer.writeInt32LE(2835, 38); // 72 DPI
  buffer.writeInt32LE(2835, 42);
  buffer.writeUInt32LE(0, 46);
  buffer.writeUInt32LE(0, 50);

  // Données pixels bottom-up en ordre BGR
  for (let y = 0; y < height; y++) {
    const srcRowOffset = (height - 1 - y) * width * 3;
    const dstRowOffset = headerSize + y * rowSize;
    for (let x = 0; x < width; x++) {
      const srcIdx = srcRowOffset + x * 3;
      const dstIdx = dstRowOffset + x * 3;
      buffer[dstIdx] = rgbData[srcIdx + 2];     // B
      buffer[dstIdx + 1] = rgbData[srcIdx + 1]; // G
      buffer[dstIdx + 2] = rgbData[srcIdx];     // R
    }
  }

  return buffer;
}

async function generatePortableSplashBmp() {
  const w = SPLASH_WIDTH;
  const h = SPLASH_HEIGHT;
  const logoSize = 96;

  const splashSvg = Buffer.from(`
    <svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg">
      <rect width="${w}" height="${h}" fill="#ffffff" />
      <rect x="0" y="0" width="${w}" height="5" fill="#0fbda3" />
      <rect x="0.5" y="0.5" width="${w - 1}" height="${h - 1}" fill="none" stroke="#cbd5e1" stroke-width="1" />
      <text x="${w / 2}" y="192" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="34" font-weight="700" fill="#1f2937">PhyWeb</text>
      <text x="${w / 2}" y="224" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="14" font-weight="400" fill="#64748b">Chargement en cours…</text>
    </svg>
  `);

  const logoPng = await renderSvg(logoSize, logoSize).toBuffer();

  const { data } = await sharp(splashSvg)
    .composite([
      {
        input: logoPng,
        top: 44,
        left: Math.round((w - logoSize) / 2)
      }
    ])
    .flatten({ background: '#ffffff' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  fs.writeFileSync(splashBmpFile, buildBmpBuffer(data, w, h));
}

function renderSvg(width, height) {
  return sharp(svgInputFile, { density: SVG_DENSITY })
    .resize({
      width,
      height,
      fit: 'contain',
      background: { r: 0, g: 0, b: 0, alpha: 0 }
    })
    .png();
}

async function main() {
  for (const dir of [path.dirname(mainPngFile), path.dirname(faviconIcoFile), appxOutputDir]) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  console.log(`Génération des icônes depuis ${svgInputFile}...`);

  // 1. Icône principale PNG
  await renderSvg(MAIN_PNG_SIZE, MAIN_PNG_SIZE).toFile(mainPngFile);
  console.log(`✅ Généré : ${mainPngFile} (${MAIN_PNG_SIZE}x${MAIN_PNG_SIZE})`);

  // 2. Favicon multi-résolutions ICO
  const icoEntries = await Promise.all(
    ICO_SIZES.map(async size => ({
      size,
      buffer: await renderSvg(size, size).toBuffer()
    }))
  );
  fs.writeFileSync(faviconIcoFile, buildIcoBuffer(icoEntries));
  console.log(`✅ Généré : ${faviconIcoFile} (${ICO_SIZES.join(', ')} px)`);

  // 3. Splash screen BMP 24-bit pour le portable NSIS
  await generatePortableSplashBmp();
  console.log(`✅ Généré : ${splashBmpFile} (${SPLASH_WIDTH}x${SPLASH_HEIGHT})`);

  // 4. Tous les assets AppX (23 fichiers)
  await Promise.all(
    appxSizes.map(async size => {
      await renderSvg(size.width, size.height).toFile(path.join(appxOutputDir, size.name));
      console.log(`✅ Généré : ${path.join(appxOutputDir, size.name)} (${size.width}x${size.height})`);
    })
  );

  console.log('Fin de la génération de toutes les icônes.');
}

main().catch(err => {
  console.error('❌ Erreur lors de la génération des icônes :', err);
  process.exit(1);
});
