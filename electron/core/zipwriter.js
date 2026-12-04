'use strict';

// 极简流式 zip 写入器
//
// 为什么不用 adm-zip 写：它把所有文件读进内存、最后一次性同步压缩写出，
// 导出几百 MB 的整合包时主进程会卡死、进度条也不动。这里一个文件一个文件
// 地压、边压边落盘，导出大包时界面还能动，进度也准。
//
// 支持范围：deflate / store、UTF-8 文件名（bit 11）、中央目录、EOCD。
// 不写 zip64 —— 单个包超过 4GB 会直接报错，正常整合包到不了。

const fs = require('fs');
const zlib = require('zlib');

const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();

function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = (c >>> 8) ^ CRC_TABLE[(c ^ buf[i]) & 0xff];
  return (c ^ -1) >>> 0;
}

function dosTime(d) {
  const date = d instanceof Date && !isNaN(d) ? d : new Date();
  const y = Math.max(1980, date.getFullYear());
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1),
    date: ((y - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

class ZipWriter {
  constructor(file) {
    this.file = file;
    this.out = fs.createWriteStream(file);
    this.entries = [];
    this.offset = 0;
    this.failed = null;
    this.out.on('error', (e) => { this.failed = e; });
  }

  _write(buf) {
    return new Promise((resolve, reject) => {
      if (this.failed) return reject(this.failed);
      this.offset += buf.length;
      if (this.out.write(buf)) resolve();
      else this.out.once('drain', resolve);
    });
  }

  /** 加一个内存里的文件（比如 manifest.json） */
  async addBuffer(name, data, mtime) {
    const raw = Buffer.isBuffer(data) ? data : Buffer.from(String(data), 'utf8');
    const packed = await new Promise((res, rej) => {
      zlib.deflateRaw(raw, { level: 6 }, (e, out) => (e ? rej(e) : res(out)));
    });
    const useDeflate = packed.length < raw.length;
    const body = useDeflate ? packed : raw;
    const method = useDeflate ? 8 : 0;
    const crc = crc32(raw);
    const { time, date } = dosTime(mtime);
    const nameBuf = Buffer.from(name.replace(/\\/g, '/'), 'utf8');

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);   // UTF-8 文件名
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);

    const headOffset = this.offset;
    await this._write(local);
    await this._write(nameBuf);
    await this._write(body);

    this.entries.push({ nameBuf, method, time, date, crc, csize: body.length, usize: raw.length, offset: headOffset });
    return body.length;
  }

  async addFile(name, absPath, mtime) {
    if (this.offset > 0xffffffff - 0x100000) throw new Error('整合包超过 4GB，暂不支持');
    const [data, st] = await Promise.all([fs.promises.readFile(absPath), fs.promises.stat(absPath).catch(() => null)]);
    return this.addBuffer(name, data, (mtime || (st && st.mtime)) || new Date());
  }

  async close() {
    const cdStart = this.offset;
    for (const e of this.entries) {
      const h = Buffer.alloc(46);
      h.writeUInt32LE(0x02014b50, 0);
      h.writeUInt16LE(20, 4);
      h.writeUInt16LE(20, 6);
      h.writeUInt16LE(0x0800, 8);
      h.writeUInt16LE(e.method, 10);
      h.writeUInt16LE(e.time, 12);
      h.writeUInt16LE(e.date, 14);
      h.writeUInt32LE(e.crc, 16);
      h.writeUInt32LE(e.csize, 20);
      h.writeUInt32LE(e.usize, 24);
      h.writeUInt16LE(e.nameBuf.length, 28);
      h.writeUInt16LE(0, 30);
      h.writeUInt16LE(0, 32);
      h.writeUInt16LE(0, 34);
      h.writeUInt16LE(0, 36);
      h.writeUInt32LE(0, 38);
      h.writeUInt32LE(e.offset, 42);
      await this._write(h);
      await this._write(e.nameBuf);
    }
    const cdSize = this.offset - cdStart;
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(0, 4);
    end.writeUInt16LE(0, 6);
    end.writeUInt16LE(this.entries.length, 8);
    end.writeUInt16LE(this.entries.length, 10);
    end.writeUInt32LE(cdSize, 12);
    end.writeUInt32LE(cdStart, 16);
    end.writeUInt16LE(0, 20);
    await this._write(end);

    await new Promise((resolve, reject) => {
      this.out.end(() => resolve());
      this.out.once('error', reject);
    });
    if (this.failed) throw this.failed;
    return this.entries.length;
  }
}

module.exports = { ZipWriter, crc32 };
