/** Tarayıcıda çalışır: fatura fotoğrafını yüklemeden önce küçültür (uzun kenar en fazla 1600px). Telefonun EXIF çevirisi burada piksele işlenir. */

export const UPLOADABLE_INVOICE_TYPES = ['image/jpeg', 'image/png', 'image/webp']

async function shrink(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('shrink'))), 'image/jpeg', 0.8)
  )
}

/** Yüklemeye hazır fotoğraf: küçültülmüş (bu arada iPhone HEIC'i de tarayıcının açabildiği JPEG'e çevirir) ya da olduğu gibi. */
export async function uploadableInvoiceImage(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Bir fotoğraf seçin (JPEG, PNG, WEBP ya da iPhone fotoğrafı).')
  }
  const image = await shrink(file).catch(() => (UPLOADABLE_INVOICE_TYPES.includes(file.type) ? file : null))
  if (!image) {
    throw new Error('Bu fotoğraf biçimi bu tarayıcıda açılamadı. Fotoğrafı JPEG olarak kaydedip tekrar deneyin.')
  }
  return image
}
