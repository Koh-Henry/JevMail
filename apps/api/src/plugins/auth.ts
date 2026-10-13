// Fastify preHandler that requires a verified Entra identity on /api routes (skipped
// only in DEMO_MODE) and attaches request.identity { tenantId, userId, token }.
