import * as fs from 'node:fs';
import * as path from 'node:path';
import { State, createEmptyState } from '../shared/types';
import { normalizeStateWithReport, repairNotice, serializeState } from '../shared/state';

export const DATA_FILE_NAME = 'budget.json';

export interface LoadResult {
  state: State;
  /** Set when the file was unreadable or needed repair, so the UI can say what happened. */
  notice?: string;
}

let tempCounter = 0;

export class Store {
  private readonly dir: string;
  private readonly file: string;

  constructor(dir: string) {
    this.dir = dir;
    this.file = path.join(dir, DATA_FILE_NAME);
  }

  get filePath(): string {
    return this.file;
  }

  load(): LoadResult {
    let raw: string;
    try {
      raw = fs.readFileSync(this.filePath, 'utf8');
    } catch (error) {
      if (isMissingFile(error)) return { state: createEmptyState() };
      throw error;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (error) {
      this.preserveRaw('.corrupt');
      const reason = error instanceof Error ? error.message : String(error);
      console.error(`Ignoring unreadable budget file (${reason}); backup kept at ${this.backupPath('.corrupt')}`);
      return {
        state: createEmptyState(),
        notice: 'Файл данных был повреждён и прочитан как пустой бюджет. Оригинал сохранён в budget.json.corrupt.'
      };
    }

    const { state, report } = normalizeStateWithReport(parsed);
    const notice = repairNotice(report);
    if (notice) this.preserveRaw('.repaired');
    return notice ? { state, notice } : { state };
  }

  /** Writes through a unique temp file and fsyncs before the rename, so a crash cannot leave a half file. */
  save(state: State): void {
    fs.mkdirSync(this.dir, { recursive: true });
    tempCounter += 1;
    const tempPath = `${this.filePath}.tmp-${process.pid}-${tempCounter}`;
    const handle = fs.openSync(tempPath, 'w');
    try {
      fs.writeFileSync(handle, serializeState(state), 'utf8');
      fs.fsyncSync(handle);
    } finally {
      fs.closeSync(handle);
    }
    try {
      fs.renameSync(tempPath, this.filePath);
    } catch (error) {
      fs.rmSync(tempPath, { force: true });
      throw error;
    }
  }

  private backupPath(suffix: string): string {
    return `${this.filePath}${suffix}-${Date.now()}`;
  }

  /**
   * Copies the original bytes aside before we replace the file with a repaired (or empty) state.
   * A failed copy leaves the original untouched, so nothing is destroyed silently.
   */
  private preserveRaw(suffix: string): void {
    const backupPath = this.backupPath(suffix);
    try {
      fs.copyFileSync(this.filePath, backupPath);
    } catch (error) {
      console.error(`Could not preserve the data file at ${backupPath}:`, error);
    }
  }
}

function isMissingFile(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: string }).code === 'ENOENT';
}
