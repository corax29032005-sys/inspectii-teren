// Micșorează fotografia pe dispozitiv: serverul acceptă cel mult 2 MB, iar pe teren rețeaua e slabă.
const MAX_BYTES = 1.8 * 1024 * 1024;

export async function compressPhoto(file) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('Fișierul ales nu este o imagine pe care browserul o poate deschide.');
  }
  try {
    for (const side of [1600, 1200, 800]) {
      const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      const context = canvas.getContext('2d');
      context.fillStyle = '#fff'; // JPEG nu are transparență
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((resolve) => { canvas.toBlob(resolve, 'image/jpeg', 0.8); });
      if (blob && blob.size <= MAX_BYTES) return { mime: 'image/jpeg', bytes: await blob.arrayBuffer() };
    }
  } finally {
    bitmap.close();
  }
  throw new Error('Fotografia este prea mare. Alege alta.');
}
