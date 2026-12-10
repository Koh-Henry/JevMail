// Inline status and error banner (Fluent MessageBar) with an optional retry action.

import {
  Button,
  MessageBar,
  MessageBarActions,
  MessageBarBody,
  MessageBarTitle,
} from '@fluentui/react-components';

export type StatusIntent = 'info' | 'success' | 'warning' | 'error';

export type StatusBannerProps = {
  intent: StatusIntent;
  message: string;
  title?: string;
  onRetry?: () => void;
  retryLabel?: string;
};

export function StatusBanner({
  intent,
  message,
  title,
  onRetry,
  retryLabel = 'Retry',
}: StatusBannerProps) {
  return (
    <MessageBar
      intent={intent}
      layout="multiline"
      politeness={intent === 'error' ? 'assertive' : 'polite'}
    >
      <MessageBarBody>
        {title ? <MessageBarTitle>{title}</MessageBarTitle> : null}
        {message}
      </MessageBarBody>
      {onRetry ? (
        <MessageBarActions>
          <Button size="small" onClick={onRetry}>
            {retryLabel}
          </Button>
        </MessageBarActions>
      ) : null}
    </MessageBar>
  );
}
