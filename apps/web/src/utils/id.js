/**
 * Pembuat ID pesanan yang mudah dibaca, mis. `ORD-025`.
 * Nomor berikutnya dihitung dari ID tertinggi yang sudah ada sehingga tidak
 * bertabrakan dengan data seed maupun pesanan sebelumnya.
 */
export const ORDER_ID_PREFIX = 'ORD-'

const ORDER_ID_PATTERN = /^ORD-(\d+)$/

export function parseOrderId(orderId) {
  const match = ORDER_ID_PATTERN.exec(String(orderId ?? ''))
  return match ? Number(match[1]) : null
}

export function formatOrderId(sequence) {
  const safeSequence = Number.isFinite(sequence) && sequence > 0 ? Math.floor(sequence) : 1
  return `${ORDER_ID_PREFIX}${String(safeSequence).padStart(3, '0')}`
}

export function generateOrderId(existingOrders = []) {
  const usedIds = new Set(existingOrders.map((order) => order?.id).filter(Boolean))
  let highestSequence = 0

  for (const order of existingOrders) {
    const sequence = parseOrderId(order?.id)
    if (sequence !== null && sequence > highestSequence) highestSequence = sequence
  }

  let nextSequence = highestSequence + 1
  let candidate = formatOrderId(nextSequence)
  while (usedIds.has(candidate)) {
    nextSequence += 1
    candidate = formatOrderId(nextSequence)
  }

  return candidate
}
