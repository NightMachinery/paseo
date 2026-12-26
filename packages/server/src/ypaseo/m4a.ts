// YPaseo fork: see YPASEO.md.

/**
 * `say` leaves 31 KB of empty space in every .m4a file, two thirds of a short sentence. Takes it
 * out. A file laid out in any other way comes back as it is.
 */
export function withoutPadding(file: Buffer): Buffer {
  const boxes = readBoxes(file, 0, file.length);
  if (boxes?.map(({ type }) => type).join() !== "ftyp,moov,free,mdat") return file;
  const [, moov, free] = boxes;
  const header = Buffer.from(file.subarray(0, free!.start));
  // `stco` holds where each chunk of sound starts in the file, all of them after the padding.
  let box = moov!;
  for (const type of ["trak", "mdia", "minf", "stbl", "stco"]) {
    const inner = readBoxes(header, box.start + 8, box.end)?.filter((child) => child.type === type);
    if (inner?.length !== 1) return file;
    box = inner[0]!;
  }
  const count = header.readUInt32BE(box.start + 12);
  if (box.start + 16 + count * 4 > box.end) return file;
  for (let entry = 0; entry < count; entry++) {
    const at = box.start + 16 + entry * 4;
    const chunk = header.readUInt32BE(at);
    if (chunk < free!.end) return file;
    header.writeUInt32BE(chunk - (free!.end - free!.start), at);
  }
  return Buffer.concat([header, file.subarray(free!.end)]);
}

function readBoxes(file: Buffer, from: number, to: number) {
  const boxes: { type: string; start: number; end: number }[] = [];
  let start = from;
  while (start < to) {
    if (start + 8 > to) return null;
    const end = start + file.readUInt32BE(start);
    if (end < start + 8 || end > to) return null;
    boxes.push({ type: file.toString("latin1", start + 4, start + 8), start, end });
    start = end;
  }
  return boxes;
}
