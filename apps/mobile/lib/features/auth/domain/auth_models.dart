class AuthUser {
  const AuthUser({
    required this.id,
    required this.username,
    required this.fullName,
    required this.role,
  });

  factory AuthUser.fromJson(Map<String, dynamic> json) {
    return AuthUser(
      id: json['id']?.toString() ?? '',
      username: json['username']?.toString() ?? '',
      fullName: json['fullName']?.toString() ?? '',
      role: json['role']?.toString() ?? 'CASHIER',
    );
  }

  final String id;
  final String username;
  final String fullName;
  final String role;

  bool get isOwner => role.toUpperCase() == 'OWNER';
}

class PosDeviceInfo {
  const PosDeviceInfo({
    required this.id,
    required this.deviceIdentifier,
    required this.name,
    required this.status,
  });

  factory PosDeviceInfo.fromJson(Map<String, dynamic> json) {
    return PosDeviceInfo(
      id: json['id']?.toString() ?? '',
      deviceIdentifier: json['deviceIdentifier']?.toString() ?? '',
      name: json['name']?.toString() ?? '',
      status: json['status']?.toString() ?? 'PENDING',
    );
  }

  final String id;
  final String deviceIdentifier;
  final String name;
  final String status;

  bool get isPending => status == 'PENDING';
  bool get isActive => status == 'ACTIVE';
  bool get isRevoked => status == 'REVOKED';
}

class AuthSession {
  const AuthSession({
    required this.user,
    required this.tokenScope,
    required this.device,
  });

  final AuthUser user;
  final String tokenScope; // 'POS_PENDING' | 'POS_ACTIVE'
  final PosDeviceInfo? device;

  bool get isPosPending => tokenScope == 'POS_PENDING';
  bool get isPosActive => tokenScope == 'POS_ACTIVE' && (device?.isActive ?? false);
}

