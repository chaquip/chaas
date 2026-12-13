import {onCall, HttpsError} from 'firebase-functions/v2/https';
import {defineSecret} from 'firebase-functions/params';
import {getFirestore} from 'firebase-admin/firestore';
import {
  executeDebtReminders,
  type DebtReminderFilters,
} from './shared/debtReminderService.js';

const slackBotToken = defineSecret('SLACK_BOT_TOKEN');

const FILTER_KEYS = [
  'minDebt',
  'maxDebt',
  'minDaysInactive',
  'maxDaysInactive',
] as const;

const parseRequest = (
  data: unknown,
): {dryRun: boolean; filters: DebtReminderFilters} => {
  const input = (data ?? {}) as Record<string, unknown>;

  if (input.dryRun !== undefined && typeof input.dryRun !== 'boolean') {
    throw new HttpsError('invalid-argument', 'dryRun must be a boolean');
  }

  const filters: DebtReminderFilters = {};
  for (const key of FILTER_KEYS) {
    const value = input[key];
    if (value === undefined || value === null) continue;
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
      throw new HttpsError(
        'invalid-argument',
        `${key} must be a non-negative number`,
      );
    }
    filters[key] = value;
  }

  return {dryRun: input.dryRun !== false, filters};
};

export const sendDebtReminders = onCall(
  {secrets: [slackBotToken]},
  async (request) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'Must be logged in');
    }

    const {dryRun, filters} = parseRequest(request.data);

    try {
      return await executeDebtReminders({
        firestore: getFirestore(),
        rules: [filters],
        dryRun,
        slackBotToken: dryRun ? undefined : slackBotToken.value(),
      });
    } catch (error) {
      console.error('Error executing debt reminders:', error);

      if (error instanceof Error) {
        throw new HttpsError(
          'internal',
          `Failed to run debt reminders: ${error.message}`,
        );
      }

      throw new HttpsError('internal', 'An unknown error occurred');
    }
  },
);
