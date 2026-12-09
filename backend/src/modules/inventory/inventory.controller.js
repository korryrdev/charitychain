import { requestAuditContext } from '../../middleware/auditContext.js';
import { auditLogsService } from '../auditLogs/auditLogs.service.js';
import { inventoryService } from './inventory.service.js';
import { reservationService } from './reservation.service.js';
import { stockCountService } from './stockCount.service.js';
export function createInventoryController({ inventory = inventoryService, reservations = reservationService, counts = stockCountService, auditLogs = auditLogsService } = {}) {
  const handle = (operation) => async (req,res,next) => { try { await operation(req,res); } catch (error) { next(error); } };
  return {
    listCategories: handle(async (req,res) => res.json({ categories: await inventory.listCategories(req.auth) })),
    listGoodsCatalog: handle(async (req,res) => res.json({ items: await inventory.listGoodsCatalogForDonors() })),
    createCategory: handle(async (req,res) => res.status(201).json({ category: await inventory.createCategory(req.auth, req.body) })),
    updateCategory: handle(async (req,res) => {
      const category = await inventory.updateCategory(req.auth, req.params.categoryId, req.body);
      await auditLogs.recordFromContext(requestAuditContext(req), {
        action: 'INVENTORY_CATEGORY_UPDATED',
        entityType: 'INVENTORY_CATEGORY',
        entityId: category.id,
        after: { code: category.code, name: category.name, active: category.active },
        reason: 'Administrator updated inventory goods category'
      });
      res.json({ category });
    }),
    deleteCategory: handle(async (req,res) => {
      const result = await inventory.deleteCategory(req.auth, req.params.categoryId);
      await auditLogs.recordFromContext(requestAuditContext(req), {
        action: 'INVENTORY_CATEGORY_DELETED',
        entityType: 'INVENTORY_CATEGORY',
        entityId: req.params.categoryId,
        after: { deleted: true },
        reason: 'Administrator deleted unused inventory goods category'
      });
      res.json(result);
    }),
    listItems: handle(async (req,res) => res.json({ items: await inventory.listItems(req.auth) })),
    createItem: handle(async (req,res) => {
      const item = await inventory.createItem(req.auth, req.body);
      await auditLogs.recordFromContext(requestAuditContext(req), {
        action: 'INVENTORY_ITEM_CREATED',
        entityType: 'INVENTORY_ITEM',
        entityId: item.id,
        after: { sku: item.sku, name: item.name, unit: item.unit, categoryId: item.categoryId, active: item.active },
        reason: 'Administrator added accepted donation item to goods catalog'
      });
      res.status(201).json({ item });
    }),
    updateItem: handle(async (req,res) => {
      const item = await inventory.updateItem(req.auth, req.params.itemId, req.body);
      await auditLogs.recordFromContext(requestAuditContext(req), {
        action: 'INVENTORY_ITEM_UPDATED',
        entityType: 'INVENTORY_ITEM',
        entityId: item.id,
        after: { sku: item.sku, name: item.name, unit: item.unit, categoryId: item.categoryId, active: item.active },
        reason: 'Administrator updated accepted donation item in goods catalog'
      });
      res.json({ item });
    }),
    deleteItem: handle(async (req,res) => {
      const result = await inventory.deleteItem(req.auth, req.params.itemId);
      await auditLogs.recordFromContext(requestAuditContext(req), {
        action: 'INVENTORY_ITEM_DELETED',
        entityType: 'INVENTORY_ITEM',
        entityId: req.params.itemId,
        after: { deleted: true },
        reason: 'Administrator removed unused accepted donation item from goods catalog'
      });
      res.json(result);
    }),
    listLocations: handle(async (req,res) => res.json({ locations: await inventory.listLocations(req.auth) })),
    createLocation: handle(async (req,res) => res.status(201).json({ location: await inventory.createLocation(req.auth, req.body) })),
    receive: handle(async (req,res) => {
      const batches = await inventory.receivePhysicalDonation(req.auth, req.params.donationId, req.body);
      await auditLogs.recordFromContext(requestAuditContext(req), {
        action: 'INVENTORY_BATCH_RECEIVED',
        entityType: 'PHYSICAL_DONATION',
        entityId: req.params.donationId,
        after: { batchCount: batches.length, locationId: req.body.locationId },
        reason: 'Approved physical goods booked into inventory store batches'
      });
      res.status(201).json({ batches });
    }),
    get: handle(async (req,res) => res.json({ batch: await inventory.get(req.auth, req.params.batchId) })),
    list: handle(async (req,res) => res.json(await inventory.list(req.auth, req.query))),
    adjust: handle(async (req,res) => {
      const batch = await inventory.adjust(req.auth, req.params.batchId, req.body);
      await auditLogs.recordFromContext(requestAuditContext(req), {
        action: 'INVENTORY_BATCH_ADJUSTED',
        entityType: 'INVENTORY_BATCH',
        entityId: req.params.batchId,
        after: { quantityDelta: req.body.quantity, referenceId: req.body.referenceId, status: batch.status },
        reason: req.body.reason
      });
      res.json({ batch });
    }),
    reserve: handle(async (req,res) => res.status(201).json({ reservation: await reservations.reserve(req.auth, req.body) })),
    release: handle(async (req,res) => res.json({ reservation: await reservations.release(req.auth, req.params.reservationId) })),
    fulfill: handle(async (req,res) => res.json({ reservation: await reservations.fulfill(req.auth, req.params.reservationId) })),
    count: handle(async (req,res) => {
      const count = await counts.count(req.auth, req.body);
      await auditLogs.recordFromContext(requestAuditContext(req), {
        action: 'INVENTORY_COUNT_RECORDED',
        entityType: 'STOCK_COUNT',
        entityId: count.id,
        after: { locationId: req.body.locationId, lineCount: count.lines?.length ?? 0 },
        reason: req.body.notes || 'Physical inventory count reconciled'
      });
      res.status(201).json({ count });
    })
  };
}
export const inventoryController = createInventoryController();
