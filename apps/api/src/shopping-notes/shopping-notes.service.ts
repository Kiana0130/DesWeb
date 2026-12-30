import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, desc, eq } from 'drizzle-orm';

import type { AuthenticatedUser } from '../common/auth/auth.types.js';
import { DRIZZLE_DB } from '../database/database.constants.js';
import type { DrizzleDb } from '../database/database.provider.js';
import { shoppingNotes, users } from '../database/schema/index.js';
import type {
  CreateShoppingNoteDto,
  ListShoppingNotesQueryDto,
  UpdateShoppingNoteDto,
} from './dto/shopping-notes.dto.js';

export interface ShoppingNoteResponse {
  id: string;
  productId: string | null;
  itemName: string;
  qtyLabel: string;
  sourceChannel: string;
  supplierOrNote: string | null;
  isBought: boolean;
  createdBy: string;
  createdByName: string;
  checkedBy: string | null;
  checkedByName: string | null;
  checkedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

@Injectable()
export class ShoppingNotesService {
  constructor(@Inject(DRIZZLE_DB) private readonly db: DrizzleDb) {}

  private async mapRows(rows: (typeof shoppingNotes.$inferSelect)[]): Promise<ShoppingNoteResponse[]> {
    if (rows.length === 0) return [];
    const allUsers = await this.db
      .select({ id: users.id, fullName: users.fullName })
      .from(users);
    const userNames = new Map(allUsers.map((u) => [u.id, u.fullName]));

    return rows.map((row) => ({
      id: row.id,
      productId: row.productId,
      itemName: row.itemName,
      qtyLabel: row.qtyLabel,
      sourceChannel: row.sourceChannel,
      supplierOrNote: row.supplierOrNote,
      isBought: row.isBought,
      createdBy: row.createdBy,
      createdByName: userNames.get(row.createdBy) ?? 'Anggota Toko',
      checkedBy: row.checkedBy,
      checkedByName: row.checkedBy ? (userNames.get(row.checkedBy) ?? 'Anggota Toko') : null,
      checkedAt: row.checkedAt ? row.checkedAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    }));
  }

  async list(query: ListShoppingNotesQueryDto): Promise<ShoppingNoteResponse[]> {
    const conditions = [];
    if (query.sourceChannel) {
      conditions.push(eq(shoppingNotes.sourceChannel, query.sourceChannel));
    }
    if (query.includeBought === false) {
      conditions.push(eq(shoppingNotes.isBought, false));
    }

    const rows = await this.db
      .select()
      .from(shoppingNotes)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(asc(shoppingNotes.isBought), desc(shoppingNotes.updatedAt));

    return this.mapRows(rows);
  }

  async create(dto: CreateShoppingNoteDto, actor: AuthenticatedUser): Promise<ShoppingNoteResponse> {
    const [inserted] = await this.db
      .insert(shoppingNotes)
      .values({
        productId: dto.productId ?? null,
        itemName: dto.itemName.trim(),
        qtyLabel: dto.qtyLabel.trim(),
        sourceChannel: dto.sourceChannel ?? 'BENGALON',
        supplierOrNote: dto.supplierOrNote?.trim() || null,
        isBought: false,
        createdBy: actor.userId,
      })
      .returning();

    const mapped = await this.mapRows([inserted]);
    return mapped[0];
  }

  async update(
    id: string,
    dto: UpdateShoppingNoteDto,
    actor: AuthenticatedUser,
  ): Promise<ShoppingNoteResponse> {
    const [existing] = await this.db
      .select()
      .from(shoppingNotes)
      .where(eq(shoppingNotes.id, id))
      .limit(1);

    if (!existing) {
      throw new NotFoundException({
        code: 'RESOURCE_NOT_FOUND',
        message: 'Catatan belanja tidak ditemukan.',
      });
    }

    const now = new Date();
    const nextIsBought = dto.isBought ?? existing.isBought;

    const [updated] = await this.db
      .update(shoppingNotes)
      .set({
        itemName: dto.itemName !== undefined ? dto.itemName.trim() : existing.itemName,
        qtyLabel: dto.qtyLabel !== undefined ? dto.qtyLabel.trim() : existing.qtyLabel,
        sourceChannel: dto.sourceChannel ?? existing.sourceChannel,
        supplierOrNote:
          dto.supplierOrNote !== undefined
            ? dto.supplierOrNote?.trim() || null
            : existing.supplierOrNote,
        isBought: nextIsBought,
        checkedBy:
          dto.isBought !== undefined
            ? nextIsBought
              ? actor.userId
              : null
            : existing.checkedBy,
        checkedAt:
          dto.isBought !== undefined ? (nextIsBought ? now : null) : existing.checkedAt,
        updatedAt: now,
      })
      .where(eq(shoppingNotes.id, id))
      .returning();

    const mapped = await this.mapRows([updated]);
    return mapped[0];
  }

  async remove(id: string): Promise<{ deletedId: string }> {
    const deleted = await this.db
      .delete(shoppingNotes)
      .where(eq(shoppingNotes.id, id))
      .returning({ id: shoppingNotes.id });

    if (deleted.length === 0) {
      throw new NotFoundException({
        code: 'RESOURCE_NOT_FOUND',
        message: 'Catatan belanja tidak ditemukan.',
      });
    }

    return { deletedId: deleted[0].id };
  }

  async clearBought(): Promise<{ deletedCount: number }> {
    const deleted = await this.db
      .delete(shoppingNotes)
      .where(eq(shoppingNotes.isBought, true))
      .returning({ id: shoppingNotes.id });

    return { deletedCount: deleted.length };
  }
}
