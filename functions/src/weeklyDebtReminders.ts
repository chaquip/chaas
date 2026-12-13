import {onSchedule} from 'firebase-functions/v2/scheduler';
import {defineSecret, projectID} from 'firebase-functions/params';
import {getFirestore} from 'firebase-admin/firestore';
import {
  executeDebtReminders,
  type DebtReminderFilters,
} from './shared/debtReminderService.js';

const slackBotToken = defineSecret('SLACK_BOT_TOKEN');

const PROD_PROJECT_ID = 'chaquip-prod';

const WEEKLY_RULES: DebtReminderFilters[] = [
  {minDebt: 50},
  {minDebt: 10, minDaysInactive: 7},
  {minDaysInactive: 30},
];

export const weeklyDebtReminders = onSchedule(
  {
    schedule: 'every monday 10:00',
    timeZone: 'Europe/Paris',
    secrets: [slackBotToken],
  },
  async () => {
    const dryRun = projectID.value() !== PROD_PROJECT_ID;

    const results = await executeDebtReminders({
      firestore: getFirestore(),
      rules: WEEKLY_RULES,
      dryRun,
      slackBotToken: dryRun ? undefined : slackBotToken.value(),
    });

    console.log('Weekly debt reminders', {dryRun, ...results.summary});
    for (const failure of results.details.filter((entry) => entry.error)) {
      console.error(
        `Failed to remind ${failure.name} (${failure.slackId}): ${String(failure.error)}`,
      );
    }
  },
);
