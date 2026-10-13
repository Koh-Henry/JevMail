// Validates Entra v2 access tokens with jose: RS256 signature against the Entra JWKS,
// aud = API client ID, iss = https://login.microsoftonline.com/{tid}/v2.0,
// scp contains access_as_user, and the optional tenant allow-list.
