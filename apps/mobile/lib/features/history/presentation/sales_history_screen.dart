import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../../../core/errors/api_exception.dart';
import '../../../core/network/connectivity_service.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/utils/formatters.dart';
import '../../receipt/domain/receipt_models.dart';
import '../../receipt/presentation/receipt_screen.dart';
import '../data/sales_history_repository.dart';

class SalesHistoryScreen extends StatefulWidget {
  const SalesHistoryScreen({super.key, this.refreshTrigger});

  /// Naikkan nilai notifier ini untuk memuat ulang riwayat secara otomatis (mis. saat pindah tab).
  final ValueNotifier<int>? refreshTrigger;

  @override
  State<SalesHistoryScreen> createState() => _SalesHistoryScreenState();
}

class _SalesHistoryScreenState extends State<SalesHistoryScreen> {
  final List<ReceiptSaleInfo> _sales = [];
  int _page = 1;
  bool _hasMore = false;
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    widget.refreshTrigger?.addListener(_onRefreshTriggered);
    _load(reset: true);
  }

  @override
  void didUpdateWidget(covariant SalesHistoryScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.refreshTrigger != widget.refreshTrigger) {
      oldWidget.refreshTrigger?.removeListener(_onRefreshTriggered);
      widget.refreshTrigger?.addListener(_onRefreshTriggered);
    }
  }

  @override
  void dispose() {
    widget.refreshTrigger?.removeListener(_onRefreshTriggered);
    super.dispose();
  }

  void _onRefreshTriggered() {
    if (!mounted || _loading) return;
    _load(reset: true);
  }

  Future<void> _load({required bool reset}) async {
    if (reset) {
      _page = 1;
      _sales.clear();
    }
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final repo = context.read<SalesHistoryRepository>();
      final res = await repo.fetchSales(page: _page, limit: 20);
      if (!mounted) return;
      setState(() {
        _sales.addAll(res.items);
        _hasMore = res.hasMore;
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => _error = e.userMessage);
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = 'Gagal memuat riwayat transaksi: $e');
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final conn = context.watch<ConnectivityService>();

    if (conn.isOffline && _sales.isEmpty) {
      return const Center(
        child: Padding(
          padding: EdgeInsets.all(24),
          child: Text(
            'Riwayat transaksi memerlukan koneksi internet untuk mengambil data terbaru dari server.',
            textAlign: TextAlign.center,
            style: TextStyle(color: AppColors.muted),
          ),
        ),
      );
    }

    if (_loading && _sales.isEmpty) {
      return const Center(child: CircularProgressIndicator());
    }

    if (_error != null && _sales.isEmpty) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(_error!, textAlign: TextAlign.center),
              const SizedBox(height: 12),
              OutlinedButton(onPressed: () => _load(reset: true), child: const Text('Coba Lagi')),
            ],
          ),
        ),
      );
    }

    if (_sales.isEmpty) {
      return RefreshIndicator(
        onRefresh: () => _load(reset: true),
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.all(24),
          children: [
            const SizedBox(height: 80),
            const Icon(Icons.receipt_long_outlined, size: 48, color: AppColors.muted),
            const SizedBox(height: 12),
            const Text(
              'Belum ada transaksi POS tercatat.',
              textAlign: TextAlign.center,
              style: TextStyle(fontWeight: FontWeight.w700, color: AppColors.ink),
            ),
            const SizedBox(height: 6),
            const Text(
              'Transaksi yang selesai dibayar di kasir akan muncul otomatis di sini.',
              textAlign: TextAlign.center,
              style: TextStyle(fontSize: 12, color: AppColors.muted),
            ),
            const SizedBox(height: 16),
            Center(
              child: OutlinedButton.icon(
                key: const Key('history-refresh-empty-btn'),
                onPressed: () => _load(reset: true),
                icon: const Icon(Icons.refresh, size: 18),
                label: const Text('Muat Ulang Riwayat'),
              ),
            ),
          ],
        ),
      );
    }

    return RefreshIndicator(
      onRefresh: () => _load(reset: true),
      child: ListView.separated(
        padding: const EdgeInsets.all(16),
        itemCount: _sales.length + (_hasMore ? 1 : 0),
        separatorBuilder: (_, _) => const SizedBox(height: 8),
        itemBuilder: (ctx, index) {
          if (index >= _sales.length) {
            return OutlinedButton(
              onPressed: _loading
                  ? null
                  : () {
                      _page += 1;
                      _load(reset: false);
                    },
              child: const Text('Muat Lebih Banyak'),
            );
          }

          final sale = _sales[index];
          return Card(
            child: ListTile(
              title: Text(
                sale.receiptNumber,
                style: const TextStyle(fontFamily: 'monospace', fontWeight: FontWeight.w800),
              ),
              subtitle: Text(
                '${PosFormatters.witaDateTime(sale.completedAt)}\n'
                '${PosFormatters.saleStatusLabel(sale.status)}',
                style: const TextStyle(fontSize: 12),
              ),
              isThreeLine: true,
              trailing: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  Text(
                    PosFormatters.rupiah(sale.totalAmount),
                    style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15),
                  ),
                  const Icon(Icons.chevron_right, size: 18, color: AppColors.muted),
                ],
              ),
              onTap: () {
                Navigator.of(ctx).push(
                  MaterialPageRoute<void>(builder: (_) => ReceiptScreen(saleId: sale.id)),
                );
              },
            ),
          );
        },
      ),
    );
  }
}
