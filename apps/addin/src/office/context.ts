// Office host facts for the UI: running inside Outlook or a plain browser, platform,
// requirement-set support, and the signed-in user's display name.

export type HostInfo = {
  /** True when the task pane runs inside an Outlook client. */
  inOutlook: boolean;
  /** Office.PlatformType value such as "OfficeOnline", "PC" or "Mac"; null outside Office. */
  platform: string | null;
  /** NestedAppAuth 1.1 support; always false outside Outlook. */
  supportsNestedAppAuth: boolean;
  /** The mailbox owner's display name when Outlook exposes it. */
  userDisplayName: string | null;
};

const BROWSER_HOST: HostInfo = {
  inOutlook: false,
  platform: null,
  supportsNestedAppAuth: false,
  userDisplayName: null,
};

/** Reads host facts from Office.js. Safe to call when Office.js is missing or reports no host. */
export function getHostInfo(): HostInfo {
  if (typeof Office === 'undefined') return BROWSER_HOST;
  try {
    const context = Office.context;
    const inOutlook = context?.diagnostics?.host === Office.HostType.Outlook;
    if (!inOutlook) return BROWSER_HOST;
    const displayName = context.mailbox?.userProfile?.displayName?.trim();
    return {
      inOutlook,
      platform: context.diagnostics.platform ? String(context.diagnostics.platform) : null,
      supportsNestedAppAuth: context.requirements?.isSetSupported('NestedAppAuth', '1.1') ?? false,
      userDisplayName: displayName ? displayName : null,
    };
  } catch {
    // Office.context throws in some browsers before Office.onReady or outside a host.
    return BROWSER_HOST;
  }
}
