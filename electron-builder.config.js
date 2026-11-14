// Конфигурация electron-builder для Family Gross.
// Вызывается из `npm run dist` (см. package.json). Даёт два артефакта:
//   release/FamilyGross-<version>-x64.exe       portable (один файл, без установки)
//   release/FamilyGross-<version>-x64-setup.exe NSIS-установщик (установка в каталог,
//   ярлыки, запись в «Приложения и возможности» Windows, uninstaller)
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

// Electron при распаковке кладёт в win-unpacked два больших файла лицензий
// (LICENSE.electron.txt и LICENSES.chromium.html). 7za, которой portable-таргет
// упаковывает win-unpacked в один exe, на этих файлах в этом окружении даёт
// «Cannot open» и сборка падает. Файлы не нужны для работы приложения:
// тексты лицензий остаются в node_modules/electron. Поэтому убираем их до упаковки.
async function removeElectronLicenseFiles(extractResult) {
  const dir = extractResult.appOutDir;
  for (const name of ['LICENSE.electron.txt', 'LICENSES.chromium.html']) {
    const p = path.join(dir, name);
    if (fs.existsSync(p)) fs.rmSync(p);
  }
}

// signAndEditExecutable: false — electron-builder не скачивает winCodeSign (в этом окружении
// его распаковка падает на симлинках). Иконку приложения и строки версии в exe ставит rcedit
// напрямую: файл exe правится до упаковки таргета, поэтому иконка попадает и в portable,
// и в установщик, и в установленное приложение (ярлыки берут иконку из exe).
async function editExecutableResources(context) {
  const exePath = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.exe`);
  // FG_ICON_PATH ставит scripts/eb-sandbox-config.cjs: в песочнице rcedit тоже не читает
  // файлы из рабочей папки, поэтому иконка берется из копии вне репозитория.
  const iconPath = process.env.FG_ICON_PATH || path.join(process.cwd(), 'build', 'icon.ico');
  const rcedit = path.join(process.cwd(), 'node_modules', 'rcedit', 'bin', 'rcedit-x64.exe');
  if (!fs.existsSync(exePath) || !fs.existsSync(iconPath) || !fs.existsSync(rcedit)) {
    console.warn(`rcedit: пропускаю правку exe (${exePath}); нужен build/icon.ico и node_modules/rcedit`);
    return;
  }
  await new Promise((resolve, reject) => {
    execFile(
      rcedit,
      [
        exePath,
        '--set-icon', iconPath,
        '--set-version-string', 'FileDescription', 'Семейный бюджет',
        '--set-version-string', 'ProductName', 'Семейный бюджет',
        '--set-version-string', 'CompanyName', 'FamilyGross',
        '--set-version-string', 'LegalCopyright', 'FamilyGross',
      ],
      // Рублёвка в ASCII-аргументах надёжнее: Windows кодировку аргументов rcedit не гарантирует,
      // поэтому FileDescription задаётся текстом, а не символом валюты.
      { windowsHide: true },
      (err, stdout, stderr) => {
        if (err) reject(new Error(`rcedit не смог править exe: ${err.message}${stderr ? `\n${stderr}` : ''}`));
        else resolve();
      },
    );
  });
}

module.exports = {
  appId: 'com.familygross.app',
  productName: 'Family Gross',
  directories: { output: 'release' },
  // dist/win-unpacked — след предыдущей сборки, вглубь пакета оно не нужно:
  // иначе app.asar раздувается до сотен мегабайт.
  files: ['dist/**/*', '!dist/win-unpacked/**', 'src/renderer/index.html', 'src/renderer/styles.css', 'package.json'],
  afterExtract: removeElectronLicenseFiles,
  afterPack: editExecutableResources,
  win: {
    // Иконка для установщика (NSIS MUI_ICON/MUI_UNICON) и для exe — build/icon.ico.
    // .ico собирается scripts/make-icon.ps1 + scripts/make-icon-ico.mjs из DIB-записей:
    // makensis читает ICO только как BMP/DIB и отвергает PNG-записи.
    icon: 'build/icon.ico',
    target: [{ target: 'portable', arch: ['x64'] }, { target: 'nsis', arch: ['x64'] }],
    // winCodeSign в этом окружении не распаковывается (симлинки), подпись не ставим.
    // Иконку и метаданные exe правит rcedit в afterPack.
    signAndEditExecutable: false,
  },
  portable: {
    artifactName: 'FamilyGross-${version}-x64.exe',
  },
  nsis: {
    artifactName: 'FamilyGross-${version}-x64-setup.exe',
    // Ассистент установки: страницы приветствия, выбор каталога, прогресс, «Запустить после установки».
    oneClick: false,
    allowToChangeInstallationDirectory: true,
    createDesktopShortcut: true,
    createStartMenuShortcut: true,
    shortcutName: 'Семейный бюджет',
    // Имя в «Приложения и возможности» Windows — по-русски, с версией.
    uninstallDisplayName: 'Семейный бюджет ${version}',
    runAfterFinish: true,
    // Установка в каталог пользователя (без запроса администратора), удаление — через
    // «Приложения и возможности» или Uninstall.exe.
    perMachine: false,
    // Данные бюджета (%APPDATA%/Family Gross) при удалении сохраняются: это файл пользователя,
    // его не удаляет ни установщик, ни uninstaller.
    deleteAppDataOnUninstall: false,
    // Интерфейс установщика на русском.
    installerLanguages: ['ru_RU'],
    multiLanguageInstaller: false,
    language: '1049', // LCID ru_RU — строки версии exe тоже под русскую локаль
  },
};
