// Filter tabs: All, Critical (P1), Needs reply, Waiting on others, Review suggested.

import { makeStyles, Tab, TabList } from '@fluentui/react-components';
import { TRIAGE_FILTERS, type TriageFilter } from './useTriage.ts';

const LABELS: Record<TriageFilter, string> = {
  all: 'All',
  critical: 'Critical',
  needs_reply: 'Needs reply',
  waiting_on_others: 'Waiting',
  review: 'Review',
};

const useStyles = makeStyles({
  root: {
    flexWrap: 'wrap',
  },
});

export type FilterBarProps = {
  value: TriageFilter;
  counts: Record<TriageFilter, number>;
  onChange: (filter: TriageFilter) => void;
};

export function FilterBar({ value, counts, onChange }: FilterBarProps) {
  const styles = useStyles();
  return (
    <TabList
      className={styles.root}
      size="small"
      selectedValue={value}
      onTabSelect={(_, data) => onChange(data.value as TriageFilter)}
      aria-label="Filter results"
    >
      {TRIAGE_FILTERS.map((filter) => (
        <Tab key={filter} value={filter}>
          {`${LABELS[filter]} (${counts[filter]})`}
        </Tab>
      ))}
    </TabList>
  );
}
