/** Read native JPEG dimensions so previews and OBS use the same source-pixel crop. */
export function sourcePreviewDimensions(image: string) {
  const prefix = /^data:image\/jpe?g;base64,/i.exec(image)?.[0];
  if (!prefix || image.length > 1_500_000)
    throw new Error("Source preview exceeds the image limit or is invalid.");
  const bytes = Buffer.from(image.slice(prefix.length), "base64");
  if (bytes.length >= 2 && bytes.readUInt16BE(0) === 0xffd8) {
    let offset = 2;
    while (offset + 4 <= bytes.length) {
      if (bytes[offset++] !== 0xff) break;
      while (bytes[offset] === 0xff) offset++;
      const marker = bytes[offset++];
      if (marker === 0xda || marker === 0xd9 || offset + 2 > bytes.length)
        break;
      const length = bytes.readUInt16BE(offset);
      if (length < 2 || offset + length > bytes.length) break;
      if (
        marker !== undefined &&
        [0xc0, 0xc1, 0xc2].includes(marker) &&
        length >= 8
      ) {
        const height = bytes.readUInt16BE(offset + 3);
        const width = bytes.readUInt16BE(offset + 5);
        if (
          !width ||
          !height ||
          width > 8192 ||
          height > 8192 ||
          width * height > 16_777_216
        )
          throw new Error("This source is too large for the editor preview.");
        return { width, height };
      }
      offset += length;
    }
  }
  throw new Error("The production engine returned an invalid source preview.");
}
