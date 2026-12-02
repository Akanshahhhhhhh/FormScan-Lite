// Phone cameras often save a photo sideways and add an EXIF "orientation" flag.
// Browsers show the photo the right way up, but the backend's Tesseract path reads the raw
// pixels, so its boxes would not match what the user sees. When a JPEG carries a
// rotation flag, redraw it upright once, here, and send that copy: the backend and the
// screen then use exactly the same pixels. Other images are sent unchanged.

const JPEG_QUALITY = 0.92;

// EXIF orientation (1 = upright, 2-8 = flipped or rotated), or 1 if none is found.
export async function readJpegOrientation(file) {
  if (file.type !== 'image/jpeg') return 1;
  const view = new DataView(await file.slice(0, 128 * 1024).arrayBuffer());
  if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) return 1;
  let offset = 2;
  while (offset + 4 <= view.byteLength) {
    const marker = view.getUint16(offset);
    const size = view.getUint16(offset + 2);
    if (marker === 0xffe1 && view.getUint32(offset + 4) === 0x45786966) { // "Exif"
      const tiff = offset + 10;
      if (tiff + 8 > view.byteLength) return 1;
      const little = view.getUint16(tiff) === 0x4949;
      const ifd = tiff + view.getUint32(tiff + 4, little);
      if (ifd + 2 > view.byteLength) return 1;
      const entries = view.getUint16(ifd, little);
      for (let i = 0; i < entries; i += 1) {
        const entry = ifd + 2 + i * 12;
        if (entry + 10 > view.byteLength) return 1;
        if (view.getUint16(entry, little) === 0x0112) return view.getUint16(entry + 8, little);
      }
      return 1;
    }
    if ((marker & 0xff00) !== 0xff00 || marker === 0xffda) return 1; // start of image data
    offset += 2 + size;
  }
  return 1;
}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve({ img, url });
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('decode')); };
    img.src = url;
  });
}

// Returns the file to upload and display. Never throws: on any problem the original is used.
export async function prepareImage(file) {
  try {
    const orientation = await readJpegOrientation(file);
    if (orientation === 1) return file;
    const { img, url } = await loadImage(file); // the browser applies the rotation flag here
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    canvas.getContext('2d').drawImage(img, 0, 0);
    URL.revokeObjectURL(url);
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', JPEG_QUALITY));
    if (!blob) return file;
    const base = (file.name || 'photo').replace(/\.[^.]*$/, '');
    return new File([blob], `${base}.jpg`, { type: 'image/jpeg', lastModified: Date.now() });
  } catch {
    return file;
  }
}
