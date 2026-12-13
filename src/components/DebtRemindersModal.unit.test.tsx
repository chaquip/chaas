import {describe, it, expect, vi, beforeEach} from 'vitest';
import userEvent from '@testing-library/user-event';
import {renderWithChakra} from '../utils/tests';
import {DebtRemindersModal} from './DebtRemindersModal';
import type {DebtRemindersResults} from '../types/debtRemindersResults';

const mockSendDebtReminders = vi.fn();

vi.mock('firebase/functions', () => ({
  getFunctions: vi.fn(),
  httpsCallable: () => mockSendDebtReminders,
}));

const MS_PER_DAY = 24 * 60 * 60 * 1000;

const makeResults = (
  overrides?: Partial<DebtRemindersResults>,
): DebtRemindersResults => ({
  summary: {total: 2, sent: 0, failed: 0},
  details: [
    {
      name: 'Bob',
      slackId: 'slack-2',
      debt: 15,
      lastPurchaseTimestamp: Date.now() - 2 * MS_PER_DAY,
      sent: false,
    },
    {
      name: 'Alice',
      slackId: 'slack-1',
      debt: 7,
      lastPurchaseTimestamp: Date.now() - 35 * MS_PER_DAY,
      sent: false,
    },
  ],
  dryRun: true,
  executedAt: '2026-04-01T12:00:00.000Z',
  ...overrides,
});

const renderModal = (onClose = vi.fn()) =>
  renderWithChakra(<DebtRemindersModal isOpen={true} onClose={onClose} />);

// jsdom drops the thumb focus after each change inside the modal, so refocus before every key press
const pressOnSlider = async (
  slider: () => HTMLElement,
  key: string,
  times: number,
) => {
  for (let i = 0; i < times; i++) {
    slider().focus();
    await userEvent.keyboard(`{${key}}`);
  }
};

describe('DebtRemindersModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('previews reminders for the chosen debt range and inactivity as a dry run', async () => {
    mockSendDebtReminders.mockResolvedValue({data: makeResults()});
    const user = userEvent.setup();
    const {getByRole, getAllByRole, getByText, findByText} = renderModal();

    await pressOnSlider(
      () => getByRole('slider', {name: 'Min debt'}),
      'PageUp',
      2,
    );
    await pressOnSlider(
      () => getByRole('slider', {name: 'Max debt'}),
      'PageDown',
      4,
    );
    await user.click(getByRole('button', {name: '6 months'}));
    await user.click(getByRole('button', {name: 'Preview'}));

    expect(getByText('10€ – 30€')).toBeInTheDocument();
    expect(await findByText('2 to remind')).toBeInTheDocument();
    expect(mockSendDebtReminders).toHaveBeenCalledWith({
      minDebt: 10,
      maxDebt: 30,
      minDaysInactive: 180,
      dryRun: true,
    });
    const dataRows = getAllByRole('row').slice(1);
    expect(dataRows[0].textContent).toContain('Bob');
    expect(dataRows[0].textContent).toContain('15.00€');
    expect(dataRows[0].textContent).toContain('2 days ago');
    expect(dataRows[1].textContent).toContain('Alice');
  });

  it('sends no filters for the full debt range and any inactivity', async () => {
    mockSendDebtReminders.mockResolvedValue({data: makeResults()});
    const user = userEvent.setup();
    const {getByRole, getByText, findByText} = renderModal();

    await user.click(getByRole('button', {name: 'Preview'}));

    expect(getByText('0€ – any')).toBeInTheDocument();
    await findByText('2 to remind');
    expect(mockSendDebtReminders).toHaveBeenCalledWith({dryRun: true});
  });

  it('sends reminders with the previewed filters', async () => {
    mockSendDebtReminders
      .mockResolvedValueOnce({data: makeResults()})
      .mockResolvedValueOnce({
        data: makeResults({
          dryRun: false,
          summary: {total: 2, sent: 1, failed: 1},
          details: makeResults().details.map((entry, index) => ({
            ...entry,
            sent: index === 0,
            error: index === 0 ? undefined : 'channel_not_found',
          })),
        }),
      });
    const user = userEvent.setup();
    const {getByRole, findByRole, findByText, getByText} = renderModal();

    await user.click(getByRole('button', {name: '1 month'}));
    await user.click(getByRole('button', {name: 'Preview'}));
    await user.click(await findByRole('button', {name: 'Send reminders (2)'}));

    expect(await findByText('1 sent, 1 failed')).toBeInTheDocument();
    expect(mockSendDebtReminders).toHaveBeenLastCalledWith({
      minDaysInactive: 30,
      dryRun: false,
    });
    expect(getByText('Sent')).toBeInTheDocument();
    expect(getByText('Failed')).toHaveAttribute('title', 'channel_not_found');
  });

  it('clears the preview when a filter changes', async () => {
    mockSendDebtReminders.mockResolvedValue({data: makeResults()});
    const user = userEvent.setup();
    const {getByRole, findByText, queryByText, queryByRole} = renderModal();

    await user.click(getByRole('button', {name: 'Preview'}));
    await findByText('2 to remind');
    await user.click(getByRole('button', {name: '1 year'}));

    expect(queryByText('2 to remind')).not.toBeInTheDocument();
    expect(queryByRole('button', {name: /Send reminders/})).toBeNull();
  });

  it('clears the list when the modal is closed', async () => {
    mockSendDebtReminders.mockResolvedValue({data: makeResults()});
    const onClose = vi.fn();
    const user = userEvent.setup();
    const {getByRole, findByText, queryByText} = renderModal(onClose);

    await user.click(getByRole('button', {name: 'Preview'}));
    await findByText('2 to remind');
    await user.click(getByRole('button', {name: 'Close'}));

    expect(onClose).toHaveBeenCalled();
    expect(queryByText('2 to remind')).not.toBeInTheDocument();
  });

  it('shows an empty state when no one matches', async () => {
    mockSendDebtReminders.mockResolvedValue({
      data: makeResults({
        summary: {total: 0, sent: 0, failed: 0},
        details: [],
      }),
    });
    const user = userEvent.setup();
    const {getByRole, findByText, queryByRole} = renderModal();

    await user.click(getByRole('button', {name: 'Preview'}));

    expect(await findByText('No one to remind')).toBeInTheDocument();
    expect(queryByRole('button', {name: /Send reminders/})).toBeNull();
  });
});
