// Image compression & upload utility for StoreProducts.tsx

export interface CompressImageOptions {
  maxWidth?: number;
  maxHeight?: number;
  quality?: number;
  outputType?: 'image/jpeg' | 'image/webp';
}

export async function compressProductImage(
  file: File,
  options: CompressImageOptions = {}
): Promise<File> {
  const {
    maxWidth = 960,
    maxHeight = 960,
    quality = 0.78,
    outputType = 'image/jpeg',
  } = options;

  if (!file.type.startsWith('image/')) {
    throw new Error('Selected file is not a valid image');
  }

  const bitmap = await createImageBitmap(file);
  try {
    let targetWidth = bitmap.width;
    let targetHeight = bitmap.height;

    const widthRatio = maxWidth / targetWidth;
    const heightRatio = maxHeight / targetHeight;
    const ratio = Math.min(1, widthRatio, heightRatio);

    targetWidth = Math.max(1, Math.round(targetWidth * ratio));
    targetHeight = Math.max(1, Math.round(targetHeight * ratio));

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not initialize canvas context');
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, targetWidth, targetHeight);

    const blob: Blob | null = await new Promise((resolve) =>
      canvas.toBlob((b) => resolve(b), outputType, quality)
    );

    if (!blob) {
      throw new Error('Failed to compress image');
    }

    const ext = outputType === 'image/webp' ? 'webp' : 'jpg';
    const baseName = file.name.replace(/\.[^/.]+$/, '') || 'product';
    return new File([blob], `${baseName}-compressed.${ext}`, {
      type: outputType,
      lastModified: Date.now(),
    });
  } finally {
    bitmap.close();
  }
}

export async function uploadCompressedProductImage(
  supabaseClient: {
    storage: {
      from: (bucket: string) => {
        upload: (
          path: string,
          file: File,
          opts?: { cacheControl?: string; upsert?: boolean }
        ) => Promise<{ error: { message: string } | null }>;
        getPublicUrl: (path: string) => { data: { publicUrl: string } };
      };
    };
  },
  file: File,
  storeId: string,
  bucketName = 'product-images'
): Promise<string> {
  const compressed = await compressProductImage(file);
  const safeName = compressed.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const objectPath = `${storeId}/${Date.now()}-${safeName}`;

  const { error } = await supabaseClient.storage
    .from(bucketName)
    .upload(objectPath, compressed, {
      cacheControl: '3600',
      upsert: false,
    });

  if (error) {
    throw new Error(error.message);
  }

  const { data } = supabaseClient.storage.from(bucketName).getPublicUrl(objectPath);
  return data.publicUrl;
}
