// Nested app authentication with MSAL.js (createNestablePublicClientApplication).
// Requests tokens only for api://<api-client-id>/access_as_user, never for Graph.
// Silent first, popup on InteractionRequiredAuthError; reports clients without
// NestedAppAuth 1.1 so the UI can ask the user to update Outlook.
