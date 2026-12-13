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
  VStack,
  SimpleGrid,
  FormControl,
  FormLabel,
  Input,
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

type FilterInputs = {
  minDebt: string;
  maxDebt: string;
  lastPurchaseAfter: string;
  lastPurchaseBefore: string;
};

const FILTER_FIELDS: {
  key: keyof FilterInputs;
  label: string;
  type: 'number' | 'date';
}[] = [
  {key: 'minDebt', label: 'Min debt (€)', type: 'number'},
  {key: 'maxDebt', label: 'Max debt (€)', type: 'number'},
  {key: 'lastPurchaseAfter', label: 'Last purchase after', type: 'date'},
  {key: 'lastPurchaseBefore', label: 'Last purchase before', type: 'date'},
];

const EMPTY_INPUTS: FilterInputs = {
  minDebt: '',
  maxDebt: '',
  lastPurchaseAfter: '',
  lastPurchaseBefore: '',
};

const MS_PER_DAY = 24 * 60 * 60 * 1000;

const daysSince = (date: string, now: number): number =>
  Math.max(0, (now - new Date(`${date}T00:00`).getTime()) / MS_PER_DAY);

const toFilters = (inputs: FilterInputs, now: number): DebtReminderFilters => {
  const filters: DebtReminderFilters = {};
  if (inputs.minDebt) filters.minDebt = Number(inputs.minDebt);
  if (inputs.maxDebt) filters.maxDebt = Number(inputs.maxDebt);
  if (inputs.lastPurchaseBefore)
    filters.minDaysInactive = daysSince(inputs.lastPurchaseBefore, now);
  if (inputs.lastPurchaseAfter)
    filters.maxDaysInactive = daysSince(inputs.lastPurchaseAfter, now);
  return filters;
};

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
  const [inputs, setInputs] = useState<FilterInputs>(EMPTY_INPUTS);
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
        ...toFilters(inputs, Date.now()),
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
      size={'xl'}
      scrollBehavior={'inside'}
    >
      <ModalOverlay />
      <ModalContent>
        <ModalHeader>Debt Reminders</ModalHeader>
        <ModalCloseButton />

        <ModalBody>
          <VStack spacing={6} align={'stretch'}>
            <SimpleGrid columns={2} spacing={3}>
              {FILTER_FIELDS.map(({key, label, type}) => (
                <FormControl key={key}>
                  <FormLabel fontSize={'sm'}>{label}</FormLabel>
                  <Input
                    type={type}
                    min={type === 'number' ? 0 : undefined}
                    size={'sm'}
                    value={inputs[key]}
                    onChange={(event) => {
                      setInputs({...inputs, [key]: event.target.value});
                      setResults(null);
                    }}
                  />
                </FormControl>
              ))}
            </SimpleGrid>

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
