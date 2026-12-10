// Settings panel: VIP senders, scan size, flag-P1 toggle, and the one-time
// "Set up category colors" action.

import {
  Body1,
  Button,
  Caption1,
  Divider,
  Field,
  Input,
  makeStyles,
  SpinButton,
  Spinner,
  Subtitle1,
  Subtitle2,
  Switch,
  tokens,
} from '@fluentui/react-components';
import { ArrowLeft20Regular, Color20Regular, Dismiss16Regular } from '@fluentui/react-icons';
import { type FormEvent, useState } from 'react';
import { MAX_SCAN_LIMIT, MAX_VIP_SENDERS, type ProvisionCategoriesResponse } from '#contracts';
import type { ApiClient } from '../../api/client.ts';
import { StatusBanner, type StatusBannerProps } from '../../components/StatusBanner.tsx';
import {
  addVipSender,
  parseScanLimit,
  provisionError,
  removeVipSender,
  type Settings,
} from './useSettings.ts';

const useStyles = makeStyles({
  root: {
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalL,
    padding: tokens.spacingHorizontalM,
    maxWidth: '640px',
    marginInline: 'auto',
  },
  header: {
    display: 'flex',
    alignItems: 'center',
    gap: tokens.spacingHorizontalS,
  },
  title: {
    flexGrow: 1,
  },
  saveStatus: {
    color: tokens.colorNeutralForeground3,
  },
  section: {
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalS,
  },
  addRow: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: tokens.spacingHorizontalS,
  },
  addInput: {
    flexGrow: 1,
    minWidth: 0,
  },
  list: {
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalXXS,
    margin: 0,
    padding: 0,
    listStyleType: 'none',
  },
  entry: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: tokens.spacingHorizontalS,
    paddingInlineStart: tokens.spacingHorizontalS,
    borderRadius: tokens.borderRadiusMedium,
    backgroundColor: tokens.colorNeutralBackground2,
  },
  entryText: {
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  muted: {
    color: tokens.colorNeutralForeground3,
  },
});

type ProvisionState =
  | { status: 'idle' }
  | { status: 'working' }
  | { status: 'done'; result: ProvisionCategoriesResponse }
  | { status: 'error'; error: unknown };

function provisionBanner(state: ProvisionState, retry: () => void): StatusBannerProps | null {
  if (state.status === 'done') {
    const { created, existing } = state.result;
    const parts = [
      created.length > 0 ? `Created: ${created.join(', ')}.` : null,
      existing.length > 0 ? `Already set up: ${existing.join(', ')}.` : null,
    ].filter(Boolean);
    return {
      intent: 'success',
      title:
        created.length > 0 ? 'Category colors are set up' : 'Category colors were already set up',
      message: parts.join(' ') || 'No categories needed changes.',
    };
  }
  if (state.status === 'error') {
    const { kind, message } = provisionError(state.error);
    return kind === 'error'
      ? { intent: 'error', message, onRetry: retry }
      : {
          intent: 'warning',
          title: kind === 'consent' ? 'Admin approval needed' : 'Not available yet',
          message,
        };
  }
  return null;
}

export type SettingsViewProps = {
  client: ApiClient;
  settings: Settings;
  onBack: () => void;
};

