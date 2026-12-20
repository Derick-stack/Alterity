export default class Anthropic { constructor() { this.beta = { messages: { create: async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: globalThis.claudeReply }] }) } }; } }
Anthropic.RateLimitError = class extends Error {}; Anthropic.APIError = class extends Error {};
