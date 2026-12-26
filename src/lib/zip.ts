// 이 파일이 하는 일: 파일 여러 개를 zip 하나로 묶기 (압축은 하지 않는다 — 사진은 이미 압축돼 있고 글은 작다)
// 백업에만 쓰는 작은 기능이라 라이브러리를 넣지 않고 zip 형식의 가장 단순한 모양(저장 방식 0)만 만든다
// 한계: 파일 하나와 전체가 4GB보다 작아야 하고, 파일은 65,535개까지다 (사진 보관함이 1GB라 넘지 않는다)

export interface ZipEntry {
  name: string; // 폴더는 "사진/a.jpg"처럼
  data: Uint8Array;
}

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of data) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** 2바이트(w)·4바이트(d) 숫자를 차례로 적은 머리말 */
function header(fields: ["w" | "d", number][]): Uint8Array<ArrayBuffer> {
  const view = new DataView(new ArrayBuffer(fields.reduce((n, [size]) => n + (size === "w" ? 2 : 4), 0)));
  let at = 0;
  for (const [size, value] of fields) {
    if (size === "w") view.setUint16(at, value, true);
    else view.setUint32(at, value, true);
    at += size === "w" ? 2 : 4;
  }
  return new Uint8Array(view.buffer);
}

export function makeZip(entries: ZipEntry[], when = new Date()): Blob {
  const time = (when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1);
  const date = ((when.getFullYear() - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate();
  const files: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  let offset = 0;
  let directorySize = 0;
  for (const { name, data } of entries) {
    const nameBytes = new TextEncoder().encode(name);
    // 필요한 버전 2.0, 0x0800 = 파일 이름이 UTF-8(한글), 압축 0, 시각·날짜, 확인값, 크기 둘, 이름 길이, 덧붙임 0
    const common: ["w" | "d", number][] = [
      ["w", 20], ["w", 0x0800], ["w", 0], ["w", time], ["w", date],
      ["d", crc32(data)], ["d", data.length], ["d", data.length], ["w", nameBytes.length], ["w", 0],
    ];
    const local = header([["d", 0x04034b50], ...common]);
    const central = header([["d", 0x02014b50], ["w", 20], ...common, ["w", 0], ["w", 0], ["w", 0], ["d", 0], ["d", offset]]);
    files.push(local, nameBytes, data);
    directory.push(central, nameBytes);
    offset += local.length + nameBytes.length + data.length;
    directorySize += central.length + nameBytes.length;
  }
  const end = header([
    ["d", 0x06054b50], ["w", 0], ["w", 0], ["w", entries.length], ["w", entries.length], ["d", directorySize], ["d", offset], ["w", 0],
  ]);
  return new Blob([...files, ...directory, end] as BlobPart[], { type: "application/zip" });
}
