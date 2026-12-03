import { AppError } from '../../errors/AppError.js';
import { ConflictError } from '../../errors/ConflictError.js';
import { ERROR_CODES } from '../../errors/errorCodes.js';
import { toInventoryBatch } from './inventory.mapper.js';
import { assertInventoryManage, assertInventoryRead } from './inventory.policy.js';
import { inventoryRepository } from './inventory.repository.js';
import { EXPIRY_WINDOW_DAYS, LOW_STOCK_UNITS } from './inventory.thresholds.js';
function missing(message) { return new AppError({ message, code: ERROR_CODES.RESOURCE_NOT_FOUND, statusCode: 404 }); }
export function createInventoryService(repository = inventoryRepository) { return {
  async listCategories(auth) { assertInventoryRead(auth); return repository.listCategories(); },
  async listGoodsCatalogForDonors() {
    // Donors see one plain, alphabetical product list. Items a clerk later received under a
    // different SKU must not appear twice, so entries are de-duplicated by name and unit.
    const seen = new Set();
    return (await repository.listActiveItemsForDonors()).filter((item) => {
      const key = `${item.name.trim().toLowerCase()}|${item.unit.trim().toLowerCase()}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  },
  async createCategory(auth, input) { assertInventoryManage(auth); return repository.createCategory(input); },
  async listLocations(auth) { assertInventoryRead(auth); return repository.listLocations(); },
  async createLocation(auth, input) { assertInventoryManage(auth); return repository.createLocation(input); },
  async receivePhysicalDonation(auth, donationId, input) { assertInventoryManage(auth); const donation = await repository.findPhysicalDonation(donationId); if (!donation) throw missing('Physical donation not found.'); if (!['ACCEPTED','DEPOSIT_PENDING','DEPOSIT_MATCHED'].includes(donation.status)) throw new ConflictError('Only donor-confirmed and inspector-accepted goods can enter inventory.'); const location = await repository.findLocation(input.locationId); if (!location?.active) throw new ConflictError('Inventory location is unavailable.'); const accepted = donation.lines.filter((line) => line.lineType === 'GOODS' && line.acceptedQuantity > 0 && ['ACCEPTED','PARTIALLY_ACCEPTED'].includes(line.inspectionStatus)); if (accepted.length !== input.lines.length || accepted.some((line) => !input.lines.some((entry) => entry.lineId === line.id))) throw new ConflictError('Every accepted goods line must be received exactly once.'); const catalogItems = new Map(); for (const line of accepted) { const item = await repository.findCatalogItem(line.itemName, line.unit); if (!item) throw new ConflictError(`"${line.itemName}" is not in the goods catalog. Ask an administrator to add it before receiving this donation.`); catalogItems.set(line.id, item); } const batches = []; for (const config of input.lines) { const line = accepted.find((entry) => entry.id === config.lineId); try { batches.push(await repository.receiveLine({ line, locationId: input.locationId, itemId: catalogItems.get(line.id).id, batchNumber: config.batchNumber, expiresAt: config.expiresAt }, auth.user.id)); } catch (error) { if (error.code !== 'P2002') throw error; const existing = await repository.findBatchBySource(line.id); if (!existing || existing.batchNumber !== config.batchNumber || existing.locationId !== input.locationId) throw new ConflictError('This donation line was already received with different batch details.'); batches.push(existing); } } return batches.map(toInventoryBatch); },
  async get(auth, id) { assertInventoryRead(auth); const batch = await repository.findBatch(id); if (!batch) throw missing('Inventory batch not found.'); return toInventoryBatch(batch); },
  async list(auth, query) { assertInventoryRead(auth); const result = await repository.list(query); return { ...result, items: result.items.map(toInventoryBatch), thresholds: { lowStockUnits: LOW_STOCK_UNITS, expiryWindowDays: EXPIRY_WINDOW_DAYS } }; },
  async adjust(auth, batchId, input) { assertInventoryManage(auth); const batch = await repository.findBatch(batchId); if (!batch) throw missing('Inventory batch not found.'); if (['EXPIRED','DISPOSED'].includes(batch.status)) throw new ConflictError('Closed inventory batches cannot be adjusted.'); try { const updated = await repository.adjust(batchId, input.quantity, input.reason, input.referenceId, auth.user.id); if (!updated) throw new ConflictError('Adjustment would make available stock negative.'); return toInventoryBatch(updated); } catch (error) { if (error.code === 'P2002') return toInventoryBatch(await repository.findBatch(batchId)); throw error; } }
}; }
export const inventoryService = createInventoryService();
