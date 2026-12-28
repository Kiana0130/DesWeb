import QRCode from 'qrcode'

/**
 * Menghasilkan SVG QR Code yang dapat dipindai dari nilai `product_codes.code`
 * milik backend secara persis (tanpa mengubah atau memproduksi kode sendiri).
 */
export async function generateQrSvg(codeValue, options = {}) {
  const text = String(codeValue ?? '').trim()
  if (!text) return ''
  return QRCode.toString(text, {
    type: 'svg',
    errorCorrectionLevel: 'M',
    margin: 2,
    width: options.width ?? 180,
    color: {
      dark: '#111827',
      light: '#ffffff',
    },
  })
}

/** Unduh label QR internal sebagai file SVG siap cetak. */
export function downloadQrSvg(svgMarkup, filename = 'label-qr.svg') {
  if (typeof window === 'undefined' || !svgMarkup) return
  const blob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Buka jendela cetak label QR internal dengan informasi produk, satuan, harga, dan kode persis DB. */
export function printQrLabel({ svgMarkup, productName, unitName, sellPriceLabel, code }) {
  if (typeof window === 'undefined' || !svgMarkup) return
  const popup = window.open('', '_blank', 'width=420,height=520')
  if (!popup) return

  const escapeHtml = (value) =>
    String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')

  popup.document.write(`<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <title>Label QR · ${escapeHtml(code)}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; margin: 16px; color: #111827; }
    .label { width: 260px; border: 1px solid #d1d5db; border-radius: 12px; padding: 14px; text-align: center; }
    .store { font-size: 10px; font-weight: 700; letter-spacing: 0.14em; text-transform: uppercase; color: #047857; }
    .name { margin: 6px 0 2px; font-size: 14px; font-weight: 800; }
    .unit { font-size: 12px; color: #4b5563; margin: 0 0 8px; }
    .qr { display: inline-block; padding: 4px; background: #fff; }
    .code { font-family: ui-monospace, monospace; font-size: 11px; font-weight: 700; margin-top: 6px; word-break: break-all; }
    .price { margin-top: 6px; font-size: 15px; font-weight: 800; }
    @media print { body { margin: 0; } .label { border: 1px dashed #9ca3af; } }
  </style>
</head>
<body>
  <div class="label">
    <div class="store">Cahaya Maspul</div>
    <div class="name">${escapeHtml(productName)}</div>
    <div class="unit">${escapeHtml(unitName)}</div>
    <div class="qr">${svgMarkup}</div>
    <div class="code">${escapeHtml(code)}</div>
    ${sellPriceLabel ? `<div class="price">${escapeHtml(sellPriceLabel)}</div>` : ''}
  </div>
  <script>window.onload = function() { window.print(); };</script>
</body>
</html>`)
  popup.document.close()
}
