import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../../../core/errors/api_exception.dart';
import '../../../core/network/connectivity_service.dart';
import '../../../core/theme/app_theme.dart';
import '../../auth/presentation/auth_controller.dart';
import '../data/shopping_list_repository.dart';
import '../domain/shopping_note_models.dart';

/// Halaman Daftar Belanja Kulakan bersama keluarga (Bengalon / Sangatta / Sales).
/// - Dapat dicatat & dicentang oleh Owner maupun Cashier (keluarga).
/// - Bekerja offline saat di perjalanan Bengalon–Sangatta lalu otomatis sinkron saat online.
/// - Menyediakan tombol 1-ketuk Salin untuk WhatsApp.
class ShoppingListScreen extends StatefulWidget {
  const ShoppingListScreen({super.key});

  @override
  State<ShoppingListScreen> createState() => _ShoppingListScreenState();
}

class _ShoppingListScreenState extends State<ShoppingListScreen> {
  ShoppingSourceChannel? _filterChannel;
  List<ShoppingNoteItem> _items = const [];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _refresh();
  }

  Future<void> _refresh() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final repo = context.read<ShoppingListRepository>();
      final isOnline = context.read<ConnectivityService>().isOnline;
      final list = await repo.syncAndList(isOnline: isOnline, channel: _filterChannel);
      if (!mounted) return;
      setState(() => _items = list);
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = 'Gagal memuat daftar belanja: $e');
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _openAddDialog() async {
    final nameCtrl = TextEditingController();
    final qtyCtrl = TextEditingController();
    final noteCtrl = TextEditingController();
    var selectedChannel = _filterChannel ?? ShoppingSourceChannel.bengalon;

    final saved = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setModalState) => Padding(
          padding: EdgeInsets.fromLTRB(
            16,
            16,
            16,
            MediaQuery.of(ctx).viewInsets.bottom + 20,
          ),
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Text(
                  'Catat Barang Mau Habis',
                  style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800),
                ),
                const SizedBox(height: 12),
                TextField(
                  key: const Key('shopping-add-name'),
                  controller: nameCtrl,
                  autofocus: true,
                  decoration: const InputDecoration(
                    labelText: 'Nama Barang *',
                    hintText: 'Mis. Telur Ayam, Thinwall 650ml, Rokok Troy',
                  ),
                ),
                const SizedBox(height: 10),
                TextField(
                  key: const Key('shopping-add-qty'),
                  controller: qtyCtrl,
                  decoration: const InputDecoration(
                    labelText: 'Jumlah Belanja *',
                    hintText: 'Mis. 20 rak / 5 pack / 10 dus / 2 slop',
                  ),
                ),
                const SizedBox(height: 10),
                const Text(
                  'Tujuan Kulakan / Sumber',
                  style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: AppColors.muted),
                ),
                const SizedBox(height: 6),
                Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: ShoppingSourceChannel.values.map((ch) {
                    return ChoiceChip(
                      label: Text(ch.label),
                      selected: selectedChannel == ch,
                      onSelected: (_) => setModalState(() => selectedChannel = ch),
                    );
                  }).toList(),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: noteCtrl,
                  decoration: const InputDecoration(
                    labelText: 'Nama Sales / Catatan (opsional)',
                    hintText: 'Mis. Sales Pak Budi / ukuran sedang',
                  ),
                ),
                const SizedBox(height: 14),
                FilledButton.icon(
                  key: const Key('shopping-add-submit'),
                  onPressed: () {
                    if (nameCtrl.text.trim().isEmpty || qtyCtrl.text.trim().isEmpty) return;
                    Navigator.of(ctx).pop(true);
                  },
                  icon: const Icon(Icons.add),
                  label: const Text('Simpan ke Daftar Belanja'),
                ),
              ],
            ),
          ),
        ),
      ),
    );

    if (saved == true && mounted) {
      final repo = context.read<ShoppingListRepository>();
      final isOnline = context.read<ConnectivityService>().isOnline;
      final actorName = context.read<AuthController>().session?.user.fullName ?? 'Keluarga';
      await repo.addNote(
        itemName: nameCtrl.text.trim(),
        qtyLabel: qtyCtrl.text.trim(),
        sourceChannel: selectedChannel,
        supplierOrNote: noteCtrl.text.trim(),
        actorName: actorName,
        isOnline: isOnline,
      );
      await _refresh();
    }

    nameCtrl.dispose();
    qtyCtrl.dispose();
    noteCtrl.dispose();
  }

  Future<void> _copyForWhatsApp() async {
    final pending = _items.where((e) => !e.isBought).toList();
    if (pending.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Tidak ada barang yang belum dibeli untuk disalin.')),
      );
      return;
    }
    final text = ShoppingListRepository.formatWhatsAppText(
      _items,
      channelFilter: _filterChannel,
    );
    await Clipboard.setData(ClipboardData(text: text));
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(content: Text('Daftar belanja tersalin! Tinggal tempel (Paste) ke WhatsApp.')),
    );
  }

  Future<void> _clearBought() async {
    try {
      final count = await context.read<ShoppingListRepository>().clearBought();
      await _refresh();
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('$count item yang sudah dibeli dibersihkan.')),
      );
    } on ApiException catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.userMessage)));
    }
  }

  @override
  Widget build(BuildContext context) {
    final isOwner = context.watch<AuthController>().session?.user.isOwner == true;
    final isOnline = context.watch<ConnectivityService>().isOnline;
    final pendingCount = _items.where((e) => !e.isBought).length;
    final boughtCount = _items.where((e) => e.isBought).length;

    return Scaffold(
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 6),
            child: Row(
              children: [
                Expanded(
                  child: FilledButton.icon(
                    key: const Key('shopping-copy-wa-btn'),
                    onPressed: _copyForWhatsApp,
                    style: FilledButton.styleFrom(backgroundColor: AppColors.forest),
                    icon: const Icon(Icons.copy, size: 18),
                    label: Text('Salin WA ($pendingCount)'),
                  ),
                ),
                const SizedBox(width: 8),
                IconButton.outlined(
                  onPressed: _loading ? null : _refresh,
                  icon: const Icon(Icons.sync),
                  tooltip: 'Sinkronkan',
                ),
                if (isOwner && boughtCount > 0 && isOnline) ...[
                  const SizedBox(width: 6),
                  IconButton.outlined(
                    onPressed: _clearBought,
                    icon: const Icon(Icons.cleaning_services_outlined),
                    tooltip: 'Bersihkan yang sudah dibeli',
                  ),
                ],
              ],
            ),
          ),
          SizedBox(
            height: 44,
            child: ListView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 16),
              children: [
                Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: ChoiceChip(
                    label: const Text('Semua'),
                    selected: _filterChannel == null,
                    onSelected: (_) {
                      setState(() => _filterChannel = null);
                      _refresh();
                    },
                  ),
                ),
                ...ShoppingSourceChannel.values.map(
                  (ch) => Padding(
                    padding: const EdgeInsets.only(right: 8),
                    child: ChoiceChip(
                      label: Text(ch.label),
                      selected: _filterChannel == ch,
                      onSelected: (_) {
                        setState(() => _filterChannel = ch);
                        _refresh();
                      },
                    ),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 6),
          Expanded(
            child: _loading
                ? const Center(child: CircularProgressIndicator())
                : _error != null
                    ? Center(child: Padding(padding: const EdgeInsets.all(20), child: Text(_error!)))
                    : _items.isEmpty
                        ? Center(
                            child: Padding(
                              padding: const EdgeInsets.all(24),
                              child: Column(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  const Icon(Icons.shopping_basket_outlined, size: 48, color: AppColors.muted),
                                  const SizedBox(height: 10),
                                  const Text(
                                    'Daftar belanja kulakan masih kosong',
                                    style: TextStyle(fontWeight: FontWeight.w700),
                                  ),
                                  const SizedBox(height: 6),
                                  const Text(
                                    'Catat barang yang mulai habis untuk dibeli di Bengalon, Sangatta, atau dipesan ke Sales.',
                                    textAlign: TextAlign.center,
                                    style: TextStyle(fontSize: 12, color: AppColors.muted),
                                  ),
                                ],
                              ),
                            ),
                          )
                        : RefreshIndicator(
                            onRefresh: _refresh,
                            child: ListView.separated(
                              padding: const EdgeInsets.fromLTRB(16, 4, 16, 84),
                              itemCount: _items.length,
                              separatorBuilder: (_, _) => const SizedBox(height: 8),
                              itemBuilder: (_, idx) {
                                final item = _items[idx];
                                return Card(
                                  color: item.isBought ? Colors.grey.shade100 : Colors.white,
                                  child: CheckboxListTile(
                                    value: item.isBought,
                                    controlAffinity: ListTileControlAffinity.leading,
                                    onChanged: (_) async {
                                      await context.read<ShoppingListRepository>().toggleBought(
                                            item: item,
                                            isOnline: isOnline,
                                          );
                                      await _refresh();
                                    },
                                    title: Text(
                                      '${item.itemName} · ${item.qtyLabel}',
                                      style: TextStyle(
                                        fontWeight: FontWeight.w700,
                                        decoration: item.isBought
                                            ? TextDecoration.lineThrough
                                            : TextDecoration.none,
                                        color: item.isBought ? AppColors.muted : AppColors.ink,
                                      ),
                                    ),
                                    subtitle: Text(
                                      '${item.sourceChannel.label}'
                                      '${item.supplierOrNote != null && item.supplierOrNote!.isNotEmpty ? ' · ${item.supplierOrNote}' : ''}'
                                      '${item.pendingSync ? ' · Menunggu sinyal' : ''}',
                                      style: const TextStyle(fontSize: 12),
                                    ),
                                    secondary: isOwner
                                        ? IconButton(
                                            icon: const Icon(Icons.delete_outline, color: AppColors.danger),
                                            onPressed: () async {
                                              try {
                                                await context.read<ShoppingListRepository>().deleteNote(item);
                                                await _refresh();
                                              } on ApiException catch (e) {
                                                if (!context.mounted) return;
                                                ScaffoldMessenger.of(context).showSnackBar(
                                                  SnackBar(content: Text(e.userMessage)),
                                                );
                                              }
                                            },
                                          )
                                        : null,
                                  ),
                                );
                              },
                            ),
                          ),
          ),
        ],
      ),
      floatingActionButton: FloatingActionButton.extended(
        key: const Key('shopping-add-fab'),
        onPressed: _openAddDialog,
        backgroundColor: AppColors.forest,
        foregroundColor: Colors.white,
        icon: const Icon(Icons.add),
        label: const Text('Catat Belanja'),
      ),
    );
  }
}
