// Собирает build/icon.ico из DIB-иконок, нарисованных scripts/make-icon.ps1.
// Запуск: node scripts/make-icon-ico.mjs
//
// makensis (NSIS) читает .ico только как BMP/DIB-записи, PNG-записи в ICO он отвергает
// («unable to read icon from file»). Поэтому внутри ICO лежат BMP-записи:
// BITMAPINFOHEADER с biHeight = 2*высота (высота удваивается: пиксели + AND-масша) + пиксели + маска.
import { readFileSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const sizes = [256, 48, 32, 16];
const dibDir = join(process.cwd(), 'tmp', 'icon');
const outDir = join(process.cwd(), 'build');
mkdirSync(outDir, { recursive: true });

const images = [];
for (const size of sizes) {
  const file = join(dibDir, `icon-${size}.dib`);
  if (!existsSync(file)) {
    console.error(`Нет ${file}. Сначала выполните: npm run icon`);
    process.exit(1);
  }
  const raw = readFileSync(file);
  const headerSize = raw.readUInt32LE(0);
  if (headerSize !== 40) {
    console.error(`${file}: неожидан header BMP (ожидаем BITMAPINFOHEADER, получен ${headerSize})`);
    process.exit(1);
  }
  const width = raw.readUInt32LE(4);
  const height = raw.readUInt32LE(8);
  const bpp = raw.readUInt16LE(14); // planes на 12, bit count на 14
  // scripts/make-icon.ps1 уже пишет biHeight = 2*size (пиксели + AND-масша в конце файла).
  if (width !== size || height !== size * 2 || bpp !== 32) {
    console.error(`${file}: не соответствует размеру ${size} (width=${width}, height=${height}, bpp=${bpp})`);
    process.exit(1);
  }
  const pixelsMin = 40 + size * size * 4;
  if (raw.length < pixelsMin) {
    console.error(`${file}: длина ${raw.length} меньше, чем нужно для ${size}x${size} в 32 bpp`);
    process.exit(1);
  }
  images.push({ size, data: raw });
}

// ICONDIR = 6 байта (reserved, type, count), дальше идут ICONDIRENTRY по 16 байт.
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0); // reserved
header.writeUInt16LE(1, 2); // type = icon
header.writeUInt16LE(images.length, 4);

let offset = 6 + 16 * images.length;
const entries = [];
const bodies = [];
for (const image of images) {
  const entry = Buffer.alloc(16);
  // Для 256px ширина и высота записываются как 0.
  entry.writeUInt8(image.size >= 256 ? 0 : image.size, 0);
  entry.writeUInt8(image.size >= 256 ? 0 : image.size, 1);
  entry.writeUInt16LE(0, 2); // цвета палитры: 0 = «достаточно для bpp»
  entry.writeUInt16LE(1, 4); // planes
  entry.writeUInt16LE(32, 6); // bit count
  entry.writeUInt32LE(image.data.length, 8);
  entry.writeUInt32LE(offset, 12);
  entries.push(entry);
  bodies.push(image.data);
  offset += image.data.length;
}

const ico = Buffer.concat([header, ...entries, ...bodies]);
const out = join(outDir, 'icon.ico');
writeFileSync(out, ico);
console.log(`создан ${out}: ${ico.length} байт, записей ${images.length} (${images.map((i) => i.size).join(', ')})`);
