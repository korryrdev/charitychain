'use strict';

import { eventHandlers as defaultEventHandlers } from './eventHandlers.js';
import { blockchainOutboxRelayer as defaultRelayer } from '../integrations/blockchain/outboxRelayer.js';

export const BLOCKCHAIN_OUTBOX_EVENTS = Object.freeze([
  'donation.recorded',
  'case.submitted',
  'case.decided',
  'case.authorized',
  'disbursement.recorded',
  'student_disbursement.completed',
  'physical_cash.received',
  'inventory.batch_received',
  'goods.released',
  'inventory.stock_moved',
  'items.issued',
  'report.generated',
  'daily_digest.anchored'
]);

/**
 * Registers idempotent blockchain relayer handlers onto the application event registry.
 * Returns an unregister callback that detaches all registered listeners.
 */
export function registerBlockchainHandlers({
  handlers = defaultEventHandlers,
  relayer = defaultRelayer
} = {}) {
  const unregisters = BLOCKCHAIN_OUTBOX_EVENTS.map((eventName) =>
    handlers.register(eventName, (event) => relayer.handleEvent(event))
  );

  return () => {
    for (const unregister of unregisters) {
      unregister();
    }
  };
}
