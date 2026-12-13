/* eslint-disable @typescript-eslint/no-explicit-any */
import {beforeEach, describe, expect, it, vi} from 'vitest';
import {
  selectAccountsToRemind,
  buildReminderMessage,
  executeDebtReminders,
} from './debtReminderService';
import type {Account} from './updateUsersLogic';

const mockPostMessage = vi.fn();

vi.mock('@slack/web-api', () => ({
  WebClient: vi.fn().mockImplementation(() => ({
    chat: {
      postMessage: mockPostMessage,
    },
  })),
}));

const MS_PER_DAY = 24 * 60 * 60 * 1000;

const makeAccount = (
  overrides: Partial<Account> & {
    totalPurchased?: number;
    totalPaid?: number;
    lastPurchaseTimestamp?: number;
    isEmployee?: boolean;
  },
): Account => ({
  id: overrides.id ?? 'account-1',
  slack: {
    id: overrides.id ?? 'slack-1',
    name: overrides.id ?? 'Test User',
    username: 'testuser',
    pictureUrl: 'https://example.com/pic.jpg',
    ...overrides.slack,
  },
  activity: {
    totalPurchased: overrides.totalPurchased ?? 0,
    totalPaid: overrides.totalPaid ?? 0,
    lastPurchaseTimestamp: overrides.lastPurchaseTimestamp ?? 0,
    lastPaymentTimestamp: 0,
  },
  isEmployee: overrides.isEmployee ?? true,
});

describe('selectAccountsToRemind', () => {
  const now = Date.now();
  const daysAgo = (days: number) => now - days * MS_PER_DAY;
  const ids = (accounts: Account[], filters = {}) =>
    selectAccountsToRemind(accounts, [filters], now).map((r) => r.account.id);

  it('returns every employee in debt, biggest debt first, without filters', () => {
    const accounts = [
      makeAccount({id: 'small', totalPurchased: 3}),
      makeAccount({id: 'big', totalPurchased: 15, totalPaid: 2}),
    ];

    const result = selectAccountsToRemind(accounts, [{}], now);

    expect(result.map((r) => [r.account.id, r.debt])).toEqual([
      ['big', 13],
      ['small', 3],
    ]);
  });

  it('skips accounts without debt and non-employees', () => {
    const accounts = [
      makeAccount({id: 'settled', totalPurchased: 5, totalPaid: 5}),
      makeAccount({id: 'overpaid', totalPurchased: 5, totalPaid: 10}),
      makeAccount({id: 'guest', totalPurchased: 20, isEmployee: false}),
    ];

    expect(ids(accounts)).toEqual([]);
  });

  it('keeps debts within min and max debt, bounds included', () => {
    const accounts = [4, 5, 8, 10, 11].map((debt) =>
      makeAccount({id: `debt-${String(debt)}`, totalPurchased: debt}),
    );

    expect(ids(accounts, {minDebt: 5, maxDebt: 10})).toEqual([
      'debt-10',
      'debt-8',
      'debt-5',
    ]);
  });

  it('keeps accounts within min and max days since last purchase', () => {
    const accounts = [10, 30, 100, 200].map((days) =>
      makeAccount({
        id: `days-${String(days)}`,
        totalPurchased: days,
        lastPurchaseTimestamp: daysAgo(days),
      }),
    );

    expect(ids(accounts, {minDaysInactive: 30, maxDaysInactive: 150})).toEqual([
      'days-100',
      'days-30',
    ]);
  });

  it('keeps accounts matching any rule, once', () => {
    const accounts = [
      makeAccount({id: 'big', totalPurchased: 20, lastPurchaseTimestamp: now}),
      makeAccount({
        id: 'idle',
        totalPurchased: 2,
        lastPurchaseTimestamp: daysAgo(200),
      }),
      makeAccount({
        id: 'both',
        totalPurchased: 12,
        lastPurchaseTimestamp: daysAgo(200),
      }),
      makeAccount({
        id: 'neither',
        totalPurchased: 2,
        lastPurchaseTimestamp: now,
      }),
    ];

    const result = selectAccountsToRemind(
      accounts,
      [{minDebt: 10}, {minDaysInactive: 180}],
      now,
    );

    expect(result.map((r) => r.account.id)).toEqual(['big', 'both', 'idle']);
  });

  it('treats an account that never purchased as inactive', () => {
    const accounts = [makeAccount({id: 'never', totalPurchased: 2})];

    expect(ids(accounts, {minDaysInactive: 180})).toEqual(['never']);
  });
});

const createMockFirestore = (accounts: Account[]) =>
  ({
    collection: vi.fn().mockReturnValue({
      get: vi.fn().mockResolvedValue({
        docs: accounts.map((a) => ({data: () => a})),
      }),
    }),
  }) as any;

describe('executeDebtReminders', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPostMessage.mockResolvedValue({ok: true});
  });

  it('returns matching accounts without sending messages in dry run', async () => {
    const firestore = createMockFirestore([
      makeAccount({id: 'big', totalPurchased: 15}),
      makeAccount({id: 'small', totalPurchased: 3}),
    ]);

    const results = await executeDebtReminders({
      firestore,
      rules: [{minDebt: 10}],
      dryRun: true,
    });

    expect(results.dryRun).toBe(true);
    expect(results.summary).toEqual({total: 1, sent: 0, failed: 0});
    expect(results.details).toEqual([
      {
        name: 'big',
        slackId: 'big',
        debt: 15,
        lastPurchaseTimestamp: 0,
        sent: false,
      },
    ]);
    expect(mockPostMessage).not.toHaveBeenCalled();
  });

  it('sends a message to each matching account when not in dry run', async () => {
    const firestore = createMockFirestore([
      makeAccount({id: 'big', totalPurchased: 15}),
    ]);

    const results = await executeDebtReminders({
      firestore,
      rules: [{}],
      slackBotToken: 'fake-token',
    });

    expect(results.dryRun).toBe(false);
    expect(results.summary.sent).toBe(1);
    expect(results.details[0].sent).toBe(true);
    expect(mockPostMessage).toHaveBeenCalledWith(
      expect.objectContaining({channel: 'big'}),
    );
  });

  it('records send failures without stopping', async () => {
    mockPostMessage
      .mockRejectedValueOnce(new Error('Slack API error'))
      .mockResolvedValueOnce({ok: true});
    const firestore = createMockFirestore([
      makeAccount({id: 'big', totalPurchased: 15}),
      makeAccount({id: 'small', totalPurchased: 3}),
    ]);

    const results = await executeDebtReminders({
      firestore,
      rules: [{}],
      slackBotToken: 'fake-token',
    });

    expect(results.summary).toEqual({total: 2, sent: 1, failed: 1});
    expect(results.details[0].error).toBe('Slack API error');
    expect(results.details[1].sent).toBe(true);
  });

  it('refuses to send without a Slack token', async () => {
    const firestore = createMockFirestore([
      makeAccount({id: 'big', totalPurchased: 15}),
    ]);

    await expect(
      executeDebtReminders({firestore, rules: [{}]}),
    ).rejects.toThrow('slackBotToken is required');
  });
});

describe('buildReminderMessage', () => {
  it('states the debt amount', () => {
    const message = buildReminderMessage(7.5);

    expect(message).toContain('*7.50€*');
    expect(message).toContain(':chaquip-cat:');
  });
});
