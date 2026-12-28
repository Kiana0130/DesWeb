import argon2 from 'argon2';

export const ARGON2_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 65_536, // 64 MiB
  timeCost: 3,
  parallelism: 1,
} as const;

export const USERNAME_PATTERN = /^[a-z0-9][a-z0-9._-]{2,63}$/;

export function assertValidUsername(username: string): string {
  const trimmed = username.trim();
  if (trimmed !== trimmed.toLowerCase()) {
    throw new Error('Username harus menggunakan huruf kecil (lowercase).');
  }
  if (!USERNAME_PATTERN.test(trimmed)) {
    throw new Error(
      'Username harus 3-64 karakter (huruf kecil, angka, titik, underscore, atau strip, diawali huruf/angka).',
    );
  }
  return trimmed;
}

export function assertValidPassword(password: string): void {
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
    throw new Error('Password harus memiliki panjang 8 hingga 128 karakter.');
  }
}

export async function hashPassword(plainPassword: string): Promise<string> {
  assertValidPassword(plainPassword);
  return argon2.hash(plainPassword, ARGON2_OPTIONS);
}

export async function verifyPassword(passwordHash: string, plainPassword: string): Promise<boolean> {
  if (!passwordHash || !plainPassword) {
    return false;
  }
  try {
    return await argon2.verify(passwordHash, plainPassword);
  } catch {
    return false;
  }
}

export const OWNER_PIN_PATTERN = /^\d{6}$/;

export function assertValidOwnerPin(pin: string): void {
  if (typeof pin !== 'string' || !OWNER_PIN_PATTERN.test(pin)) {
    throw new Error('PIN Owner harus tepat 6 digit angka.');
  }
}

export async function hashPin(plainPin: string): Promise<string> {
  assertValidOwnerPin(plainPin);
  return argon2.hash(plainPin, ARGON2_OPTIONS);
}

export async function verifyPin(pinHash: string, plainPin: string): Promise<boolean> {
  if (!pinHash || typeof plainPin !== 'string' || !OWNER_PIN_PATTERN.test(plainPin)) {
    return false;
  }
  try {
    return await argon2.verify(pinHash, plainPin);
  } catch {
    return false;
  }
}
