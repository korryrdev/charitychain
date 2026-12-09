import { randomBytes } from 'node:crypto';
import { AppError } from '../../errors/AppError.js';
import { ConflictError } from '../../errors/ConflictError.js';
import { ERROR_CODES } from '../../errors/errorCodes.js';
import { toInventoryBatch } from './inventory.mapper.js';
import { assertInventoryManage, assertInventoryRead } from './inventory.policy.js';
import { inventoryRepository } from './inventory.repository.js';
import { EXPIRY_WINDOW_DAYS, LOW_STOCK_UNITS } from './inventory.thresholds.js';

function missing(message) {
  return new AppError({ message, code: ERROR_CODES.RESOURCE_NOT_FOUND, statusCode: 404 });
}

function buildItemSku(name, suffix = '') {
  const slug =
    name
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, suffix ? 42 : 52) || 'GOOD';
  return suffix ? `ITEM-${slug}-${suffix}` : `ITEM-${slug}`;
}

function isSkuUniqueCollision(error) {
  if (error?.code !== 'P2002') return false;
  const target = Array.isArray(error.meta?.target) ? error.meta.target.join(',') : String(error.meta?.target ?? '');
  return target.toLowerCase().includes('sku');
}

export function createInventoryService(repository = inventoryRepository) {
  return {
    async listCategories(auth) {
      assertInventoryRead(auth);
      return repository.listCategories();
    },
    async listGoodsCatalogForDonors() {
      // Donors see one plain, alphabetical product list of admin-approved active items only.
      // Items a clerk later received under a different SKU must not appear twice, so entries
      // are de-duplicated by name and unit.
      const seen = new Set();
      return (await repository.listActiveItemsForDonors()).filter((item) => {
        const key = `${item.name.trim().toLowerCase()}|${item.unit.trim().toLowerCase()}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    },
    async createCategory(auth, input) {
      assertInventoryManage(auth);
      return repository.createCategory(input);
    },
    async updateCategory(auth, categoryId, input) {
      assertInventoryManage(auth);
      const existing = await repository.findCategory(categoryId);
      if (!existing) throw missing('Inventory category not found.');
      const data = {
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.description !== undefined
          ? { description: input.description === null || input.description.trim() === '' ? null : input.description.trim() }
          : {}),
        ...(input.active !== undefined ? { active: input.active } : {})
      };
      return repository.updateCategory(categoryId, data);
    },
    async deleteCategory(auth, categoryId) {
      assertInventoryManage(auth);
      const existing = await repository.findCategory(categoryId);
      if (!existing) throw missing('Inventory category not found.');
      if ((existing._count?.items ?? 0) > 0) {
        throw new ConflictError(
          'Categories that still contain items cannot be deleted. Remove or reassign their items first, or disable the category.'
        );
      }
      try {
        await repository.deleteCategory(categoryId);
        return { id: existing.id, deleted: true };
      } catch (error) {
        if (error?.code === 'P2003') {
          throw new ConflictError(
            'Categories that still contain items cannot be deleted. Remove or reassign their items first, or disable the category.'
          );
        }
        throw error;
      }
    },
    async listItems(auth) {
      assertInventoryRead(auth);
      return repository.listItems();
    },
    async createItem(auth, input) {
      assertInventoryManage(auth);
      const category = await repository.findCategory(input.categoryId);
      if (!category) throw missing('Inventory category not found.');
      const name = input.name.trim();
      const normalizedName = name.toLowerCase();
      const unit = input.unit.trim();
      const active = input.active ?? true;

      if (input.sku) {
        try {
          return await repository.createItem({
            categoryId: category.id,
            sku: input.sku.trim().toUpperCase(),
            name,
            normalizedName,
            unit,
            active
          });
        } catch (error) {
          if (error?.code === 'P2002') {
            throw new ConflictError(
              isSkuUniqueCollision(error)
                ? 'An item with that SKU already exists.'
                : 'An item with that name and unit already exists in this category.'
            );
          }
          throw error;
        }
      }

      const unitSlug = unit.toUpperCase().replace(/[^A-Z0-9]+/g, '').slice(0, 8);
      for (let attempt = 0; attempt < 4; attempt += 1) {
        const suffix =
          attempt === 0
            ? ''
            : attempt === 1 && unitSlug
              ? unitSlug
              : randomBytes(3).toString('hex').toUpperCase();
        try {
          return await repository.createItem({
            categoryId: category.id,
            sku: buildItemSku(name, suffix),
            name,
            normalizedName,
            unit,
            active
          });
        } catch (error) {
          if (error?.code !== 'P2002') throw error;
          if (!isSkuUniqueCollision(error)) {
            throw new ConflictError('An item with that name and unit already exists in this category.');
          }
          if (attempt === 3) {
            throw new ConflictError('Could not generate a unique SKU for this item. Please retry.');
          }
        }
      }
    },
    async updateItem(auth, itemId, input) {
      assertInventoryManage(auth);
      const existing = await repository.findItem(itemId);
      if (!existing) throw missing('Inventory item not found.');
      if (input.categoryId !== undefined) {
        const category = await repository.findCategory(input.categoryId);
        if (!category) throw missing('Inventory category not found.');
      }
      const data = {
        ...(input.categoryId !== undefined ? { categoryId: input.categoryId } : {}),
        ...(input.name !== undefined
          ? { name: input.name.trim(), normalizedName: input.name.trim().toLowerCase() }
          : {}),
        ...(input.unit !== undefined ? { unit: input.unit.trim() } : {}),
        ...(input.active !== undefined ? { active: input.active } : {})
      };
      try {
        return await repository.updateItem(itemId, data);
      } catch (error) {
        if (error?.code === 'P2002') {
          throw new ConflictError('An item with that name and unit already exists in this category.');
        }
        throw error;
      }
    },
    async deleteItem(auth, itemId) {
      assertInventoryManage(auth);
      const existing = await repository.findItem(itemId);
      if (!existing) throw missing('Inventory item not found.');
      if ((existing._count?.batches ?? 0) > 0) {
        throw new ConflictError(
          'Items with recorded stock batches cannot be deleted. Hide the item instead so donors can no longer select it.'
        );
      }
      try {
        await repository.deleteItem(itemId);
        return { id: existing.id, deleted: true };
      } catch (error) {
        if (error?.code === 'P2003') {
          throw new ConflictError(
            'Items with recorded stock batches cannot be deleted. Hide the item instead so donors can no longer select it.'
          );
        }
        throw error;
      }
    },
    async listLocations(auth) {
      assertInventoryRead(auth);
      return repository.listLocations();
    },
    async createLocation(auth, input) {
      assertInventoryManage(auth);
      return repository.createLocation(input);
    },
    async receivePhysicalDonation(auth, donationId, input) {
      assertInventoryManage(auth);
      const donation = await repository.findPhysicalDonation(donationId);
      if (!donation) throw missing('Physical donation not found.');
      if (!['ACCEPTED', 'DEPOSIT_PENDING', 'DEPOSIT_MATCHED'].includes(donation.status)) {
        throw new ConflictError('Only donor-confirmed and inspector-accepted goods can enter inventory.');
      }
      const location = await repository.findLocation(input.locationId);
      if (!location?.active) throw new ConflictError('Inventory location is unavailable.');
      const accepted = donation.lines.filter(
        (line) =>
          line.lineType === 'GOODS' &&
          line.acceptedQuantity > 0 &&
          ['ACCEPTED', 'PARTIALLY_ACCEPTED'].includes(line.inspectionStatus)
      );
      if (
        accepted.length !== input.lines.length ||
        accepted.some((line) => !input.lines.some((entry) => entry.lineId === line.id))
      ) {
        throw new ConflictError('Every accepted goods line must be received exactly once.');
      }
      const catalogItems = new Map();
      for (const line of accepted) {
        const item = await repository.findCatalogItem(line.itemName, line.unit);
        if (!item) {
          throw new ConflictError(
            `"${line.itemName}" is not in the goods catalog. Ask an administrator to add it before receiving this donation.`
          );
        }
        catalogItems.set(line.id, item);
      }
      const batches = [];
      for (const config of input.lines) {
        const line = accepted.find((entry) => entry.id === config.lineId);
        try {
          batches.push(
            await repository.receiveLine(
              {
                line,
                locationId: input.locationId,
                itemId: catalogItems.get(line.id).id,
                batchNumber: config.batchNumber,
                expiresAt: config.expiresAt
              },
              auth.user.id
            )
          );
        } catch (error) {
          if (error.code !== 'P2002') throw error;
          const existing = await repository.findBatchBySource(line.id);
          if (!existing || existing.batchNumber !== config.batchNumber || existing.locationId !== input.locationId) {
            throw new ConflictError('This donation line was already received with different batch details.');
          }
          batches.push(existing);
        }
      }
      return batches.map(toInventoryBatch);
    },
    async autoReceiveConfirmedGoods(donationId, actorUserId) {
      const donation = await repository.findPhysicalDonation(donationId);
      if (!donation || !['CONFIRMED', 'ACCEPTED', 'DEPOSIT_PENDING', 'DEPOSIT_MATCHED'].includes(donation.status)) return [];
      const goodsLines = donation.lines.filter((line) => line.lineType === 'GOODS' && line.quantity > 0);
      if (goodsLines.length === 0) return [];
      const locations = await repository.listLocations();
      const defaultLocation = locations.find((loc) => loc.active && loc.code === 'MAIN') ?? locations.find((loc) => loc.active);
      if (!defaultLocation) return [];
      const batches = [];
      for (const [index, line] of goodsLines.entries()) {
        const existing = await repository.findBatchBySource(line.id);
        if (existing) {
          batches.push(existing);
          continue;
        }
        const item = await repository.findCatalogItem(line.itemName, line.unit);
        if (!item) continue;
        const acceptedQuantity = line.acceptedQuantity ?? line.quantity;
        if (line.acceptedQuantity === null || line.inspectionStatus === 'PENDING') {
          await repository.acceptConfirmedGoodsLine(line.id, acceptedQuantity);
        }
        const batchNumber = `B-${donation.id.slice(0, 8).toUpperCase()}-${index + 1}`;
        try {
          batches.push(
            await repository.receiveLine(
              { line: { ...line, acceptedQuantity }, locationId: defaultLocation.id, itemId: item.id, batchNumber, expiresAt: null },
              actorUserId
            )
          );
        } catch (error) {
          if (error.code !== 'P2002') throw error;
          const concurrent = await repository.findBatchBySource(line.id);
          if (concurrent) batches.push(concurrent);
        }
      }
      if (batches.length === goodsLines.length && donation.status === 'CONFIRMED' && donation.kind === 'GOODS') {
        await repository.markDonationAccepted(donation.id);
      }
      return batches.map(toInventoryBatch);
    },
    async get(auth, id) {
      assertInventoryRead(auth);
      const batch = await repository.findBatch(id);
      if (!batch) throw missing('Inventory batch not found.');
      return toInventoryBatch(batch);
    },
    async list(auth, query) {
      assertInventoryRead(auth);
      const result = await repository.list(query);
      return {
        ...result,
        items: result.items.map(toInventoryBatch),
        thresholds: { lowStockUnits: LOW_STOCK_UNITS, expiryWindowDays: EXPIRY_WINDOW_DAYS }
      };
    },
    async adjust(auth, batchId, input) {
      assertInventoryManage(auth);
      const batch = await repository.findBatch(batchId);
      if (!batch) throw missing('Inventory batch not found.');
      if (['EXPIRED', 'DISPOSED'].includes(batch.status)) {
        throw new ConflictError('Closed inventory batches cannot be adjusted.');
      }
      try {
        const updated = await repository.adjust(batchId, input.quantity, input.reason, input.referenceId, auth.user.id);
        if (!updated) throw new ConflictError('Adjustment would make available stock negative.');
        return toInventoryBatch(updated);
      } catch (error) {
        if (error.code === 'P2002') return toInventoryBatch(await repository.findBatch(batchId));
        throw error;
      }
    }
  };
}
export const inventoryService = createInventoryService();
