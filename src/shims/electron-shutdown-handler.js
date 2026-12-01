module.exports = new Proxy({}, { get: (t, k) => (k === 'enabled' ? false : () => {}) });
