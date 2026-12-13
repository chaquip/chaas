import {describe, it, expect, vi, beforeEach} from 'vitest';

const mockExecuteDebtReminders = vi.fn();
let mockProjectId = 'chaquip-prod';

vi.mock('firebase-admin/firestore', () => ({
  getFirestore: vi.fn(() => 'mock-firestore'),
}));

vi.mock('firebase-functions/params', () => ({
  defineSecret: () => ({value: () => 'fake-token'}),
  projectID: {value: () => mockProjectId},
}));

vi.mock('./shared/debtReminderService.js', () => ({
  executeDebtReminders: (...args: unknown[]) =>
    mockExecuteDebtReminders(...args),
}));

vi.mock('firebase-functions/v2/scheduler', () => ({
  onSchedule: (_options: unknown, handler: () => unknown) => handler,
}));

import {weeklyDebtReminders} from './weeklyDebtReminders';

const handler = weeklyDebtReminders as unknown as () => Promise<void>;

const WEEKLY_RULES = [
  {minDebt: 50},
  {minDebt: 10, minDaysInactive: 7},
  {minDaysInactive: 30},
];

describe('weeklyDebtReminders', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockExecuteDebtReminders.mockResolvedValue({
      summary: {total: 0, sent: 0, failed: 0},
      details: [],
    });
  });

  it('sends reminders for the weekly rules in production', async () => {
    mockProjectId = 'chaquip-prod';

    await handler();

    expect(mockExecuteDebtReminders).toHaveBeenCalledWith({
      firestore: 'mock-firestore',
      rules: WEEKLY_RULES,
      dryRun: false,
      slackBotToken: 'fake-token',
    });
  });

  it('only runs a dry run outside production', async () => {
    mockProjectId = 'chaquip-dev-f52f4';

    await handler();

    expect(mockExecuteDebtReminders).toHaveBeenCalledWith({
      firestore: 'mock-firestore',
      rules: WEEKLY_RULES,
      dryRun: true,
      slackBotToken: undefined,
    });
  });
});
