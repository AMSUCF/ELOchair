import { deflateSync } from "node:zlib";

/*
 * Pictures for the browser tests, made here by code: a few pixels of colour, never a
 * photograph (house rule 10). What the server makes of a hostile file is tried in
 * apps/server/src/proposal-files.test.ts; here a page is given a true picture, and files that
 * are none whatever they are called.
 */

const CRC = (() => {
  const table: number[] = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  let c = 0xffffffff;
  for (const b of body) c = (CRC[(c ^ b) & 0xff] as number) ^ (c >>> 8);
  const sum = Buffer.alloc(4);
  sum.writeUInt32BE((c ^ 0xffffffff) >>> 0);
  return Buffer.concat([length, body, sum]);
}

/** A PNG of one colour with a lighter band across it, `width` by `height` pixels. */
export function pngOf(width: number, height: number, [r, g, b]: [number, number, number]): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  const rows = Buffer.alloc(height * (1 + width * 3));
  for (let y = 0; y < height; y++) {
    const band = y > height / 3 && y < height / 2 ? 60 : 0;
    const at = y * (1 + width * 3);
    for (let x = 0; x < width; x++) {
      rows[at + 1 + x * 3] = Math.min(255, r + band);
      rows[at + 2 + x * 3] = Math.min(255, g + band);
      rows[at + 3 + x * 3] = Math.min(255, b + band);
    }
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(rows)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** A letter under a picture's name: no picture, whatever it is called and said to be. */
export const notAPicture = () =>
  Buffer.from("Dear committee,\nthis is a letter, not a picture.\n".repeat(30));

/** An SVG with a script in it, as a file that a browser would run if it were ever a page. */
export const scriptedSvg = () =>
  Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><script>document.title="ran"</script></svg>',
  );
