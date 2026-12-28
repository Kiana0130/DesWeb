import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../../../core/config/app_config.dart';
import '../../../core/network/pos_api_client.dart';
import '../../../core/storage/app_preferences.dart';
import '../../../core/theme/app_theme.dart';
import 'auth_controller.dart';

class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _formKey = GlobalKey<FormState>();
  final _usernameCtrl = TextEditingController();
  final _passwordCtrl = TextEditingController();
  final _deviceNameCtrl = TextEditingController();
  bool _obscurePassword = true;

  @override
  void dispose() {
    _usernameCtrl.dispose();
    _passwordCtrl.dispose();
    _deviceNameCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (!_formKey.currentState!.validate()) return;
    final auth = context.read<AuthController>();
    final ok = await auth.login(
      username: _usernameCtrl.text,
      password: _passwordCtrl.text,
      customDeviceName: _deviceNameCtrl.text.trim().isEmpty ? null : _deviceNameCtrl.text.trim(),
    );
    if (ok && mounted) {
      _passwordCtrl.clear();
    }
  }

  Future<void> _openServerConfigDialog() async {
    final config = context.read<AppConfig>();
    if (!config.allowRuntimeBaseUrlOverride) return;
    final apiClient = context.read<PosApiClient>();
    final prefs = context.read<AppPreferences?>();
    final ctrl = TextEditingController(text: apiClient.baseUrl);
    String? errText;

    await showDialog<void>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setStateDialog) => AlertDialog(
          title: const Text('Alamat API Server (Development)'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text(
                'Android Emulator: http://10.0.2.2:3000/api/v1\n'
                'HP Fisik (Wi-Fi LAN): http://<IP-PC>:3000/api/v1',
                style: TextStyle(fontSize: 12, color: AppColors.muted),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: ctrl,
                decoration: InputDecoration(
                  labelText: 'Base URL (/api/v1)',
                  errorText: errText,
                ),
                keyboardType: TextInputType.url,
              ),
            ],
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(ctx).pop(),
              child: const Text('Batal'),
            ),
            FilledButton(
              onPressed: () async {
                try {
                  final normalized = AppConfig.normalizeBaseUrl(ctrl.text);
                  apiClient.updateBaseUrl(normalized);
                  await prefs?.setDevApiBaseUrl(normalized);
                  if (ctx.mounted) Navigator.of(ctx).pop();
                } catch (e) {
                  setStateDialog(() => errText = e.toString());
                }
              },
              child: const Text('Simpan'),
            ),
          ],
        ),
      ),
    );
    ctrl.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthController>();
    final config = context.read<AppConfig>();

    return Scaffold(
      backgroundColor: AppColors.mintBg,
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(20),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 420),
              child: Card(
                child: Padding(
                  padding: const EdgeInsets.all(24),
                  child: Form(
                    key: _formKey,
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Row(
                          children: [
                            Container(
                              width: 48,
                              height: 48,
                              decoration: BoxDecoration(
                                color: AppColors.forest,
                                borderRadius: BorderRadius.circular(14),
                              ),
                              child: const Icon(Icons.storefront, color: Colors.white, size: 28),
                            ),
                            const SizedBox(width: 12),
                            const Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    'Cahaya Maspul POS',
                                    style: TextStyle(
                                      fontSize: 20,
                                      fontWeight: FontWeight.w800,
                                      color: AppColors.ink,
                                    ),
                                  ),
                                  Text(
                                    'Aplikasi Kasir Android · WITA',
                                    style: TextStyle(fontSize: 12, color: AppColors.muted),
                                  ),
                                ],
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 20),
                        if (auth.revokedNotice != null) ...[
                          Container(
                            key: const Key('revoked-banner'),
                            padding: const EdgeInsets.all(12),
                            decoration: BoxDecoration(
                              color: AppColors.dangerBg,
                              borderRadius: BorderRadius.circular(12),
                              border: Border.all(color: AppColors.danger.withValues(alpha: 0.3)),
                            ),
                            child: Text(
                              auth.revokedNotice!,
                              style: const TextStyle(
                                fontSize: 13,
                                color: AppColors.danger,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ),
                          const SizedBox(height: 14),
                        ],
                        TextFormField(
                          key: const Key('login-username'),
                          controller: _usernameCtrl,
                          enabled: !auth.isBusy,
                          textInputAction: TextInputAction.next,
                          decoration: const InputDecoration(
                            labelText: 'Username Akun',
                            hintText: 'Masukkan username kasir/owner',
                            prefixIcon: Icon(Icons.person_outline),
                          ),
                          validator: (v) =>
                              (v == null || v.trim().isEmpty) ? 'Username wajib diisi.' : null,
                        ),
                        const SizedBox(height: 14),
                        TextFormField(
                          key: const Key('login-password'),
                          controller: _passwordCtrl,
                          enabled: !auth.isBusy,
                          obscureText: _obscurePassword,
                          textInputAction: TextInputAction.done,
                          onFieldSubmitted: (_) => _submit(),
                          decoration: InputDecoration(
                            labelText: 'Password',
                            prefixIcon: const Icon(Icons.lock_outline),
                            suffixIcon: IconButton(
                              onPressed: () => setState(() => _obscurePassword = !_obscurePassword),
                              icon: Icon(
                                _obscurePassword ? Icons.visibility_off : Icons.visibility,
                              ),
                            ),
                          ),
                          validator: (v) =>
                              (v == null || v.isEmpty) ? 'Password wajib diisi.' : null,
                        ),
                        const SizedBox(height: 14),
                        TextFormField(
                          key: const Key('login-device-name'),
                          controller: _deviceNameCtrl,
                          enabled: !auth.isBusy,
                          decoration: InputDecoration(
                            labelText: 'Nama Perangkat (opsional)',
                            hintText: auth.deviceMetadata?.deviceName ?? 'Mis. HP Kasir 1',
                            prefixIcon: const Icon(Icons.smartphone_outlined),
                          ),
                        ),
                        if (auth.errorMessage != null) ...[
                          const SizedBox(height: 14),
                          Container(
                            key: const Key('login-error'),
                            padding: const EdgeInsets.all(12),
                            decoration: BoxDecoration(
                              color: AppColors.dangerBg,
                              borderRadius: BorderRadius.circular(12),
                            ),
                            child: Text(
                              auth.errorMessage!,
                              style: const TextStyle(color: AppColors.danger, fontSize: 13),
                            ),
                          ),
                        ],
                        const SizedBox(height: 18),
                        ElevatedButton(
                          key: const Key('login-submit'),
                          onPressed: auth.isBusy ? null : _submit,
                          child: auth.isBusy
                              ? const SizedBox(
                                  width: 20,
                                  height: 20,
                                  child: CircularProgressIndicator(strokeWidth: 2.2),
                                )
                              : const Text('Masuk ke POS'),
                        ),
                        if (auth.deviceMetadata != null) ...[
                          const SizedBox(height: 16),
                          Text(
                            'ID Perangkat (UUID Keystore):\n${auth.deviceMetadata!.deviceIdentifier}',
                            textAlign: TextAlign.center,
                            style: const TextStyle(
                              fontSize: 11,
                              color: AppColors.muted,
                              fontFamily: 'monospace',
                            ),
                          ),
                        ],
                        if (config.allowRuntimeBaseUrlOverride) ...[
                          const SizedBox(height: 8),
                          TextButton.icon(
                            onPressed: _openServerConfigDialog,
                            icon: const Icon(Icons.settings_ethernet, size: 16),
                            label: const Text('Atur Alamat Server (Dev)'),
                          ),
                        ],
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
