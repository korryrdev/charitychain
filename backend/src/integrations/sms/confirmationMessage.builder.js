import { env } from '../../config/environment.js';

export function buildPhysicalDonationConfirmation({ donorName, lines, token, expiresAt }) {
  const summary = lines
    .map(
      (line) =>
        `${line.quantity} ${line.unit} ${line.itemName}${line.declaredValue ? ` (KES ${line.declaredValue})` : ''}`
    )
    .join(', ');
  const url = `${env.APP_URL}/confirm?token=${encodeURIComponent(token)}`;
  const deadline = expiresAt.toLocaleTimeString('en-KE', { timeZone: 'Africa/Nairobi' });

  return `CharityChain: ${donorName}, confirm ${summary}. Reply 1 to confirm or 2 to reject before ${deadline}. You can also use ${url}`;
}
