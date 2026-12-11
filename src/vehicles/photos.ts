import { jpegUrl } from './vehicles'

// Canvas writes a new JPEG in display orientation and omits the original metadata.
async function resize(source: string, maxEdge: number, maxBytes: number) {
  const image = new Image()
  image.src = source
  try {
    await image.decode()
  } catch {
    throw new Error('Das Foto lässt sich nicht öffnen. Bitte wählen Sie ein JPEG-, PNG- oder WebP-Bild.')
  }
  const scale = Math.min(1, maxEdge / Math.max(image.naturalWidth, image.naturalHeight))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Der Browser konnte das Foto nicht verarbeiten.')
  context.fillStyle = '#fff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  for (const quality of [0.83, 0.67, 0.50, 0.35]) {
    const encoded = canvas.toDataURL('image/jpeg', quality).split(',')[1]
    if (encoded && encoded.length <= maxBytes * 4 / 3) return encoded
  }
  throw new Error('Dieses Foto ist zu groß. Bitte wählen Sie eine kleinere Bilddatei.')
}

export async function preparePhoto(file: File) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 20 * 1024 * 1024) {
    throw new Error('Bitte wählen Sie JPEG-, PNG- oder WebP-Dateien mit höchstens 20 MB pro Foto.')
  }
  const url = URL.createObjectURL(file)
  try { return await resize(url, 1600, 750000) }
  finally { URL.revokeObjectURL(url) }
}

export const makeCover = (photo: string) => resize(jpegUrl(photo), 480, 120000)
