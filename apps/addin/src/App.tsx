// Root component: FluentProvider with the Outlook-matching theme, loads /api/config,
// and switches between the Triage and Settings views.

import {
  FluentProvider,
  makeStaticStyles,
  makeStyles,
  Spinner,
  tokens,
} from '@fluentui/react-components';
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import type { PublicConfig } from '#contracts';
import { type ApiClient, createApiClient, describeError } from './api/client.ts';
import { createNaaAuth } from './auth/naa.ts';
import { StatusBanner } from './components/StatusBanner.tsx';
import { useSettings } from './features/settings/useSettings.ts';
import { TriageView } from './features/triage/TriageView.tsx';
import { useTriage } from './features/triage/useTriage.ts';
import { getHostInfo, type HostInfo } from './office/context.ts';
import { getSettingsStore } from './office/settings.ts';
import { getTheme, subscribeToThemeChanges } from './theme.ts';

const useStaticStyles = makeStaticStyles({
  body: { margin: 0 },
});

const useStyles = makeStyles({
  provider: {
    minHeight: '100vh',
    backgroundColor: tokens.colorNeutralBackground1,
  },
  center: {
    padding: tokens.spacingHorizontalM,
  },
});

type ConfigState =
  | { status: 'loading' }
  | { status: 'ready'; config: PublicConfig }
  | { status: 'error'; message: string };

// Most sessions never open Settings, so its code loads on first use.
const SettingsView = lazy(() =>
  import('./features/settings/SettingsView.tsx').then((module) => ({
    default: module.SettingsView,
  })),
);

// /api/config is public, so this client never asks for a token.
const publicClient = createApiClient({ getToken: async () => null });

export function App() {
  useStaticStyles();
  const styles = useStyles();
  const [theme, setTheme] = useState(getTheme);
  const [host] = useState(getHostInfo);
  const [configState, setConfigState] = useState<ConfigState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => subscribeToThemeChanges(() => setTheme(getTheme())), []);

  useEffect(() => {
    // `attempt` re-runs the load when the user retries.
    void attempt;
    let active = true;
    setConfigState({ status: 'loading' });
    publicClient.getConfig().then(
      (config) => {
        if (active) setConfigState({ status: 'ready', config });
      },
      (error: unknown) => {
        if (active) setConfigState({ status: 'error', message: describeError(error) });
      },
    );
    return () => {
      active = false;
    };
  }, [attempt]);

  const retry = useCallback(() => setAttempt((value) => value + 1), []);

  return (
    <FluentProvider theme={theme} className={styles.provider}>
      {configState.status === 'loading' ? (
        <div className={styles.center}>
          <Spinner label="Loading JevMail…" />
        </div>
      ) : configState.status === 'error' ? (
        <div className={styles.center}>
          <StatusBanner
            intent="error"
            title="JevMail couldn’t start"
            message={configState.message}
            onRetry={retry}
          />
        </div>
      ) : (
        <SignInGate config={configState.config} host={host} />
      )}
    </FluentProvider>
  );
}

/** Live mode needs Outlook with nested app authentication; demo mode needs neither. */
function SignInGate({ config, host }: { config: PublicConfig; host: HostInfo }) {
  const styles = useStyles();
  const { auth } = config;
  const canSignIn = host.inOutlook && host.supportsNestedAppAuth;

  const client = useMemo<ApiClient | null>(() => {
    if (!auth) return publicClient;
    if (!canSignIn) return null;
    // MSAL initializes on the first Scan, Apply or Set up colors, never on load.
    const naa = createNaaAuth(auth);
    return createApiClient({ getToken: (options) => naa.getToken(options) });
  }, [auth, canSignIn]);

  if (!client) {
    return (
      <div className={styles.center}>
        {host.inOutlook ? (
          <StatusBanner
            intent="warning"
            title="Update Outlook to use JevMail"
            message="This version of Outlook can’t sign you in to JevMail. Update Outlook, or use Outlook on the web."
          />
        ) : (
          <StatusBanner
            intent="info"
            title="Open JevMail from Outlook to sign in"
            message="JevMail signs you in through Outlook. Open it from the JevMail button in a message."
          />
        )}
      </div>
    );
  }
  return <Workspace client={client} config={config} host={host} />;
}

function Workspace({
  client,
  config,
  host,
}: {
  client: ApiClient;
  config: PublicConfig;
  host: HostInfo;
}) {
  const styles = useStyles();
  const [view, setView] = useState<'triage' | 'settings'>('triage');
  const store = useMemo(getSettingsStore, []);
  const settings = useSettings(store);
  const { scanLimit, vipSenders, flagP1 } = settings.settings;
  // Lives here rather than in TriageView so results survive a visit to Settings.
  const triage = useTriage(client, { flagP1 });
  const scanRequest = useMemo(() => ({ limit: scanLimit, vipSenders }), [scanLimit, vipSenders]);

  return view === 'settings' ? (
    <Suspense
      fallback={
        <div className={styles.center}>
          <Spinner label="Loading settings…" />
        </div>
      }
    >
      <SettingsView client={client} settings={settings} onBack={() => setView('triage')} />
    </Suspense>
  ) : (
    <TriageView
      triage={triage}
      config={config}
      scanRequest={scanRequest}
      userDisplayName={host.userDisplayName}
      onOpenSettings={() => setView('settings')}
    />
  );
}
