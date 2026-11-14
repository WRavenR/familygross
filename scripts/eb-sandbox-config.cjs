// Конфиг для сборки в песочнице этой машины: тот же electron-builder.config.js,
// но каталог вывода и иконка — вне репозитория.
//
// Причина: makensis и 7za запускаются как дочерние процессы и в песочнице не могут
// открыть файлы, лежащие в рабочей папке репозитория (файлы получают пустой ACL),
// поэтому временный NSIS-архив, готовый installer и .ico для NSIS берутся за пределы репозитория.
//
// Запуск:
//   $env:FG_OUTPUT_DIR = "$env:LOCALAPPDATA\FamilyGross-release"   # TODO: реальный путь берётся из .env
//   node --require ./scripts/eb-unlink-shim.cjs node_modules/electron-builder/out/cli/cli.js --win --config scripts/eb-sandbox-config.cjs
const fs = require('fs');
const path = require('path');

const base = require('../electron-builder.config.js');
const outDir = process.env.FG_OUTPUT_DIR || 'release';

let iconPath = path.join(process.cwd(), 'build', 'icon.ico');
if (process.env.FG_OUTPUT_DIR) {
  fs.mkdirSync(outDir, { recursive: true });
  const outsideIcon = path.join(outDir, 'icon.ico');
  fs.copyFileSync(iconPath, outsideIcon);
  iconPath = outsideIcon;
  process.env.FG_ICON_PATH = outsideIcon;
}

module.exports = {
  ...base,
  directories: { ...base.directories, output: outDir },
};
