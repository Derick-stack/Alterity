export default {
  setVapidDetails(subject, pub, priv) { if (String(priv).length !== 43) throw new Error('Vapid private key should be 32 bytes long when decoded.'); },
  async sendNotification(sub, payload) { globalThis.pushes.push({ endpoint: sub.endpoint, ...JSON.parse(payload) }); if (sub.endpoint.startsWith('gone')) { const e = new Error('gone'); e.statusCode = 410; throw e; } }
};
