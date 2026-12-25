/** يحمّل صورة الباركود على الجهاز (أندرويد / آيفون / كمبيوتر) مع بديل فتحها بنافذة جديدة */
export async function downloadImageUrl(url: string, filename = 'shamcash-qr.png'): Promise<void> {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error('fetch_failed');
    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objectUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
  } catch {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}
