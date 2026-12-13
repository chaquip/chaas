import {useState} from 'react';
import {
  Modal,
  ModalOverlay,
  ModalContent,
  ModalHeader,
  ModalBody,
  ModalFooter,
  ModalCloseButton,
  Button,
  ButtonGroup,
  VStack,
  HStack,
  RangeSlider,
  RangeSliderTrack,
  RangeSliderFilledTrack,
  RangeSliderThumb,
  Badge,
  Text,
  Box,
  Table,
  Thead,
  Tbody,
  Tr,
  Th,
  Td,
  useToast,
} from '@chakra-ui/react';
import {getFunctions, httpsCallable} from 'firebase/functions';
import type {
  DebtReminderFilters,
  DebtRemindersResults,
} from '../types/debtRemindersResults';

type DebtRemindersModalProps = {
  isOpen: boolean;
  onClose: () => void;
};

type DebtRange = [number, number];

const DEBT_SLIDER_MAX = 50;
const FULL_DEBT_RANGE: DebtRange = [0, DEBT_SLIDER_MAX];

const INACTIVITY_PRESETS: {label: string; days?: number}[] = [
  {label: 'Any'},
  {label: '1 week', days: 7},
  {label: '1 month', days: 30},
  {label: '3 months', days: 90},
  {label: '6 months', days: 180},
  {label: '1 year', days: 365},
];

const MS_PER_DAY = 24 * 60 * 60 * 1000;

const toFilters = (
  [minDebt, maxDebt]: DebtRange,
  minDaysInactive?: number,
): DebtReminderFilters => {
  const filters: DebtReminderFilters = {};
  if (minDebt > 0) filters.minDebt = minDebt;
  if (maxDebt < DEBT_SLIDER_MAX) filters.maxDebt = maxDebt;
  if (minDaysInactive !== undefined) filters.minDaysInactive = minDaysInactive;
  return filters;
};

const formatDebtRange = ([minDebt, maxDebt]: DebtRange): string =>
  `${String(minDebt)}€ – ${maxDebt < DEBT_SLIDER_MAX ? `${String(maxDebt)}€` : 'any'}`;

const formatLastSeen = (timestamp: number): string => {
  if (timestamp === 0) return 'Never';
  const now = Date.now();
  const days = Math.floor((now - timestamp) / MS_PER_DAY);
  if (days === 0) return 'Today';
  if (days === 1) return '1 day ago';
  if (days < 30) return `${String(days)} days ago`;
  const months = Math.floor(days / 30);
  if (months === 1) return '1 month ago';
  return `${String(months)} months ago`;
};

