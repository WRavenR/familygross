// Shim для сборки portable exe (npm run dist).
//
// В этом окружении файл-песочница не даёт процессу electron-builder удалить
// временный архив release/*.nsis.7z после того, как makensis его использовал:
// unlink даёт EPERM. Эта ошибка удаления бросается в finally внутри
// NsisTarget.finishBuild и маскирует настоящую причину падения сборки
// (например, «NSIS не скачан»). Shim молча игнорирует EPERM только на
// временных NSIS-архивах, поэтому:
//   - если сборка реально успешна — exe остаётся, сборка завершается кодом 0;
//   - если сборка упала — мы видим настоящую причину, а не EPERM на мусоре.
// NSIS-архив — промежуточный файл, лишний файл потом удаляется PowerShell.
const fs = require('node:fs');
const fsp = require('node:fs/promises');

function isNsisArchive(path) {
  return typeof path === 'string' && path.endsWith('.nsis.7z');
}

function ignoreNsisEperm(error) {
  return isNsisArchive(error.path) && error.code === 'EPERM';
}

const originalPromiseUnlink = fsp.unlink;
fsp.unlink = async function (path) {
  try {
    return await originalPromiseUnlink.call(this, path);
  } catch (error) {
    if (ignoreNsisEperm(error)) return undefined;
    throw error;
  }
};

const originalUnlinkSync = fs.unlinkSync;
fs.unlinkSync = function (path) {
  try {
    return originalUnlinkSync.call(this, path);
  } catch (error) {
    if (ignoreNsisEperm(error)) return undefined;
    throw error;
  }
};

const originalUnlink = fs.unlink;
fs.unlink = function (path, callback) {
  return originalUnlink.call(this, path, (error) => {
    if (error && ignoreNsisEperm(error)) return callback(null);
    callback(error);
  });
};
