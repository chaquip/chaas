import {describe, it, expect, vi, beforeEach} from 'vitest';

const mockExecuteDebtReminders = vi.fn();

vi.mock('firebase-admin/firestore', () => ({
  getFirestore: vi.fn(() => 'mock-firestore'),
}));

vi.mock('firebase-functions/params', () => ({
  defineSecret: () => ({value: () => 'fake-token'}),
}));

vi.mock('./shared/debtReminderService.js', () => ({
  executeDebtReminders: (...args: unknown[]) =>
    mockExecuteDebtReminders(...args),
}));

vi.mock('firebase-functions/v2/https', () => {
  class HttpsError extends Error {
    code: string;
    constructor(code: string, message: string) {
      super(message);
      this.code = code;
    }
  }
  return {
    HttpsError,
    onCall: (_options: unknown, handler: (request: unknown) => unknown) =>
      handler,
  };
});

import {HttpsError} from 'firebase-functions/v2/https';
import {sendDebtReminders} from './sendDebtReminders';

type CallableHandler = (request: unknown) => Promise<unknown>;
const handler = sendDebtReminders as unknown as CallableHandler;
const auth = {uid: 'user-1'};

describe('sendDebtReminders', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockExecuteDebtReminders.mockResolvedValue({summary: {total: 0}});
  });

  it('throws unauthenticated error when not logged in', async () => {
    await expect(handler({auth: null, data: {}})).rejects.toThrow(HttpsError);
  });

  it('defaults to a dry run without filters', async () => {
    await handler({auth, data: {}});

    expect(mockExecuteDebtReminders).toHaveBeenCalledWith({
      firestore: 'mock-firestore',
      filters: {},
      dryRun: true,
      slackBotToken: undefined,
    });
  });

  it('passes filters and the Slack token when dryRun is false', async () => {
    await handler({
      auth,
      data: {
        dryRun: false,
        minDebt: 5,
        maxDebt: null,
        minDaysInactive: 30,
        maxDaysInactive: 180,
      },
    });

    expect(mockExecuteDebtReminders).toHaveBeenCalledWith({
      firestore: 'mock-firestore',
      filters: {minDebt: 5, minDaysInactive: 30, maxDaysInactive: 180},
      dryRun: false,
      slackBotToken: 'fake-token',
    });
  });

  it.each([
    {minDebt: -1},
    {maxDaysInactive: '30'},
    {minDebt: Number.NaN},
    {dryRun: 'false'},
  ])('rejects invalid input %o', async (data) => {
    await expect(handler({auth, data})).rejects.toThrow(HttpsError);
    expect(mockExecuteDebtReminders).not.toHaveBeenCalled();
  });

  it('throws internal error when executeDebtReminders fails', async () => {
    mockExecuteDebtReminders.mockRejectedValue(
      new Error('Firestore unavailable'),
    );

    await expect(handler({auth, data: {}})).rejects.toThrow(
      'Failed to run debt reminders: Firestore unavailable',
    );
  });
});