export const DebtRemindersModal = ({
  isOpen,
  onClose,
}: DebtRemindersModalProps) => {
  const toast = useToast();
  const [debtRange, setDebtRange] = useState<DebtRange>(FULL_DEBT_RANGE);
  const [minDaysInactive, setMinDaysInactive] = useState<number>();
  const [results, setResults] = useState<DebtRemindersResults | null>(null);
  const [running, setRunning] = useState<'preview' | 'send' | null>(null);

  const runReminders = async (dryRun: boolean) => {
    setRunning(dryRun ? 'preview' : 'send');
    try {
      const sendDebtReminders = httpsCallable<
        DebtReminderFilters & {dryRun: boolean},
        DebtRemindersResults
      >(getFunctions(), 'sendDebtReminders');
      const response = await sendDebtReminders({
        ...toFilters(debtRange, minDaysInactive),
        dryRun,
      });
      setResults(response.data);
    } catch (err) {
      toast({
        title: 'Debt Reminders Failed',
        description:
          err instanceof Error ? err.message : 'Failed to run debt reminders',
        status: 'error',
        duration: 5000,
        isClosable: true,
      });
    } finally {
      setRunning(null);
    }
  };

  const canSend = results?.dryRun === true && results.summary.total > 0;

  const handleClose = () => {
    setResults(null);
    onClose();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      size={'2xl'}
      scrollBehavior={'inside'}
    >
      <ModalOverlay />
      <ModalContent>
        <ModalHeader>Debt Reminders</ModalHeader>
        <ModalCloseButton />

        <ModalBody>
          <VStack spacing={6} align={'stretch'}>
            <Box>
              <HStack justify={'space-between'} mb={2}>
                <Text fontSize={'sm'} fontWeight={'semibold'}>
                  Debt
                </Text>
                <Text fontSize={'sm'}>{formatDebtRange(debtRange)}</Text>
              </HStack>
              <Box px={4}>
                <RangeSlider
                  aria-label={['Min debt', 'Max debt']}
                  min={0}
                  max={DEBT_SLIDER_MAX}
                  value={debtRange}
                  onChange={(value) => {
                    setDebtRange(value as DebtRange);
                    setResults(null);
                  }}
                >
                  <RangeSliderTrack h={2}>
                    <RangeSliderFilledTrack />
                  </RangeSliderTrack>
                  <RangeSliderThumb index={0} boxSize={8} />
                  <RangeSliderThumb index={1} boxSize={8} />
                </RangeSlider>
              </Box>
            </Box>

            <Box>
              <Text fontSize={'sm'} fontWeight={'semibold'} mb={2}>
                No purchase for
              </Text>
              <ButtonGroup isAttached variant={'outline'} colorScheme={'blue'}>
                {INACTIVITY_PRESETS.map(({label, days}) => (
                  <Button
                    key={label}
                    variant={minDaysInactive === days ? 'solid' : 'outline'}
                    onClick={() => {
                      setMinDaysInactive(days);
                      setResults(null);
                    }}
                  >
                    {label}
                  </Button>
                ))}
              </ButtonGroup>
              {minDaysInactive !== undefined && (
                <Text fontSize={'sm'} color={'gray.600'} mt={2}>
                  Last purchase before{' '}
                  {new Date(
                    Date.now() - minDaysInactive * MS_PER_DAY,
                  ).toLocaleDateString()}
                </Text>
              )}
            </Box>

            {results && (
              <Box>
                <Text fontSize={'sm'} fontWeight={'semibold'} mb={3}>
                  {results.dryRun
                    ? `${String(results.summary.total)} to remind`
                    : `${String(results.summary.sent)} sent, ${String(results.summary.failed)} failed`}
                </Text>
                {results.details.length > 0 ? (
                  <Table size={'sm'}>
                    <Thead>
                      <Tr>
                        <Th>Name</Th>
                        <Th isNumeric>Debt</Th>
                        <Th>Last Seen</Th>
                        {!results.dryRun && <Th>Status</Th>}
                      </Tr>
                    </Thead>
                    <Tbody>
                      {results.details.map((entry) => (
                        <Tr key={entry.slackId}>
                          <Td>{entry.name}</Td>
                          <Td isNumeric>{entry.debt.toFixed(2)}€</Td>
                          <Td>
                            <Text fontSize={'sm'} color={'gray.600'}>
                              {formatLastSeen(entry.lastPurchaseTimestamp)}
                            </Text>
                          </Td>
                          {!results.dryRun && (
                            <Td>
                              <Badge
                                colorScheme={entry.sent ? 'green' : 'red'}
                                title={entry.error}
                              >
                                {entry.sent ? 'Sent' : 'Failed'}
                              </Badge>
                            </Td>
                          )}
                        </Tr>
                      ))}
                    </Tbody>
                  </Table>
                ) : (
                  <Box textAlign={'center'} py={4}>
                    <Text color={'gray.600'}>No one to remind</Text>
                  </Box>
                )}
              </Box>
            )}
          </VStack>
        </ModalBody>

        <ModalFooter gap={3}>
          <Button
            onClick={() => void runReminders(true)}
            isLoading={running === 'preview'}
            isDisabled={running !== null}
          >
            Preview
          </Button>
          {canSend && (
            <Button
              colorScheme={'red'}
              onClick={() => void runReminders(false)}
              isLoading={running === 'send'}
              isDisabled={running !== null}
            >
              Send reminders ({results.summary.total})
            </Button>
          )}
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
};
