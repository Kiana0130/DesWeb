import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../../../core/errors/api_exception.dart';
import '../../../core/network/connectivity_service.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/theme/ui_feedback.dart';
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

  Future<void> _openAddOrEditDialog({ShoppingNoteItem? existing}) async {
    final nameCtrl = TextEditingController(text: existing?.itemName ?? '');
    final qtyCtrl = TextEditingController(text: existing?.qtyLabel ?? '');
    final noteCtrl = TextEditingController(text: existing?.supplierOrNote ?? '');
    var selectedChannel = existing?.sourceChannel ?? _filterChannel ?? ShoppingSourceChannel.bengalon;

    final saved = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      builder: (ctx) => SafeArea(
        top: false,
        child: StatefulBuilder(
          builder: (ctx, setModalState) => Padding(
            padding: EdgeInsets.fromLTRB(
              16,
              8,
              16,
              MediaQuery.of(ctx).viewInsets.bottom + 20,
            ),
            child: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(
                    existing == null ? 'Catat Barang Mau Habis' : 'Edit Catatan Belanja',
                    style: AppText.sectionTitle,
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
                    style: AppText.label,
                  ),
                  const SizedBox(height: 6),
                  Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: ShoppingSourceChannel.values.map((ch) {
                      return ChoiceChip(
                        label: Text(ch.label),
                        selected: selectedChannel == ch,
                        onSelected: (_) {
                          PosHaptics.tap();
                          setModalState(() => selectedChannel = ch);
                        },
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
                    icon: Icon(existing == null ? Icons.add : Icons.save),
                    label: Text(existing == null ? 'Simpan ke Daftar Belanja' : 'Simpan Perubahan'),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );

    if (saved == true && mounted) {
      final repo = context.read<ShoppingListRepository>();
      final isOnline = context.read<ConnectivityService>().isOnline;
      if (existing != null) {
        await repo.updateNote(
          item: existing,
          itemName: nameCtrl.text.trim(),
          qtyLabel: qtyCtrl.text.trim(),
          sourceChannel: selectedChannel,
          supplierOrNote: noteCtrl.text.trim(),
          isOnline: isOnline,
        );
      } else {
        final actorName = context.read<AuthController>().session?.user.fullName ?? 'Keluarga';
        await repo.addNote(
          itemName: nameCtrl.text.trim(),
          qtyLabel: qtyCtrl.text.trim(),
          sourceChannel: selectedChannel,
          supplierOrNote: noteCtrl.text.trim(),
          actorName: actorName,
          isOnline: isOnline,
        );
      }
      PosHaptics.success();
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
    PosHaptics.success();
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

    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(
            AppSpacing.md,
            AppSpacing.sm,
            AppSpacing.md,
            AppSpacing.xs,
          ),
          child: Row(
            children: [
              Expanded(
                child: Text(
                  '$pendingCount belum dibeli · $boughtCount selesai',
                  style: AppText.label,
                ),
              ),
              IconButton.outlined(
                onPressed: _loading
                    ? null
                    : () {
                        PosHaptics.tap();
                        _refresh();
                      },
                icon: const Icon(Icons.sync, size: 20),
                tooltip: 'Sinkronkan',
              ),
              if (isOwner && boughtCount > 0 && isOnline) ...[
                const SizedBox(width: AppSpacing.xs),
                IconButton.outlined(
                  onPressed: () {
                    PosHaptics.tap();
                    _clearBought();
                  },
                  icon: const Icon(Icons.cleaning_services_outlined, size: 20),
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
            padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
            children: [
              Padding(
                padding: const EdgeInsets.only(right: AppSpacing.xs),
                child: ChoiceChip(
                  label: const Text('Semua'),
                  selected: _filterChannel == null,
                  onSelected: (_) {
                    PosHaptics.tap();
                    setState(() => _filterChannel = null);
                    _refresh();
                  },
                ),
              ),
              ...ShoppingSourceChannel.values.map(
                (ch) => Padding(
                  padding: const EdgeInsets.only(right: AppSpacing.xs),
                  child: ChoiceChip(
                    label: Text(ch.label),
                    selected: _filterChannel == ch,
                    onSelected: (_) {
                      PosHaptics.tap();
                      setState(() => _filterChannel = ch);
                      _refresh();
                    },
                  ),
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: AppSpacing.xs),
        Expanded(
          child: _loading
              ? const SkeletonCardList(itemCount: 4)
              : _error != null
                  ? Center(
                      child: Padding(
                        padding: const EdgeInsets.all(AppSpacing.lg),
                        child: Text(_error!, style: AppText.body),
                      ),
                    )
                  : _items.isEmpty
                      ? Center(
                          child: Padding(
                            padding: const EdgeInsets.all(AppSpacing.xl),
                            child: Column(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                const Icon(
                                  Icons.shopping_basket_outlined,
                                  size: 48,
                                  color: AppColors.muted,
                                ),
                                const SizedBox(height: AppSpacing.sm),
                                const Text(
                                  'Daftar belanja kulakan masih kosong',
                                  style: AppText.sectionTitle,
                                ),
                                const SizedBox(height: AppSpacing.xs),
                                const Text(
                                  'Catat barang yang mulai habis untuk dibeli di Bengalon, Sangatta, atau dipesan ke Sales.',
                                  textAlign: TextAlign.center,
                                  style: AppText.bodyMuted,
                                ),
                              ],
                            ),
                          ),
                        )
                      : RefreshIndicator(
                          onRefresh: _refresh,
                          child: ListView.separated(
                            padding: const EdgeInsets.fromLTRB(
                              AppSpacing.md,
                              AppSpacing.xxs,
                              AppSpacing.md,
                              AppSpacing.md,
                            ),
                            itemCount: _items.length,
                            separatorBuilder: (_, _) => const SizedBox(height: AppSpacing.xs),
                            itemBuilder: (_, idx) {
                              final item = _items[idx];
                              return AnimatedContainer(
                                duration: const Duration(milliseconds: 200),
                                curve: Curves.easeOutCubic,
                                decoration: BoxDecoration(
                                  color: item.isBought ? AppColors.surfaceMuted : Colors.white,
                                  borderRadius: BorderRadius.circular(AppRadius.lg),
                                  border: Border.all(
                                    color: item.pendingSync
                                        ? AppColors.creamBorder
                                        : AppColors.line,
                                  ),
                                ),
                                child: CheckboxListTile(
                                  value: item.isBought,
                                  controlAffinity: ListTileControlAffinity.leading,
                                  shape: RoundedRectangleBorder(
                                    borderRadius: BorderRadius.circular(AppRadius.lg),
                                  ),
                                  onChanged: (_) async {
                                    PosHaptics.tap();
                                    await context.read<ShoppingListRepository>().toggleBought(
                                          item: item,
                                          isOnline: isOnline,
                                        );
                                    await _refresh();
                                  },
                                  title: Text(
                                    '${item.itemName} · ${item.qtyLabel}',
                                    style: TextStyle(
                                      fontSize: 15,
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
                                    style: item.pendingSync
                                        ? AppText.caption.copyWith(
                                            color: AppColors.warning,
                                            fontWeight: FontWeight.w700,
                                          )
                                        : AppText.caption,
                                  ),
                                  secondary: Row(
                                    mainAxisSize: MainAxisSize.min,
                                    children: [
                                      IconButton(
                                        icon: const Icon(
                                          Icons.edit_outlined,
                                          size: 20,
                                          color: AppColors.inkSoft,
                                        ),
                                        tooltip: 'Edit catatan',
                                        onPressed: () {
                                          PosHaptics.tap();
                                          _openAddOrEditDialog(existing: item);
                                        },
                                      ),
                                      if (isOwner)
                                        IconButton(
                                          icon: const Icon(
                                            Icons.delete_outline,
                                            color: AppColors.danger,
                                          ),
                                          tooltip: 'Hapus catatan',
                                          onPressed: () async {
                                            PosHaptics.tap();
                                            try {
                                              await context
                                                  .read<ShoppingListRepository>()
                                                  .deleteNote(item);
                                              await _refresh();
                                            } on ApiException catch (e) {
                                              if (!context.mounted) return;
                                              ScaffoldMessenger.of(context).showSnackBar(
                                                SnackBar(content: Text(e.userMessage)),
                                              );
                                            }
                                          },
                                        ),
                                    ],
                                  ),
                                ),
                              );
                            },
                          ),
                        ),
        ),
        // Thumb Zone Bar: Salin WA + Catat Belanja sejajar rapi di bawah layar (mudah 1 tangan)
        ThumbZoneBar(
          child: Row(
            children: [
              Expanded(
                child: OutlinedButton.icon(
                  key: const Key('shopping-copy-wa-btn'),
                  onPressed: _copyForWhatsApp,
                  icon: const Icon(Icons.copy, size: 18),
                  label: Text('Salin WA ($pendingCount)'),
                ),
              ),
              const SizedBox(width: AppSpacing.xs),
              Expanded(
                child: FilledButton.icon(
                  key: const Key('shopping-add-fab'),
                  onPressed: () {
                    PosHaptics.tap();
                    _openAddOrEditDialog();
                  },
                  icon: const Icon(Icons.add, size: 20),
                  label: const Text('Catat Belanja'),
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }
}
