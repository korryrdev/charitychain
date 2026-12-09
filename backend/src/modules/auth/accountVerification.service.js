import { createHash, randomInt } from 'node:crypto';
import { authenticationConfig } from '../../config/authentication.js';
import { STATUSES } from '../../constants/statuses.js';
import { InvalidAuthTokenError } from './auth.errors.js';
import { authMailer } from './authMailer.js';
import { authRepository } from './auth.repository.js';
import { throttleService } from './throttle.service.js';

const digest = (value) => createHash('sha256').update(value).digest('hex');
const normalizeCode = (value) => String(value ?? '').replace(/\s+/g, '');
const generateVerificationCode = () => randomInt(0, 1_000_000).toString().padStart(6, '0');

export function createAccountVerificationService({
  repository = authRepository,
  throttle = throttleService,
  mailer = authMailer
} = {}) {
  const service = {
    async issue(email) {
      const normalizedEmail = email.trim().toLowerCase();
      const code = generateVerificationCode();
      const identifier = `account-verification:${normalizedEmail}`;
      await repository.deleteVerifications(identifier);
      await repository.createVerification({
        identifier,
        value: digest(code),
        expiresAt: new Date(Date.now() + authenticationConfig.accountVerificationTtlMs)
      });
      await throttle.resetVerify?.(normalizedEmail);
      return code;
    },
    async verify(email, codeOrToken) {
      const normalizedEmail = email.trim().toLowerCase();
      const code = normalizeCode(codeOrToken);
      await throttle.assertVerifyAllowed?.(normalizedEmail);
      const record = await repository.consumeVerification(
        `account-verification:${normalizedEmail}`,
        digest(code)
      );
      if (!record) {
        await throttle.recordVerifyFailure?.(normalizedEmail);
        throw new InvalidAuthTokenError('The verification code is invalid or has expired.');
      }
      await throttle.resetVerify?.(normalizedEmail);
      const user = await repository.findUserByEmail(normalizedEmail);
      if (!user) throw new InvalidAuthTokenError('The verification code is invalid or has expired.');
      if (user.status === STATUSES.USER.ACTIVE) return user;
      // A verification code must never reactivate a suspended or disabled account.
      if (user.status !== STATUSES.USER.PENDING_VERIFICATION) {
        throw new InvalidAuthTokenError('The verification code is invalid or has expired.');
      }
      return repository.activateUser(normalizedEmail);
    },
    /**
     * Issues a fresh 6-digit verification code for a pending account. Throttled per email
     * and always resolves the same way, so it cannot be used to discover registered emails.
     */
    async resend(email) {
      const normalizedEmail = email.trim().toLowerCase();
      await throttle.resendAllowed(normalizedEmail);
      const user = await repository.findUserByEmail(normalizedEmail);
      if (user?.status === STATUSES.USER.PENDING_VERIFICATION) {
        const code = await service.issue(normalizedEmail);
        await mailer.sendVerification({ email: normalizedEmail, code, token: code, user });
        return { sent: true, userId: user.id };
      }
      return { sent: false };
    }
  };
  return service;
}

export const accountVerificationService = createAccountVerificationService();
