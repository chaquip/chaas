import {WebClient} from '@slack/web-api';
import type {Firestore} from 'firebase-admin/firestore';
import type {Account} from './updateUsersLogic.js';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export interface DebtReminderFilters {
  minDebt?: number;
  maxDebt?: number;
  minDaysInactive?: number;
  maxDaysInactive?: number;
}

export interface AccountWithDebt {
  account: Account;
  debt: number;
}

const getDebt = (account: Account): number =>
  account.activity.totalPurchased - account.activity.totalPaid;

const isWithin = (value: number, min = -Infinity, max = Infinity): boolean =>
  value >= min && value <= max;

const matches = (
  debt: number,
  daysInactive: number,
  filters: DebtReminderFilters,
): boolean =>
  isWithin(debt, filters.minDebt, filters.maxDebt) &&
  isWithin(daysInactive, filters.minDaysInactive, filters.maxDaysInactive);

export const selectAccountsToRemind = (
  accounts: Account[],
  rules: DebtReminderFilters[],
  now: number,
): AccountWithDebt[] =>
  accounts
    .filter((account) => account.isEmployee)
    .map((account) => ({account, debt: getDebt(account)}))
    .filter(({account, debt}) => {
      const daysInactive =
        (now - account.activity.lastPurchaseTimestamp) / MS_PER_DAY;
      return (
        debt > 0 && rules.some((rule) => matches(debt, daysInactive, rule))
      );
    })
    .sort((a, b) => b.debt - a.debt);

export interface ReminderResult {
  name: string;
  slackId: string;
  debt: number;
  lastPurchaseTimestamp: number;
  sent: boolean;
  error?: string;
}

export interface DebtRemindersResults {
  summary: {
    total: number;
    sent: number;
    failed: number;
  };
  details: ReminderResult[];
  dryRun: boolean;
  executedAt: string;
}

export interface DebtRemindersOptions {
  firestore: Firestore;
  rules: DebtReminderFilters[];
  slackBotToken?: string;
  dryRun?: boolean;
}

const toResult = ({account, debt}: AccountWithDebt): ReminderResult => ({
  name: account.slack.name,
  slackId: account.slack.id,
  debt,
  lastPurchaseTimestamp: account.activity.lastPurchaseTimestamp,
  sent: false,
});

export const executeDebtReminders = async (
  options: DebtRemindersOptions,
): Promise<DebtRemindersResults> => {
  const {firestore, rules, slackBotToken, dryRun = false} = options;

  const snapshot = await firestore.collection('accounts').get();
  const accounts = snapshot.docs.map((doc) => doc.data() as Account);
  const reminders = selectAccountsToRemind(accounts, rules, Date.now());

  const results: DebtRemindersResults = {
    summary: {total: reminders.length, sent: 0, failed: 0},
    details: reminders.map(toResult),
    dryRun,
    executedAt: new Date().toISOString(),
  };

  if (dryRun) {
    return results;
  }

  if (!slackBotToken) {
    throw new Error('slackBotToken is required when dryRun is false');
  }

  const slackClient = new WebClient(slackBotToken);

  for (const [index, entry] of reminders.entries()) {
    const result = results.details[index];

    try {
      await slackClient.chat.postMessage({
        channel: entry.account.slack.id,
        text: buildReminderMessage(entry.debt),
        unfurl_links: false,
      });
      result.sent = true;
      results.summary.sent++;
    } catch (error) {
      result.error = error instanceof Error ? error.message : 'Unknown error';
      results.summary.failed++;
    }
  }

  return results;
};

export const buildReminderMessage = (debt: number): string =>
  `:chaquip-cat: Hey dear Chaquiper! :chaquip-cat:
:warning: Your Chaquip tab is at *${debt.toFixed(2)}€*.
Could you settle up when you get a chance?
Bisous :money_with_wings:`;
