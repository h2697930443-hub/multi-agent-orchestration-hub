import { mkdirSync, appendFileSync, readFileSync, existsSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dayKey = (ts) => {
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
export { dayKey };

/**
 * 归档：data/archive/<chatId>/<YYYY-MM-DD>.jsonl
 * 只追加、不重写，随时能 grep/统计，也能整段喂给模型。
 */
export class Archive {
  constructor(dir) {
    this.root = join(dir, 'archive');
    mkdirSync(this.root, { recursive: true });
  }

  dirOf(chatId) {
    const d = join(this.root, chatId);
    mkdirSync(d, { recursive: true });
    return d;
  }

  append(rec) {
    const file = join(this.dirOf(rec.chatId), `${dayKey(rec.ts)}.jsonl`);
    appendFileSync(file, JSON.stringify(rec) + '\n');
    return file;
  }

  chats() {
    if (!existsSync(this.root)) return [];
    return readdirSync(this.root, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
  }

  days(chatId) {
    const dir = join(this.root, chatId);
    if (!existsSync(dir)) return [];
    return readdirSync(dir).filter((f) => f.endsWith('.jsonl')).map((f) => f.replace(/\.jsonl$/, '')).sort();
  }

  readDay(chatId, day) {
    const file = join(this.root, chatId, `${day}.jsonl`);
    if (!existsSync(file)) return [];
    return readFileSync(file, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => {
        try {
          return JSON.parse(l);
        } catch {
          return null;
        }
      })
      .filter(Boolean);
  }

  /** 某天全群记录，按时间正序。 */
  readDayAll(day, chatIds = null) {
    const ids = chatIds ?? this.chats();
    return ids
      .flatMap((c) => this.readDay(c, day).map((r) => ({ ...r, chatId: r.chatId ?? c })))
      .sort((a, b) => a.ts - b.ts);
  }

  /** 群名映射（data/chats.json，由 `npm run chats` 写入）。 */
  chatNames() {
    try {
      return JSON.parse(readFileSync(join(this.root, '..', 'chats.json'), 'utf8'));
    } catch {
      return {};
    }
  }

  saveChatNames(map) {
    writeFileSync(join(this.root, '..', 'chats.json'), JSON.stringify(map, null, 2));
  }
}
