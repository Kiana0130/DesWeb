import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import 'app_theme.dart';

/// Umpan balik sentuhan ringan (micro-interaction) agar interaksi satu tangan terasa mantap
/// tanpa mengganggu performa pada HP Android RAM 4 GB.
class PosHaptics {
  static void tap() {
    HapticFeedback.selectionClick();
  }

  static void success() {
    HapticFeedback.lightImpact();
  }

  static void confirm() {
    HapticFeedback.mediumImpact();
  }
}

/// Teks harga dengan efek pop halus ketika nominal berubah (total, kembalian, harga satuan),
/// tanpa menggandakan node Text di widget tree sehingga ramah aksesibilitas & TalkBack.
class AnimatedPriceText extends StatefulWidget {
  const AnimatedPriceText(
    this.text, {
    super.key,
    this.textKey,
    this.style,
  });

  final String text;
  final Key? textKey;
  final TextStyle? style;

  @override
  State<AnimatedPriceText> createState() => _AnimatedPriceTextState();
}

class _AnimatedPriceTextState extends State<AnimatedPriceText>
    with SingleTickerProviderStateMixin {
  late final AnimationController _ctrl;
  late final Animation<double> _scale;

  @override
  void initState() {
    super.initState();
    _ctrl = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 160),
      value: 1.0,
    );
    _scale = Tween<double>(begin: 0.94, end: 1.0).animate(
      CurvedAnimation(parent: _ctrl, curve: Curves.easeOutCubic),
    );
  }

  @override
  void didUpdateWidget(covariant AnimatedPriceText oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.text != widget.text) {
      _ctrl.forward(from: 0.0);
    }
  }

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return ScaleTransition(
      scale: _scale,
      child: Text(
        widget.text,
        key: widget.textKey,
        style: widget.style ?? AppText.priceTotal,
      ),
    );
  }
}

/// Skeleton loading halus berbentuk kartu agar layar tidak terasa berkedip saat memuat data.
class SkeletonCardList extends StatefulWidget {
  const SkeletonCardList({super.key, this.itemCount = 5});

  final int itemCount;

  @override
  State<SkeletonCardList> createState() => _SkeletonCardListState();
}

class _SkeletonCardListState extends State<SkeletonCardList>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller;

  @override
  void initState() {
    super.initState();
    _controller = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 950),
    )..repeat(reverse: true);
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: _controller,
      builder: (_, _) {
        final shade = Color.lerp(AppColors.surfaceMuted, AppColors.line, _controller.value)!;
        return ListView.separated(
          padding: const EdgeInsets.all(AppSpacing.md),
          itemCount: widget.itemCount,
          separatorBuilder: (_, _) => const SizedBox(height: AppSpacing.sm),
          itemBuilder: (_, _) => Container(
            padding: const EdgeInsets.all(AppSpacing.md),
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(AppRadius.lg),
              border: Border.all(color: AppColors.line),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Container(
                  height: 16,
                  width: 180,
                  decoration: BoxDecoration(
                    color: shade,
                    borderRadius: BorderRadius.circular(AppRadius.sm),
                  ),
                ),
                const SizedBox(height: AppSpacing.xs),
                Container(
                  height: 12,
                  width: 120,
                  decoration: BoxDecoration(
                    color: shade,
                    borderRadius: BorderRadius.circular(AppRadius.sm),
                  ),
                ),
                const SizedBox(height: AppSpacing.sm),
                Row(
                  children: [
                    Container(
                      height: 44,
                      width: 108,
                      decoration: BoxDecoration(
                        color: shade,
                        borderRadius: BorderRadius.circular(AppRadius.md),
                      ),
                    ),
                    const SizedBox(width: AppSpacing.xs),
                    Container(
                      height: 44,
                      width: 108,
                      decoration: BoxDecoration(
                        color: shade,
                        borderRadius: BorderRadius.circular(AppRadius.md),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        );
      },
    );
  }
}

/// Bilah aksi sticky di bagian bawah layar (zona ibu jari / thumb zone) agar tombol utama
/// nyaman dijangkau dengan satu tangan di HP layar besar.
class ThumbZoneBar extends StatelessWidget {
  const ThumbZoneBar({
    super.key,
    required this.child,
  });

  final Widget child;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.fromLTRB(
        AppSpacing.md,
        AppSpacing.sm,
        AppSpacing.md,
        AppSpacing.sm,
      ),
      decoration: const BoxDecoration(
        color: Colors.white,
        border: Border(top: BorderSide(color: AppColors.line)),
        boxShadow: [
          BoxShadow(
            color: Color(0x0F111827),
            blurRadius: 12,
            offset: Offset(0, -3),
          ),
        ],
      ),
      child: SafeArea(top: false, child: child),
    );
  }
}
