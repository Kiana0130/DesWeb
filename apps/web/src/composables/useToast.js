import { reactive } from 'vue'

/**
 * Toast global sederhana. Tidak terikat ke Pinia store mana pun — komponen
 * atau halaman cukup memanggil `useToast().success(...)` dan `ToastHost` di
 * layout akan menampilkannya.
 */
export const TOAST_TYPES = Object.freeze(['success', 'error', 'warning', 'info'])

const state = reactive({ items: [] })
const timers = new Map()
let nextId = 1

function clearTimer(id) {
  const timer = timers.get(id)
  if (timer !== undefined) {
    clearTimeout(timer)
    timers.delete(id)
  }
}

function dismiss(id) {
  clearTimer(id)
  const index = state.items.findIndex((toast) => toast.id === id)
  if (index !== -1) state.items.splice(index, 1)
}

function show(options = {}) {
  const type = TOAST_TYPES.includes(options.type) ? options.type : 'info'
  const toast = {
    id: nextId++,
    type,
    title: typeof options.title === 'string' ? options.title : '',
    message: typeof options.message === 'string' ? options.message : '',
    duration: Number.isFinite(options.duration) ? options.duration : 4000,
  }

  state.items.push(toast)

  if (toast.duration > 0) {
    timers.set(
      toast.id,
      setTimeout(() => dismiss(toast.id), toast.duration),
    )
  }

  return toast.id
}

function notify(type, title, message = '', options = {}) {
  // Mendukung pemanggilan singkat `success('Pesan')` maupun berjudul.
  if (title && typeof title === 'object') {
    return show({ ...title, type })
  }
  return show({ ...options, type, title: title ?? '', message })
}

function success(title, message = '', options = {}) {
  return notify('success', title, message, options)
}
function error(title, message = '', options = {}) {
  return notify('error', title, message, options)
}
function warning(title, message = '', options = {}) {
  return notify('warning', title, message, options)
}
function info(title, message = '', options = {}) {
  return notify('info', title, message, options)
}

/** Hapus semua toast (dipakai saat logout atau reset tampilan). */
function clearToasts() {
  for (const id of Array.from(timers.keys())) clearTimer(id)
  state.items.splice(0, state.items.length)
}

/** Bersihkan timer yang masih berjalan tanpa menghapus daftar dari layar. */
function disposeToasts() {
  for (const id of Array.from(timers.keys())) clearTimer(id)
}

export function useToast() {
  return {
    toasts: state.items,
    show,
    success,
    error,
    warning,
    info,
    dismiss,
    clearToasts,
    disposeToasts,
  }
}
