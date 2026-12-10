// Main dashboard: Scan button, summary counts, filter tabs, and the ranked list of
// MessageCards.

import {
  Badge,
  Button,
  Caption1,
  makeStyles,
  Spinner,
  Subtitle1,
  Text,
  tokens,
} from '@fluentui/react-components';
import { ArrowSync20Regular, Settings20Regular, ShieldLock16Regular } from '@fluentui/react-icons';
import type { PublicConfig, ScanRequest } from '#contracts';
import { describeError } from '../../api/client.ts';
import { EmptyState } from '../../components/EmptyState.tsx';
import { StatusBanner, type StatusBannerProps } from '../../components/StatusBanner.tsx';
import { FilterBar } from './FilterBar.tsx';
import { MessageCard } from './MessageCard.tsx';
import type { Triage } from './useTriage.ts';

const useStyles = makeStyles({
  root: {
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalM,
    padding: tokens.spacingHorizontalM,
    maxWidth: '640px',
    marginInline: 'auto',
  },
  header: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: tokens.spacingHorizontalS,
  },
  headerActions: {
    display: 'flex',
    alignItems: 'center',
    gap: tokens.spacingHorizontalXS,
  },
  tagline: {
    color: tokens.colorNeutralForeground3,
  },
  stats: {
    display: 'grid',
    gridTemplateColumns: 'repeat(3, 1fr)',
    gap: tokens.spacingHorizontalS,
    margin: 0,
  },
  stat: {
    display: 'flex',
    flexDirection: 'column-reverse',
    alignItems: 'center',
    padding: tokens.spacingVerticalS,
    borderRadius: tokens.borderRadiusMedium,
    backgroundColor: tokens.colorNeutralBackground2,
  },
  statLabel: {
    color: tokens.colorNeutralForeground2,
  },
  statValue: {
    margin: 0,
  },
  list: {
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalS,
    margin: 0,
    padding: 0,
    listStyleType: 'none',
  },
  privacy: {
    display: 'flex',
    gap: tokens.spacingHorizontalXS,
    alignItems: 'flex-start',
    color: tokens.colorNeutralForeground3,
  },
  privacyIcon: {
    flexShrink: 0,
    marginTop: '2px',
  },
});

export type TriageViewProps = {
  /** Owned by the parent so results survive a visit to Settings. */
  triage: Triage;
  config: PublicConfig;
  /** Scan size and VIP senders from the user's settings. */
  scanRequest: ScanRequest;
  userDisplayName: string | null;
  onOpenSettings: () => void;
};

export function TriageView({
  triage,
  config,
  scanRequest,
  userDisplayName,
  onOpenSettings,
}: TriageViewProps) {
  const styles = useStyles();
  const scanning = triage.status === 'scanning';
  const scan = () => void triage.scan(scanRequest);
  const banner = bannerFor(triage, scan);

  return (
    <main className={styles.root} aria-busy={scanning}>
      <header className={styles.header}>
        <div>
          <Subtitle1 as="h1">JevMail</Subtitle1>
          <Caption1 as="p" className={styles.tagline}>
            {userDisplayName ? `Priority inbox for ${userDisplayName}` : 'Find what matters first.'}
          </Caption1>
        </div>
        <div className={styles.headerActions}>
          <Badge appearance="tint" color={config.mode === 'demo' ? 'warning' : 'brand'}>
            {config.mode === 'demo' ? 'DEMO' : 'MICROSOFT 365'}
          </Badge>
          <Button
            appearance="subtle"
            icon={<Settings20Regular />}
            aria-label="Settings"
            title="Settings"
            onClick={onOpenSettings}
          />
        </div>
      </header>

      <Button
        appearance="primary"
        icon={scanning ? <Spinner size="tiny" /> : <ArrowSync20Regular />}
        disabled={scanning}
        onClick={scan}
      >
        {scanning ? 'Scanning…' : 'Scan latest emails'}
      </Button>

      {triage.results.length > 0 ? (
        <dl className={styles.stats} aria-label="Summary">
          <Stat label="Critical" value={triage.counts.critical} />
          <Stat label="Need reply" value={triage.counts.needs_reply} />
          <Stat label="Classified" value={triage.counts.all} />
        </dl>
      ) : null}

      {banner ? <StatusBanner {...banner} /> : null}

      {triage.results.length > 0 ? (
        <>
          <FilterBar value={triage.filter} counts={triage.counts} onChange={triage.setFilter} />
          {triage.visibleResults.length > 0 ? (
            <ul className={styles.list} aria-label="Ranked messages">
              {triage.visibleResults.map((result) => (
                <li key={`${triage.summary?.scannedAt}:${result.messageId}`}>
                  <MessageCard
                    result={result}
                    applyState={triage.applyStatus[result.messageId]}
                    onApply={(item, priority) => void triage.apply(item, priority)}
                  />
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState variant="no-matches" />
          )}
        </>
      ) : scanning ? null : (
        <EmptyState variant="first-run" />
      )}

      <Caption1 as="p" className={styles.privacy}>
        <ShieldLock16Regular className={styles.privacyIcon} aria-hidden />
        Jev sees only each message’s subject, a short preview and the sender’s name, never email
        addresses or full bodies.
      </Caption1>
    </main>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  const styles = useStyles();
  return (
    <div className={styles.stat}>
      <dt>
        <Caption1 className={styles.statLabel}>{label}</Caption1>
      </dt>
      <dd className={styles.statValue}>
        <Text size={500} weight="semibold">
          {value}
        </Text>
      </dd>
    </div>
  );
}

function bannerFor(triage: Triage, scan: () => void): StatusBannerProps | null {
  if (triage.status === 'error' && triage.error) {
    return {
      intent: 'error',
      message: describeError(triage.error),
      onRetry: triage.error.code === 'scan_cooldown' ? undefined : scan,
    };
  }
  if (triage.status === 'ready' && triage.summary) {
    const { checked, failed } = triage.summary;
    const scanned = `Checked ${checked} ${checked === 1 ? 'message' : 'messages'}.`;
    if (failed > 0) {
      return {
        intent: 'warning',
        message: `${scanned} ${failed} couldn’t be classified.`,
        onRetry: scan,
        retryLabel: 'Scan again',
      };
    }
    return { intent: 'success', message: scanned };
  }
  return null;
}
