// Reads process.env once and validates it with Zod. Enforces mode rules: DEMO_MODE is
// refused when NODE_ENV=production, and live mode requires the Entra and TypeSafe settings.