export function SettingsView({ client, settings: hook, onBack }: SettingsViewProps) {
  const styles = useStyles();
  const { settings, save } = hook;
  const [vipInput, setVipInput] = useState('');
  const [vipError, setVipError] = useState<string | null>(null);
  const [limitError, setLimitError] = useState<string | null>(null);
  const [provision, setProvision] = useState<ProvisionState>({ status: 'idle' });

  const addVip = (event: FormEvent) => {
    event.preventDefault();
    const { list, error } = addVipSender(settings.vipSenders, vipInput);
    setVipError(error);
    if (error) return;
    setVipInput('');
    void save({ ...settings, vipSenders: list });
  };

  const setScanLimit = (value: number | string | null | undefined) => {
    const limit = parseScanLimit(value);
    if (limit === null) {
      setLimitError(`Enter a whole number from 1 to ${MAX_SCAN_LIMIT}.`);
      return;
    }
    setLimitError(null);
    if (limit !== settings.scanLimit) void save({ ...settings, scanLimit: limit });
  };

  const provisionCategories = async () => {
    setProvision({ status: 'working' });
    try {
      setProvision({ status: 'done', result: await client.provisionCategories() });
    } catch (error) {
      setProvision({ status: 'error', error });
    }
  };

  const banner = provisionBanner(provision, () => void provisionCategories());

  return (
    <main className={styles.root}>
      <header className={styles.header}>
        <Button
          appearance="subtle"
          icon={<ArrowLeft20Regular />}
          aria-label="Back to messages"
          onClick={onBack}
        />
        <Subtitle1 as="h1" className={styles.title}>
          Settings
        </Subtitle1>
        <Caption1 className={styles.saveStatus} aria-live="polite">
          {hook.status === 'saving' ? 'Saving…' : hook.status === 'saved' ? 'Saved' : ''}
        </Caption1>
      </header>

      {hook.error ? <StatusBanner intent="error" message={hook.error} /> : null}

      <section className={styles.section} aria-labelledby="vip-heading">
        <Subtitle2 as="h2" id="vip-heading">
          VIP senders
        </Subtitle2>
        <form className={styles.addRow} onSubmit={addVip} noValidate>
          <Field
            className={styles.addInput}
            hint="VIP senders get a badge in the list"
            validationState={vipError ? 'error' : 'none'}
            validationMessage={vipError ?? undefined}
          >
            <Input
              type="email"
              value={vipInput}
              placeholder="name@contoso.com or @contoso.com"
              aria-label="VIP sender email address or @domain"
              onChange={(_, data) => {
                setVipInput(data.value);
                if (vipError) setVipError(null);
              }}
            />
          </Field>
          <Button type="submit">Add</Button>
        </form>
        {settings.vipSenders.length > 0 ? (
          <ul className={styles.list} aria-label="VIP senders">
            {settings.vipSenders.map((entry) => (
              <li key={entry} className={styles.entry}>
                <Body1 className={styles.entryText} title={entry}>
                  {entry}
                </Body1>
                <Button
                  appearance="subtle"
                  size="small"
                  icon={<Dismiss16Regular />}
                  aria-label={`Remove ${entry}`}
                  onClick={() =>
                    void save({
                      ...settings,
                      vipSenders: removeVipSender(settings.vipSenders, entry),
                    })
                  }
                />
              </li>
            ))}
          </ul>
        ) : (
          <Caption1 className={styles.muted}>No VIP senders yet.</Caption1>
        )}
        <Caption1 className={styles.muted}>
          {`${settings.vipSenders.length} of ${MAX_VIP_SENDERS}`}
        </Caption1>
      </section>

      <Divider />

      <section className={styles.section} aria-labelledby="scan-heading">
        <Subtitle2 as="h2" id="scan-heading">
          Scanning and labels
        </Subtitle2>
        <Field
          label="Messages per scan"
          hint={`From 1 to ${MAX_SCAN_LIMIT} of your newest Inbox messages`}
          validationState={limitError ? 'error' : 'none'}
          validationMessage={limitError ?? undefined}
        >
          <SpinButton
            min={1}
            max={MAX_SCAN_LIMIT}
            value={settings.scanLimit}
            onChange={(_, data) => setScanLimit(data.value ?? data.displayValue)}
          />
        </Field>
        <Switch
          label="Flag P1 messages for follow-up"
          checked={settings.flagP1}
          onChange={(_, data) => void save({ ...settings, flagP1: data.checked })}
        />
        <Caption1 className={styles.muted}>
          When you apply labels to a P1 message, Outlook also flags it. JevMail never clears a flag.
        </Caption1>
      </section>

      <Divider />

      <section className={styles.section} aria-labelledby="colors-heading">
        <Subtitle2 as="h2" id="colors-heading">
          Category colors
        </Subtitle2>
        <Caption1 className={styles.muted}>
          Optional. Creates the six “Jev ·” categories in Outlook with matching colors. Needs the
          MailboxSettings permission.
        </Caption1>
        <Button
          icon={provision.status === 'working' ? <Spinner size="tiny" /> : <Color20Regular />}
          disabled={provision.status === 'working'}
          onClick={() => void provisionCategories()}
        >
          {provision.status === 'working' ? 'Setting up…' : 'Set up category colors'}
        </Button>
        {banner ? <StatusBanner {...banner} /> : null}
      </section>
    </main>
  );
}
