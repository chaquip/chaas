export type DebtReminderFilters = {
  minDebt?: number;
  maxDebt?: number;
  minDaysInactive?: number;
  maxDaysInactive?: number;
};

export type ReminderResult = {
  name: string;
  slackId: string;
  debt: number;
  lastPurchaseTimestamp: number;
  sent: boolean;
  error?: string;
};

export type DebtRemindersResults = {
  summary: {
    total: number;
    sent: number;
    failed: number;
  };
  details: ReminderResult[];
  dryRun: boolean;
  executedAt: string;
};
