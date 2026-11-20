// client-key.cjs — clientKeyOf(trustProxy): req -> the key a limiter counts
// a client by. Behind nginx (which overwrites X-Forwarded-For with the
// client address) the first hop of that header, else the socket address;
// without trustProxy, the socket address.
/* containers-login Task 13 (moved here from routes.cjs by the final fix
   wave, I1/I3): POST /ident, the socket's guest mint and the admin login
   all count a client the same way. Stateless. */
"use strict";

const socketAddr = (req) => (req && req.socket && req.socket.remoteAddress) || "";
const firstHop = (req) => String((req && req.headers && req.headers["x-forwarded-for"]) || "")
  .split(",")[0].trim() || socketAddr(req);
const CLIENT_KEY = { true: firstHop, false: socketAddr };

const clientKeyOf = (trustProxy) => CLIENT_KEY[trustProxy === true];

module.exports = { clientKeyOf };
