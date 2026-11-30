/*
 * codec.js — 文字列の変換（LAB の「変換」で使用）
 * DOM に触らない純粋な関数だけなので、Node でもそのままテストできます。
 * どの変換も UTF-8 として扱うので、日本語や絵文字もそのまま通せます。
 */

const encoder = new TextEncoder();
const strictDecoder = new TextDecoder('utf-8', { fatal: true });

export class CodecError extends Error {}

function bytesToText(bytes, what) {
  try {
    return strictDecoder.decode(bytes);
  } catch (error) {
    throw new CodecError(`${what}としては読めましたが、中身が UTF-8 の文字列ではありません。`);
  }
}

function base64ToBytes(input) {
  let text = String(input).replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  if (!text) return new Uint8Array();
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(text) || text.length % 4 === 1) {
    throw new CodecError('Base64 として解釈できません。使える文字は A–Z a–z 0–9 + / = です。');
  }
  while (text.length % 4) text += '=';
  let binary;
  try {
    binary = atob(text);
  } catch (error) {
    throw new CodecError('Base64 として解釈できません。');
  }
  return Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
}

function bytesToBase64(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const HTML_NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

export const CODECS = {
  base64: {
    label: 'Base64',
    encode: (text) => bytesToBase64(encoder.encode(text)),
    decode: (text) => bytesToText(base64ToBytes(text), 'Base64 ')
  },

  url: {
    label: 'URL エンコード',
    encode: (text) => encodeURIComponent(text),
    decode: (text) => {
      try {
        return decodeURIComponent(String(text).replace(/\+/g, ' '));
      } catch (error) {
        throw new CodecError('URL エンコードとして解釈できません。% の後ろは 16 進数 2 桁である必要があります。');
      }
    }
  },

  hex: {
    label: '16進数 (Hex)',
    encode: (text) => Array.from(encoder.encode(text), (byte) => byte.toString(16).padStart(2, '0')).join(''),
    decode: (text) => {
      const digits = String(text).replace(/0x/gi, '').replace(/[\s,:]+/g, '');
      if (!digits) return '';
      if (!/^[0-9a-fA-F]+$/.test(digits) || digits.length % 2) {
        throw new CodecError('16 進数として解釈できません。0–9 と a–f を偶数桁で入力してください。');
      }
      const bytes = new Uint8Array(digits.length / 2);
      for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(digits.slice(i * 2, i * 2 + 2), 16);
      return bytesToText(bytes, '16 進数');
    }
  },

  binary: {
    label: '2進数',
    encode: (text) => Array.from(encoder.encode(text), (byte) => byte.toString(2).padStart(8, '0')).join(' '),
    decode: (text) => {
      const bits = String(text).replace(/\s+/g, '');
      if (!bits) return '';
      if (!/^[01]+$/.test(bits) || bits.length % 8) {
        throw new CodecError('2 進数として解釈できません。0 と 1 を 8 桁ずつ入力してください。');
      }
      const bytes = new Uint8Array(bits.length / 8);
      for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(bits.slice(i * 8, i * 8 + 8), 2);
      return bytesToText(bytes, '2 進数');
    }
  },

  rot13: {
    label: 'ROT13',
    encode: (text) => String(text).replace(/[a-zA-Z]/g, (ch) => {
      const base = ch <= 'Z' ? 65 : 97;
      return String.fromCharCode(((ch.charCodeAt(0) - base + 13) % 26) + base);
    }),
    decode: (text) => CODECS.rot13.encode(text)
  },

  html: {
    label: 'HTML エスケープ',
    encode: (text) => String(text).replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch]),
    decode: (text) => String(text).replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (match, body) => {
      if (body[0] !== '#') return Object.prototype.hasOwnProperty.call(HTML_NAMED, body) ? HTML_NAMED[body] : match;
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : match;
    })
  }
};

/**
 * @param {'base64'|'url'|'hex'|'binary'|'rot13'|'html'} type
 * @param {'encode'|'decode'} direction
 */
export function convert(type, direction, text) {
  const codec = CODECS[type];
  if (!codec) throw new CodecError(`未対応の方式です: ${type}`);
  return codec[direction](String(text));
}
