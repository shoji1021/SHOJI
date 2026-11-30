/*
 * gas-mock.mjs — Google Apps Script の実行環境を、テスト用に最小限まねたもの
 *
 * gas/Code.gs をそのまま読み込み、SpreadsheetApp などのサービスを偽物に差し替えて動かします。
 * 本物の Apps Script で動くことまでは保証できませんが、受付の判断・入力チェック・無害化といった
 * 「自分たちで書いたロジック」は、ここで実際に実行して確かめられます。
 *
 * セルへの書き込みは、スプレッドシートと同じ解釈をまねています:
 *   "=..." で始まる文字列 → 数式として保存される（{ formula: ... }）
 *   "'..." で始まる文字列 → 先頭の ' が外れ、ただの文字列として保存される
 */
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const CODE_PATH = fileURLToPath(new URL('../../gas/Code.gs', import.meta.url));

export function createGas({ ownerEmail = 'owner@example.com', startAt = Date.UTC(2026, 10, 30, 3, 0, 0) } = {}) {
  let clock = startAt;
  const RealDate = Date;

  const state = {
    sheets: new Map(),
    mails: [],
    props: {},
    toasts: [],
    errors: [],
    timeZone: null,
    lockBusy: false,
    mailFails: false
  };

  /* ---------- 時計（テストから進められる） ---------- */
  class FakeDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(clock); else super(...args);
    }
    static now() { return clock; }
  }

  /* ---------- スプレッドシート ---------- */
  const store = (value) => {
    if (typeof value === 'string') {
      if (value.startsWith('=')) return { formula: value };
      if (value.startsWith("'")) return value.slice(1);
    }
    return value;
  };

  class Range {
    constructor(sheet, row, col, numRows = 1, numCols = 1) {
      Object.assign(this, { sheet, row, col, numRows, numCols });
    }
    setValues(values) {
      for (let r = 0; r < this.numRows; r++) {
        for (let c = 0; c < this.numCols; c++) this.sheet.setCell(this.row + r, this.col + c, values[r][c]);
      }
      return this;
    }
    setValue(value) {
      for (let r = 0; r < this.numRows; r++) {
        for (let c = 0; c < this.numCols; c++) this.sheet.setCell(this.row + r, this.col + c, value);
      }
      return this;
    }
    getValues() {
      return Array.from({ length: this.numRows }, (_, r) =>
        Array.from({ length: this.numCols }, (_, c) => this.sheet.getCell(this.row + r, this.col + c)));
    }
    getValue() { return this.sheet.getCell(this.row, this.col); }
    getRow() { return this.row; }
    getLastRow() { return this.row + this.numRows - 1; }
    getColumn() { return this.col; }
    getLastColumn() { return this.col + this.numCols - 1; }
    getSheet() { return this.sheet; }
    setDataValidation(rule) { this.sheet.validations.push({ row: this.row, col: this.col, numRows: this.numRows, rule }); return this; }
    setNumberFormat() { return this; }
    setFontWeight() { return this; }
    setBackground() { return this; }
    setFontColor() { return this; }
    setWrap() { return this; }
    setVerticalAlignment() { return this; }
    createTextFinder(text) {
      const range = this;
      let entire = false;
      return {
        matchEntireCell(flag) { entire = flag; return this; },
        findNext() {
          for (let r = 0; r < range.numRows; r++) {
            for (let c = 0; c < range.numCols; c++) {
              const cell = String(range.sheet.getCell(range.row + r, range.col + c));
              if (entire ? cell === text : cell.includes(text)) return new Range(range.sheet, range.row + r, range.col + c);
            }
          }
          return null;
        }
      };
    }
  }

  class Sheet {
    constructor(name) {
      this.name = name;
      this.cells = [];
      this.validations = [];
      this.frozenRows = 0;
      this.widths = {};
      this.rules = [];
    }
    setCell(row, col, value) {
      while (this.cells.length < row) this.cells.push([]);
      this.cells[row - 1][col - 1] = store(value);
    }
    getCell(row, col) {
      const value = (this.cells[row - 1] || [])[col - 1];
      return value === undefined ? '' : value;
    }
    getName() { return this.name; }
    getLastRow() {
      for (let r = this.cells.length; r >= 1; r--) {
        if ((this.cells[r - 1] || []).some((value) => value !== undefined && value !== '')) return r;
      }
      return 0;
    }
    getMaxRows() { return Math.max(1000, this.cells.length); }
    getRange(row, col, numRows = 1, numCols = 1) { return new Range(this, row, col, numRows, numCols); }
    setFrozenRows(count) { this.frozenRows = count; }
    setColumnWidth(col, width) { this.widths[col] = width; }
    setConditionalFormatRules(rules) { this.rules = rules; }
  }

  const spreadsheet = {
    getSheetByName: (name) => state.sheets.get(name) || null,
    insertSheet: (name) => { const sheet = new Sheet(name); state.sheets.set(name, sheet); return sheet; },
    setSpreadsheetTimeZone: (zone) => { state.timeZone = zone; },
    getUrl: () => 'https://docs.google.com/spreadsheets/d/TEST/edit',
    toast: (message) => { state.toasts.push(message); }
  };

  const chain = () => new Proxy({}, { get: (target, key) => (key === 'build' ? () => ({ built: true }) : () => chain()) });

  /* ---------- そのほかのサービス ---------- */
  const cacheEntries = new Map();
  const cache = {
    get(key) {
      const entry = cacheEntries.get(key);
      if (!entry || entry.expires <= clock) { cacheEntries.delete(key); return null; }
      return entry.value;
    },
    put(key, value, ttlSeconds = 600) {
      cacheEntries.set(key, { value: String(value), expires: clock + ttlSeconds * 1000 });
    },
    getAll(keys) {
      const found = {};
      for (const key of keys) { const value = cache.get(key); if (value !== null) found[key] = value; }
      return found;
    }
  };

  const digest = (algorithm, text) => Array.from(createHash(algorithm).update(String(text), 'utf8').digest(), (byte) => (byte > 127 ? byte - 256 : byte));

  const formatDate = (date, timeZone, format) => {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
    }).formatToParts(date).map((part) => [part.type, part.value]));
    return format.replace('yyyy', parts.year).replace('MM', parts.month).replace('dd', parts.day)
      .replace('HH', parts.hour).replace('mm', parts.minute).replace('ss', parts.second);
  };

  const sandbox = {
    Date: FakeDate,
    console: { log() {}, warn() {}, error: (...args) => state.errors.push(args.join(' ')) },
    SpreadsheetApp: {
      getActiveSpreadsheet: () => spreadsheet,
      newDataValidation: chain,
      newConditionalFormatRule: chain,
      getUi: () => ({ createMenu: chain })
    },
    CacheService: { getScriptCache: () => cache },
    LockService: {
      getScriptLock: () => ({
        waitLock() { if (state.lockBusy) throw new Error('lock timeout'); },
        releaseLock() {}
      })
    },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (key) => (key in state.props ? state.props[key] : null) }) },
    MailApp: {
      sendEmail(message) {
        if (state.mailFails) throw new Error('mail quota exceeded');
        state.mails.push(JSON.parse(JSON.stringify(message)));
      },
      getRemainingDailyQuota: () => 100
    },
    Session: { getEffectiveUser: () => ({ getEmail: () => ownerEmail }) },
    Utilities: {
      getUuid: () => randomUUID(),
      DigestAlgorithm: { SHA_256: 'sha256' },
      Charset: { UTF_8: 'utf8' },
      computeDigest: (algorithm, text) => digest(algorithm, text),
      formatDate
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: (text) => ({
        text,
        mimeType: null,
        setMimeType(type) { this.mimeType = type; return this; },
        getContent() { return this.text; }
      })
    }
  };

  const context = vm.createContext(sandbox);
  vm.runInContext(readFileSync(CODE_PATH, 'utf8'), context, { filename: 'Code.gs' });

  /** 別の実行環境で作られたオブジェクトを、比較しやすい普通のオブジェクトに直す */
  const plain = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));

  return {
    context,
    state,
    plain,
    advance(ms) { clock += ms; },
    now: () => clock,
    sheet: () => state.sheets.get(context.CONFIG.SHEET_NAME) || null,
    /** サイトのフォームと同じ形で送信する */
    post(payload) {
      const body = typeof payload === 'string' ? payload : JSON.stringify(payload);
      const output = context.doPost({ postData: { contents: body, type: 'text/plain' } });
      return { ...JSON.parse(output.getContent()), mimeType: output.mimeType };
    },
    get(parameter = {}) {
      return JSON.parse(context.doGet({ parameter }).getContent());
    }
  };
}

/** そのまま送れば受け付けられる、正しい入力の見本 */
export function validPayload(overrides = {}) {
  return {
    category: 'web',
    name: '山田 太郎',
    email: 'taro@example.com',
    organization: '株式会社サンプル',
    url: 'https://example.com/',
    budget: '5万円くらい／来月末まで',
    message: 'コーポレートサイトの制作をお願いしたいです。',
    consent: true,
    hp: '',
    elapsedMs: 12000,
    ...overrides
  };
}
