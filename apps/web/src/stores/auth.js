import { ref } from 'vue'
import { defineStore } from 'pinia'

import { isPlainObject } from '@/utils/schemas'
import { STORAGE_KEYS, readStorage, removeStorage, writeStorage } from '@/utils/storage'

/**
 * Kredensial demo frontend untuk keperluan tugas kuliah — BUKAN sistem
 * keamanan produksi. Password tidak pernah disimpan ke LocalStorage.
 */
export const DEMO_ADMIN = Object.freeze({
  username: 'admin',
  password: 'admin123',
  name: 'Admin Toko',
  role: 'admin',
})

function createSession() {
  return {
    username: DEMO_ADMIN.username,
    name: DEMO_ADMIN.name,
    role: DEMO_ADMIN.role,
    loggedInAt: new Date().toISOString(),
  }
}

function loadSession() {
  const session = readStorage(STORAGE_KEYS.adminSession, null)
  if (!isPlainObject(session)) return null
  if (session.username !== DEMO_ADMIN.username) return null
  if (session.role !== DEMO_ADMIN.role) return null
  if (typeof session.loggedInAt !== 'string' || !session.loggedInAt) return null
  return {
    username: session.username,
    name: typeof session.name === 'string' ? session.name : DEMO_ADMIN.name,
    role: session.role,
    loggedInAt: session.loggedInAt,
  }
}

export const useAuthStore = defineStore('auth', () => {
  const restored = loadSession()
  const isAuthenticated = ref(restored !== null)
  const adminUser = ref(restored)

  function login(username, password) {
    const normalizedUsername = typeof username === 'string' ? username.trim() : ''
    const normalizedPassword = typeof password === 'string' ? password : ''

    if (normalizedUsername !== DEMO_ADMIN.username || normalizedPassword !== DEMO_ADMIN.password) {
      return {
        success: false,
        reason: 'INVALID_CREDENTIALS',
        message: 'Username atau password salah.',
      }
    }

    const session = createSession()
    writeStorage(STORAGE_KEYS.adminSession, session)
    adminUser.value = session
    isAuthenticated.value = true
    return { success: true, adminUser: session }
  }

  function logout() {
    removeStorage(STORAGE_KEYS.adminSession)
    adminUser.value = null
    isAuthenticated.value = false
    return { success: true }
  }

  return {
    isAuthenticated,
    adminUser,
    login,
    logout,
  }
})
