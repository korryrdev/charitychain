import { inventoryService } from './inventory.service.js';
import { reservationService } from './reservation.service.js';
import { stockCountService } from './stockCount.service.js';
export function createInventoryController({ inventory = inventoryService, reservations = reservationService, counts = stockCountService } = {}) {
  const handle = (operation) => async (req,res,next) => { try { await operation(req,res); } catch (error) { next(error); } };
  return {
    listCategories: handle(async (req,res) => res.json({ categories: await inventory.listCategories(req.auth) })),
    listGoodsCatalog: handle(async (req,res) => res.json({ items: await inventory.listGoodsCatalogForDonors() })),
    createCategory: handle(async (req,res) => res.status(201).json({ category: await inventory.createCategory(req.auth, req.body) })),
    listLocations: handle(async (req,res) => res.json({ locations: await inventory.listLocations(req.auth) })),
    createLocation: handle(async (req,res) => res.status(201).json({ location: await inventory.createLocation(req.auth, req.body) })),
    receive: handle(async (req,res) => res.status(201).json({ batches: await inventory.receivePhysicalDonation(req.auth, req.params.donationId, req.body) })),
    get: handle(async (req,res) => res.json({ batch: await inventory.get(req.auth, req.params.batchId) })),
    list: handle(async (req,res) => res.json(await inventory.list(req.auth, req.query))),
    adjust: handle(async (req,res) => res.json({ batch: await inventory.adjust(req.auth, req.params.batchId, req.body) })),
    reserve: handle(async (req,res) => res.status(201).json({ reservation: await reservations.reserve(req.auth, req.body) })),
    release: handle(async (req,res) => res.json({ reservation: await reservations.release(req.auth, req.params.reservationId) })),
    fulfill: handle(async (req,res) => res.json({ reservation: await reservations.fulfill(req.auth, req.params.reservationId) })),
    count: handle(async (req,res) => res.status(201).json({ count: await counts.count(req.auth, req.body) }))
  };
}
export const inventoryController = createInventoryController();
