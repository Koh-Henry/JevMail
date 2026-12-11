// One classified message: sender, subject, preview, priority and reply badges,
// score and confidence, priority override, and the Apply labels action.

import {
  Badge,
  type BadgeProps,
  Body1Strong,
  Button,
  Caption1,
  Card,
  makeStyles,
  Select,
  Spinner,
  Text,
  tokens,
  useId,
} from '@fluentui/react-components';
import { Checkmark16Regular, ErrorCircle16Regular } from '@fluentui/react-icons';
import { useState } from 'react';
import { PRIORITIES, type Priority, type ReplyState, type TriageResult } from '#contracts';
import { describeError } from '../../api/client.ts';
import type { ApplyState } from './useTriage.ts';

export const PRIORITY_LABELS: Record<Priority, string> = {
  P1: 'P1 Critical',
  P2: 'P2 High',
  P3: 'P3 Normal',
  P4: 'P4 Low',
};

const PRIORITY_COLORS: Record<Priority, BadgeProps['color']> = {
  P1: 'danger',
  P2: 'warning',
  P3: 'informative',
  P4: 'subtle',
};

const REPLY_LABELS: Record<ReplyState, string | null> = {
  needs_reply: 'Needs reply',
  waiting_on_others: 'Waiting on others',
  none: null,
};

const timeFormat = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

const percent = (value: number) => `${Math.round(value * 100)}%`;

const useStyles = makeStyles({
  card: {
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalXS,
  },
  head: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    gap: tokens.spacingHorizontalS,
    minWidth: 0,
  },
  sender: {
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  time: {
    flexShrink: 0,
    color: tokens.colorNeutralForeground3,
  },
  subject: {
    overflowWrap: 'anywhere',
  },
  preview: {
    color: tokens.colorNeutralForeground2,
    display: '-webkit-box',
    WebkitLineClamp: '2',
    WebkitBoxOrient: 'vertical',
    overflow: 'hidden',
    overflowWrap: 'anywhere',
  },
  badges: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: tokens.spacingHorizontalXS,
  },
  meta: {
    color: tokens.colorNeutralForeground3,
  },
  actions: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: tokens.spacingHorizontalS,
  },
  select: {
    minWidth: '8.5rem',
  },
  error: {
    display: 'flex',
    alignItems: 'center',
    gap: tokens.spacingHorizontalXS,
    color: tokens.colorPaletteRedForeground1,
  },
});

export type MessageCardProps = {
  result: TriageResult;
  applyState: ApplyState | undefined;
  onApply: (result: TriageResult, priority: Priority) => void;
};

export function MessageCard({ result, applyState, onApply }: MessageCardProps) {
  const styles = useStyles();
  const subjectId = useId('subject');
  const [priority, setPriority] = useState<Priority>(result.priority);

  const status = applyState?.status ?? 'idle';
  // Changing the priority after applying makes the button available again.
  const isApplied = status === 'applied' && priority === result.priority;
  const isApplying = status === 'applying';
  const sender = result.senderName.trim() || result.senderAddress;
  const replyLabel = REPLY_LABELS[result.replyState];
  const received = new Date(result.receivedAt);

  return (
    <Card className={styles.card} role="article" aria-labelledby={subjectId}>
      <div className={styles.head}>
        <Body1Strong className={styles.sender} title={result.senderAddress}>
          {sender}
        </Body1Strong>
        <Caption1 as="span" className={styles.time}>
          <time dateTime={result.receivedAt}>{timeFormat.format(received)}</time>
        </Caption1>
      </div>
      <Text id={subjectId} weight="semibold" className={styles.subject}>
        {result.subject || '(no subject)'}
      </Text>
      {result.preview ? (
        <Caption1 as="p" className={styles.preview}>
          {result.preview}
        </Caption1>
      ) : null}
      <div className={styles.badges}>
        <Badge appearance="tint" color={PRIORITY_COLORS[result.priority]}>
          {PRIORITY_LABELS[result.priority]}
        </Badge>
        {replyLabel ? (
          <Badge appearance="outline" color="brand">
            {replyLabel}
          </Badge>
        ) : null}
        {result.review ? (
          <Badge appearance="outline" color="warning">
            Review suggested
          </Badge>
        ) : null}
        {result.senderRelationship === 'vip' ? (
          <Badge appearance="filled" color="important">
            VIP
          </Badge>
        ) : null}
      </div>
      <Caption1 className={styles.meta}>
        {`Score ${result.score} · Reply ${percent(result.replyProbability)} · Confidence ${percent(result.confidence)}`}
      </Caption1>
      <div className={styles.actions}>
        <Select
          className={styles.select}
          size="small"
          value={priority}
          disabled={isApplying}
          onChange={(_, data) => setPriority(data.value as Priority)}
          aria-label="Priority to apply"
        >
          {PRIORITIES.map((value) => (
            <option key={value} value={value}>
              {PRIORITY_LABELS[value]}
            </option>
          ))}
        </Select>
        <Button
          size="small"
          appearance={isApplied ? 'subtle' : 'primary'}
          disabled={isApplying || isApplied}
          icon={
            isApplying ? (
              <Spinner size="extra-tiny" />
            ) : isApplied ? (
              <Checkmark16Regular />
            ) : undefined
          }
          onClick={() => onApply(result, priority)}
        >
          {isApplying
            ? 'Applying…'
            : isApplied
              ? 'Applied'
              : status === 'error'
                ? 'Retry'
                : 'Apply labels'}
        </Button>
      </div>
      {status === 'error' ? (
        <Caption1 className={styles.error} role="alert">
          <ErrorCircle16Regular aria-hidden />
          {describeError(applyState?.error)}
        </Caption1>
      ) : null}
    </Card>
  );
}
