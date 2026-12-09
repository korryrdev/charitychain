import { Router } from 'express';
import { PERMISSIONS } from '../../constants/permissions.js';
import { authorize } from '../../middleware/authorize.js';
import { idempotency } from '../../middleware/idempotency.js';
import { validateRequest } from '../../middleware/validateRequest.js';
import { inventoryController } from './inventory.controller.js';
import {
  adjustmentSchema,
  createCategorySchema,
  createInventoryItemSchema,
  createLocationSchema,
  donationInventoryParamsSchema,
  inventoryCategoryParamsSchema,
  inventoryIdParamsSchema,
  inventoryItemParamsSchema,
  inventoryListQuerySchema,
  receiveDonationSchema,
  reservationIdParamsSchema,
  reservationSchema,
  stockCountSchema,
  updateCategorySchema,
  updateInventoryItemSchema
} from './inventory.validation.js';
export function createInventoryRouter(controller = inventoryController) {
  const router = Router();
  router.get('/', authorize(PERMISSIONS.INVENTORY_READ), validateRequest({ query: inventoryListQuerySchema }), controller.list);
  router.get('/categories', authorize(PERMISSIONS.INVENTORY_READ), controller.listCategories);
  router.get('/goods-catalog', controller.listGoodsCatalog);
  router.post('/categories', authorize(PERMISSIONS.INVENTORY_MANAGE), validateRequest({ body: createCategorySchema }), controller.createCategory);
  router.patch('/categories/:categoryId', authorize(PERMISSIONS.INVENTORY_MANAGE), validateRequest({ params: inventoryCategoryParamsSchema, body: updateCategorySchema }), controller.updateCategory);
  router.delete('/categories/:categoryId', authorize(PERMISSIONS.INVENTORY_MANAGE), validateRequest({ params: inventoryCategoryParamsSchema }), controller.deleteCategory);
  router.get('/items', authorize(PERMISSIONS.INVENTORY_READ), controller.listItems);
  router.post('/items', authorize(PERMISSIONS.INVENTORY_MANAGE), validateRequest({ body: createInventoryItemSchema }), controller.createItem);
  router.patch('/items/:itemId', authorize(PERMISSIONS.INVENTORY_MANAGE), validateRequest({ params: inventoryItemParamsSchema, body: updateInventoryItemSchema }), controller.updateItem);
  router.delete('/items/:itemId', authorize(PERMISSIONS.INVENTORY_MANAGE), validateRequest({ params: inventoryItemParamsSchema }), controller.deleteItem);
  router.get('/locations', authorize(PERMISSIONS.INVENTORY_READ), controller.listLocations);
  router.post('/locations', authorize(PERMISSIONS.INVENTORY_MANAGE), validateRequest({ body: createLocationSchema }), controller.createLocation);
  router.post('/receive/physical-donations/:donationId', authorize(PERMISSIONS.INVENTORY_MANAGE), validateRequest({ params: donationInventoryParamsSchema, body: receiveDonationSchema }), idempotency, controller.receive);
  router.post('/reservations', authorize(PERMISSIONS.INVENTORY_MANAGE), validateRequest({ body: reservationSchema }), idempotency, controller.reserve);
  router.post('/reservations/:reservationId/release', authorize(PERMISSIONS.INVENTORY_MANAGE), validateRequest({ params: reservationIdParamsSchema }), controller.release);
  router.post('/reservations/:reservationId/fulfill', authorize(PERMISSIONS.INVENTORY_MANAGE), validateRequest({ params: reservationIdParamsSchema }), controller.fulfill);
  router.post('/stock-counts', authorize(PERMISSIONS.INVENTORY_MANAGE), validateRequest({ body: stockCountSchema }), idempotency, controller.count);
  router.get('/:batchId', authorize(PERMISSIONS.INVENTORY_READ), validateRequest({ params: inventoryIdParamsSchema }), controller.get);
  router.post('/:batchId/adjustments', authorize(PERMISSIONS.INVENTORY_MANAGE), validateRequest({ params: inventoryIdParamsSchema, body: adjustmentSchema }), idempotency, controller.adjust);
  return router;
}
export const inventoryRouter = createInventoryRouter();
