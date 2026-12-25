export async function compressImage(file: File, maxSize = 900, quality = 0.8): Promise<Blob> {
  if (!file.type.startsWith('image/')) {
    throw new Error('اختر ملف صورة صالح.');
  }

  const bitmap = await createImageBitmap(file);
  const { width, height } = bitmap;
  const scale = Math.min(1, maxSize / Math.max(width, height));
  const targetW = Math.max(1, Math.round(width * scale));
  const targetH = Math.max(1, Math.round(height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    throw new Error('تعذّر تجهيز الصورة.');
  }

  ctx.drawImage(bitmap, 0, 0, targetW, targetH);
  bitmap.close();

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) reject(new Error('تعذّر ضغط الصورة.'));
        else resolve(blob);
      },
      'image/jpeg',
      quality,
    );
  });
}