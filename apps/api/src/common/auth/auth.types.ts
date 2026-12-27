export type UserRole = 'OWNER' | 'CASHIER';

export type TokenScope = 'WEB_ADMIN' | 'POS_PENDING' | 'POS_ACTIVE';

export interface JwtAccessPayload {
  sub: string;
  role: UserRole;
  tokenScope: TokenScope;
  deviceId?: string;
  jti: string;
  iat?: number;
  exp?: number;
}

export interface AuthenticatedUser {
  userId: string;
  username: string;
  fullName: string;
  role: UserRole;
  tokenScope: TokenScope;
  deviceId?: string;
  jti: string;
}

export const REFRESH_COOKIE_NAME = 'cm_refresh_token';
export const DEVICE_ID_HEADER = 'x-device-id';
