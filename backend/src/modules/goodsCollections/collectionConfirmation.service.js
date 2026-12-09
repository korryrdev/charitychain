'use strict';

import { randomUUID } from 'node:crypto';
import { env } from '../../config/environment.js';
import { AppError } from '../../errors/AppError.js';
import { ERROR_CODES } from '../../errors/errorCodes.js';
import { blindIndex } from '../../security/encryption.js';
import { confirmationsRepository } from '../confirmations/confirmations.repository.js';
import { createConfirmationToken, hashConfirmationToken } from '../confirmations/confirmationToken.service.js';
import { goodsCollectionsRepository } from './goodsCollections.repository.js';

const invalid = (message = 'Goods collection confirmation is invalid or inactive.') => new AppError({ message, code: ERROR_CODES.CONFIRMATION_INVALID, statusCode: 409, expose: true });
export function createCollectionConfirmationService({ repository = goodsCollectionsRepository, confirmations = confirmationsRepository, smsProvider = null, ttlMinutes = env.CONFIRMATION_TTL_MINUTES } = {}) { return {
  async issue(collection) {
    const provider = smsProvider;
    const token = createConfirmationToken();
    const expiresAt = new Date(Date.now() + ttlMinutes * 60000);
    const request = await confirmations.supersedeAndCreate({ targetType: 'GOODS_COLLECTION', targetId: collection.id, tokenHash: token.tokenHash, tokenPrefix: token.tokenPrefix, expiresAt, createdByUserId: collection.clerkUserId });
    const delivery = await confirmations.createDelivery({ confirmationRequestId: request.id, provider: provider ? provider.name : 'clerk_desk', recipientHash: blindIndex(collection.student.verifiedPhone) });
    if (!provider) {
      await confirmations.markDeliverySent(delivery.id, `CLERK-${randomUUID()}`);
      await confirmations.markRequestSent(request.id);
      return repository.attachConfirmation(collection.id, request.id);
    }
    try {
      const summary = collection.lines.map((line) => `${line.quantity} ${line.unit} ${line.itemName}`).join(', ');
      const message = `CharityChain collection ${collection.reference}: ${summary}. Confirm YES or NO: ${env.APP_URL}/confirm-goods?token=${encodeURIComponent(token.token)}`;
      const sent = await provider.send({ to: collection.student.verifiedPhone, message });
      await confirmations.markDeliverySent(delivery.id, sent.providerMessageId);
      await confirmations.markRequestSent(request.id);
      return repository.attachConfirmation(collection.id, request.id);
    } catch (error) {
      await confirmations.markDeliveryFailed(delivery.id, error.message);
      await confirmations.markRequestDeliveryFailed(request.id);
      await repository.decide(collection, false, collection.clerkUserId);
      throw error;
    }
  },
  async respond({ token, decision, ipAddress, userAgent }) { const request = await confirmations.findByTokenHash(hashConfirmationToken(token)); if (!request || request.targetType !== 'GOODS_COLLECTION') throw invalid(); if (['ACCEPTED','REJECTED'].includes(request.status)) return { accepted: true, alreadyProcessed: true, status: request.status }; if (request.expiresAt <= new Date()) { await confirmations.expire(request.id); const collection = await repository.find(request.targetId); if (collection) await repository.expire(collection); throw new AppError({ message: 'Confirmation has expired.', code: ERROR_CODES.CONFIRMATION_EXPIRED, statusCode: 409, expose: true }); } const claimed = await confirmations.claim(request.id); if (!claimed) throw invalid(); try { const collection = await repository.find(request.targetId); if (!collection) throw invalid(); await repository.decide(collection, decision === 'YES'); const completed = await confirmations.complete(request.id, decision, { sourceIpHash: ipAddress ? blindIndex(ipAddress) : null, userAgentHash: userAgent ? blindIndex(userAgent) : null }); return { accepted: true, alreadyProcessed: false, status: completed.status, collectionStatus: decision === 'YES' ? 'CONFIRMED' : 'REJECTED' }; } catch (error) { await confirmations.release(request.id); throw error; } }
}; }
export const collectionConfirmationService = createCollectionConfirmationService();
