// Calls another handler in this folder and returns its JSON, or null.
module.exports = (handler, query) => new Promise(done => {
  let code = 200;
  const res = { setHeader() {}, status(c) { code = c; return res; }, json(j) { done(code === 200 ? j : null); } };
  Promise.resolve(handler({ method: 'GET', query, headers: {} }, res)).catch(() => done(null));
});
