// Empty and first-run states for the task pane.

import { Body1, makeStyles, Subtitle2, tokens } from '@fluentui/react-components';
import { Filter24Regular, MailInbox24Regular } from '@fluentui/react-icons';

const useStyles = makeStyles({
  root: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: tokens.spacingVerticalS,
    padding: `${tokens.spacingVerticalXXL} ${tokens.spacingHorizontalL}`,
    textAlign: 'center',
    color: tokens.colorNeutralForeground2,
  },
  icon: {
    color: tokens.colorBrandForeground1,
  },
});

export type EmptyStateProps = {
  variant: 'first-run' | 'no-matches';
};

export function EmptyState({ variant }: EmptyStateProps) {
  const styles = useStyles();
  if (variant === 'no-matches') {
    return (
      <div className={styles.root}>
        <Filter24Regular className={styles.icon} aria-hidden />
        <Subtitle2>No messages match this filter</Subtitle2>
        <Body1>Choose another filter to see the rest of your results.</Body1>
      </div>
    );
  }
  return (
    <div className={styles.root}>
      <MailInbox24Regular className={styles.icon} aria-hidden />
      <Subtitle2>Scan your latest emails</Subtitle2>
      <Body1>
        JevMail ranks your newest Inbox messages by priority. Nothing changes in Outlook until you
        apply labels.
      </Body1>
    </div>
  );
}
