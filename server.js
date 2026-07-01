const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { promisify } = require("node:util");
const db = require("./database");

const scrypt = promisify(crypto.scrypt);
const root = __dirname;
const port = Number(process.env.PORT || 3000);
const sessionDays = 7;
const mime = {".html":"text/html; charset=utf-8",".css":"text/css; charset=utf-8",".js":"text/javascript; charset=utf-8",".json":"application/json; charset=utf-8",".png":"image/png",".jpg":"image/jpeg",".jpeg":"image/jpeg",".avif":"image/avif",".webp":"image/webp",".webm":"video/webm",".mp4":"video/mp4",".mov":"video/quicktime",".svg":"image/svg+xml",".ico":"image/x-icon",".txt":"text/plain; charset=utf-8"};
const now = () => new Date().toISOString();
const publicId = prefix => `${prefix}-${crypto.randomUUID()}`;
const sha256 = value => crypto.createHash("sha256").update(value).digest("hex");
const cents = value => Math.round(Number(value) * 100);
const loginAttempts = new Map();
const quoteCache = new Map();
const supportedStockSymbols = new Set(["AAPL","AMZN","GOOGL","JNJ","JPM","META","MSFT","NFLX","NVDA","TSLA"]);

async function passwordHash(password) {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(password, salt, 64);
  return `scrypt:${salt.toString("hex")}:${Buffer.from(hash).toString("hex")}`;
}
async function passwordMatches(password, stored) {
  const [algorithm, saltHex, hashHex] = String(stored).split(":");
  if (algorithm !== "scrypt" || !saltHex || !hashHex) return false;
  const actual = Buffer.from(await scrypt(password, Buffer.from(saltHex, "hex"), 64));
  const expected = Buffer.from(hashHex, "hex");
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}
function json(res, status, payload, headers={}) {
  res.writeHead(status, {"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store",...headers});
  res.end(JSON.stringify(payload));
}
function cookies(req) {
  return Object.fromEntries((req.headers.cookie || "").split(";").filter(Boolean).map(item => {
    const index = item.indexOf("=");
    return [item.slice(0,index).trim(), decodeURIComponent(item.slice(index+1))];
  }));
}
function sessionCookie(token) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `tesla_session=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${sessionDays*86400}${secure}`;
}
function clearCookie() { return "tesla_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0"; }
function requestIp(req) { return String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0].trim(); }
async function body(req) {
  let value = "", size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 1024 * 1024) throw Object.assign(new Error("Request body is too large."), { status: 413 });
    value += chunk;
  }
  if (!value) return {};
  try { return JSON.parse(value); } catch { throw Object.assign(new Error("Invalid JSON body."), { status: 400 }); }
}
function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try { return new URL(origin).host === req.headers.host; } catch { return false; }
}
function currentUser(req) {
  const token = cookies(req).tesla_session;
  if (!token) return null;
  return db.prepare(`
    SELECT u.id,u.public_id,u.name,u.email,u.country,u.currency,u.status,u.created_at
    FROM sessions s JOIN users u ON u.id=s.user_id
    WHERE s.token_hash=? AND s.expires_at>? AND u.status='active'
  `).get(sha256(token), now()) || null;
}
function requireUser(req, res) {
  const user = currentUser(req);
  if (!user) json(res, 401, { error:"Authentication required." });
  return user;
}
function createSession(user, req) {
  const token = crypto.randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + sessionDays*86400000).toISOString();
  db.prepare("INSERT INTO sessions (user_id,token_hash,ip_address,user_agent,expires_at,created_at) VALUES (?,?,?,?,?,?)")
    .run(user.id, sha256(token), requestIp(req), String(req.headers["user-agent"]||"").slice(0,500), expires, now());
  return token;
}
function userPayload(user) {
  return { id:user.public_id, name:user.name, email:user.email, country:user.country, currency:user.currency, createdAt:user.created_at };
}
function audit(actorId, action, entityType, entityId, details, req) {
  db.prepare("INSERT INTO audit_logs (actor_type,actor_id,action,entity_type,entity_id,details_json,ip_address,created_at) VALUES ('user',?,?,?,?,?,?,?)")
    .run(actorId, action, entityType, entityId, JSON.stringify(details||{}), requestIp(req), now());
}

async function api(req, res, url) {
  if (req.method !== "GET" && !sameOrigin(req)) return json(res, 403, { error:"Invalid request origin." });

  if (req.method === "POST" && url.pathname === "/api/register") {
    const input = await body(req);
    const name = String(input.name||"").trim(), email = String(input.email||"").trim().toLowerCase(), password = String(input.password||""), confirmation = String(input.passwordConfirmation||""), country = String(input.country||"").trim(), currency = String(input.currency||"USD").trim().toUpperCase();
    const errors = {};
    if (name.length < 2 || name.length > 100) errors.name = "Enter your full name.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = "Enter a valid email address.";
    if (password.length < 8 || !/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/\d/.test(password)) errors.password = "Use at least 8 characters with uppercase, lowercase, and a number.";
    if (password !== confirmation) errors.passwordConfirmation = "Passwords do not match.";
    if (!country) errors.country = "Select your country.";
    if (!/^[A-Z]{3}$/.test(currency)) errors.currency = "Select a valid currency.";
    if (Object.keys(errors).length) return json(res, 422, { error:"Please correct the highlighted fields.", fields:errors });
    if (db.prepare("SELECT 1 FROM users WHERE email=?").get(email)) return json(res, 409, { error:"An account already exists for this email.", fields:{email:"Email is already registered."} });
    const timestamp=now(), hash=await passwordHash(password), id=publicId("USR");
    db.exec("BEGIN IMMEDIATE");
    let result;
    try {
      result=db.prepare("INSERT INTO users (public_id,name,email,password_hash,country,currency,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)").run(id,name,email,hash,country,currency,timestamp,timestamp);
      db.prepare("INSERT INTO wallets (user_id,currency,created_at,updated_at) VALUES (?,?,?,?)").run(result.lastInsertRowid,currency,timestamp,timestamp);
      db.prepare("INSERT INTO audit_logs (actor_type,actor_id,action,entity_type,entity_id,details_json,ip_address,created_at) VALUES ('user',?,'registered','user',?, '{}',?,?)").run(id,id,requestIp(req),timestamp);
      db.exec("COMMIT");
    } catch(error) { db.exec("ROLLBACK"); throw error; }
    const user=db.prepare("SELECT * FROM users WHERE id=?").get(result.lastInsertRowid), token=createSession(user,req);
    return json(res,201,{message:"Account created successfully.",user:userPayload(user)},{ "Set-Cookie":sessionCookie(token) });
  }

  if (req.method === "POST" && url.pathname === "/api/login") {
    const ip=requestIp(req), attempts=loginAttempts.get(ip)||{count:0,reset:Date.now()+15*60000};
    if(Date.now()>attempts.reset){attempts.count=0;attempts.reset=Date.now()+15*60000}
    if(attempts.count>=10)return json(res,429,{error:"Too many login attempts. Try again later."});
    const input=await body(req),email=String(input.email||"").trim().toLowerCase(),password=String(input.password||""),user=db.prepare("SELECT * FROM users WHERE email=?").get(email);
    if(!user||!(await passwordMatches(password,user.password_hash))){attempts.count++;loginAttempts.set(ip,attempts);return json(res,401,{error:"Incorrect email address or password."})}
    if(user.status!=="active")return json(res,403,{error:"This account is not active."});
    loginAttempts.delete(ip);const token=createSession(user,req);audit(user.public_id,"logged_in","session",null,{},req);
    return json(res,200,{message:"Signed in successfully.",user:userPayload(user)},{ "Set-Cookie":sessionCookie(token) });
  }
  if (req.method === "POST" && url.pathname === "/api/logout") {
    const token=cookies(req).tesla_session;if(token)db.prepare("DELETE FROM sessions WHERE token_hash=?").run(sha256(token));
    return json(res,200,{message:"Signed out."},{"Set-Cookie":clearCookie()});
  }
  if (req.method === "GET" && url.pathname === "/api/me") {
    const user=requireUser(req,res);if(!user)return;return json(res,200,{user:userPayload(user)});
  }
  if (req.method === "GET" && url.pathname === "/api/wallet") {
    const user=requireUser(req,res);if(!user)return;const wallet=db.prepare("SELECT * FROM wallets WHERE user_id=?").get(user.id);
    return json(res,200,{wallet:{currency:wallet.currency,availableCents:wallet.available_cents,pendingCents:wallet.pending_cents}});
  }
  if (req.method === "GET" && url.pathname === "/api/wallet/transactions") {
    const user=requireUser(req,res);if(!user)return;const rows=db.prepare("SELECT public_id,type,direction,amount_cents,fee_cents,currency,method,reference,status,created_at FROM wallet_transactions WHERE user_id=? ORDER BY created_at DESC LIMIT 100").all(user.id);
    return json(res,200,{transactions:rows});
  }
  if (req.method === "POST" && url.pathname === "/api/wallet/deposits") {
    const user=requireUser(req,res);if(!user)return;const input=await body(req),amount=cents(input.amount),method=String(input.method||"").trim(),reference=String(input.reference||"").trim();
    if(!Number.isSafeInteger(amount)||amount<100)return json(res,422,{error:"Deposit must be at least $1.00."});
    if(!["Bitcoin","Ethereum","Litecoin","Bank Transfer","USDT"].includes(method))return json(res,422,{error:"Select a supported deposit method."});
    if(reference.length<8)return json(res,422,{error:"Enter a valid transaction reference."});
    const wallet=db.prepare("SELECT * FROM wallets WHERE user_id=?").get(user.id),id=publicId("TXN"),timestamp=now();
    db.exec("BEGIN IMMEDIATE");try{db.prepare("INSERT INTO wallet_transactions (public_id,wallet_id,user_id,type,direction,amount_cents,currency,method,reference,status,created_at,updated_at) VALUES (?,?,?,'deposit','credit',?,?,?,?, 'pending',?,?)").run(id,wallet.id,user.id,amount,wallet.currency,method,reference,timestamp,timestamp);db.prepare("UPDATE wallets SET pending_cents=pending_cents+?,version=version+1,updated_at=? WHERE id=?").run(amount,timestamp,wallet.id);db.exec("COMMIT")}catch(e){db.exec("ROLLBACK");throw e}
    audit(user.public_id,"created_deposit","wallet_transaction",id,{amount,method},req);return json(res,201,{message:"Deposit submitted for verification.",transactionId:id});
  }
  if (req.method === "POST" && url.pathname === "/api/wallet/withdrawals") {
    const user=requireUser(req,res);if(!user)return;const input=await body(req),amount=cents(input.amount),method=String(input.method||"").trim(),destination=String(input.destination||"").trim(),fee=Math.round(amount*.015);
    if(!Number.isSafeInteger(amount)||amount<100)return json(res,422,{error:"Withdrawal must be at least $1.00."});
    if(destination.length<6)return json(res,422,{error:"Enter a valid withdrawal destination."});
    const wallet=db.prepare("SELECT * FROM wallets WHERE user_id=?").get(user.id);if(wallet.available_cents<amount+fee)return json(res,409,{error:"Insufficient available balance."});
    const id=publicId("TXN"),timestamp=now();db.exec("BEGIN IMMEDIATE");try{const updated=db.prepare("UPDATE wallets SET available_cents=available_cents-?,pending_cents=pending_cents+?,version=version+1,updated_at=? WHERE id=? AND available_cents>=?").run(amount+fee,amount,timestamp,wallet.id,amount+fee);if(!updated.changes)throw Object.assign(new Error("Insufficient available balance."),{status:409});db.prepare("INSERT INTO wallet_transactions (public_id,wallet_id,user_id,type,direction,amount_cents,fee_cents,currency,method,reference,status,metadata_json,created_at,updated_at) VALUES (?,?,?,'withdrawal','debit',?,?,?,?,?,'pending',?,?,?)").run(id,wallet.id,user.id,amount,fee,wallet.currency,method,destination,JSON.stringify({destination}),timestamp,timestamp);db.exec("COMMIT")}catch(e){db.exec("ROLLBACK");throw e}
    audit(user.public_id,"created_withdrawal","wallet_transaction",id,{amount,method},req);return json(res,201,{message:"Withdrawal request submitted.",transactionId:id});
  }
  if (req.method === "GET" && url.pathname === "/api/investment-plans") {
    const plans=db.prepare("SELECT public_id,name,category,nav_cents,minimum_cents,projected_return_bps,management_fee_bps,risk_level,description FROM investment_plans WHERE status='active' ORDER BY id").all();return json(res,200,{plans});
  }
  if (req.method === "GET" && url.pathname === "/api/stocks/quotes") {
    const apiKey=process.env.FINNHUB_API_KEY;
    if(!apiKey)return json(res,503,{error:"Live market feed is not configured.",code:"MARKET_FEED_NOT_CONFIGURED"});
    const requested=(url.searchParams.get("symbols")||"").toUpperCase().split(",").map(s=>s.trim()).filter(Boolean),symbols=[...new Set(requested)].filter(s=>supportedStockSymbols.has(s)).slice(0,10);
    if(!symbols.length)return json(res,422,{error:"Choose at least one supported stock symbol."});
    const quotes=await Promise.all(symbols.map(async symbol=>{const cached=quoteCache.get(symbol);if(cached&&Date.now()-cached.cachedAt<30000)return cached.value;const response=await fetch(`https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(symbol)}`,{headers:{"X-Finnhub-Token":apiKey,"User-Agent":"TeslaDrives/1.0"},signal:AbortSignal.timeout(8000)});if(!response.ok)throw Object.assign(new Error(`Market provider returned ${response.status}.`),{status:502});const quote=await response.json();if(!Number.isFinite(quote.c)||quote.c<=0)throw Object.assign(new Error(`No live quote is available for ${symbol}.`),{status:502});const value={symbol,current:quote.c,change:quote.d,percentChange:quote.dp,high:quote.h,low:quote.l,open:quote.o,previousClose:quote.pc,timestamp:quote.t?new Date(quote.t*1000).toISOString():now()};quoteCache.set(symbol,{value,cachedAt:Date.now()});return value}));
    return json(res,200,{source:"Finnhub",realtime:true,quotes,updatedAt:now(),cacheSeconds:30});
  }
  if (req.method === "GET" && url.pathname === "/api/investment-orders") {
    const user=requireUser(req,res);if(!user)return;const orders=db.prepare("SELECT o.public_id,o.amount_cents,o.fee_cents,o.units_micros,o.status,o.created_at,p.name AS plan_name FROM investment_orders o JOIN investment_plans p ON p.id=o.plan_id WHERE o.user_id=? ORDER BY o.created_at DESC").all(user.id);return json(res,200,{orders});
  }
  if (req.method === "POST" && url.pathname === "/api/investment-orders") {
    const user=requireUser(req,res);if(!user)return;const input=await body(req),amount=cents(input.amount),plan=db.prepare("SELECT * FROM investment_plans WHERE public_id=? AND status='active'").get(String(input.planId||""));
    if(!plan)return json(res,404,{error:"Investment plan was not found."});if(!Number.isSafeInteger(amount)||amount<plan.minimum_cents)return json(res,422,{error:`Minimum investment is ${(plan.minimum_cents/100).toFixed(2)}.`});
    const fee=Math.round(amount*.01),total=amount+fee,wallet=db.prepare("SELECT * FROM wallets WHERE user_id=?").get(user.id);if(wallet.available_cents<total)return json(res,409,{error:"Insufficient wallet balance."});
    const orderId=publicId("ORD"),transactionId=publicId("TXN"),timestamp=now(),units=Math.floor((amount/plan.nav_cents)*1_000_000);
    db.exec("BEGIN IMMEDIATE");try{const update=db.prepare("UPDATE wallets SET available_cents=available_cents-?,version=version+1,updated_at=? WHERE id=? AND available_cents>=?").run(total,timestamp,wallet.id,total);if(!update.changes)throw Object.assign(new Error("Insufficient wallet balance."),{status:409});const tx=db.prepare("INSERT INTO wallet_transactions (public_id,wallet_id,user_id,type,direction,amount_cents,fee_cents,currency,method,status,created_at,updated_at) VALUES (?,?,?,'investment','debit',?,?,?,'wallet','confirmed',?,?)").run(transactionId,wallet.id,user.id,amount,fee,wallet.currency,timestamp,timestamp);db.prepare("INSERT INTO investment_orders (public_id,user_id,plan_id,amount_cents,fee_cents,units_micros,status,wallet_transaction_id,created_at,updated_at) VALUES (?,?,?,?,?,?,'placed',?,?,?)").run(orderId,user.id,plan.id,amount,fee,units,tx.lastInsertRowid,timestamp,timestamp);db.exec("COMMIT")}catch(e){db.exec("ROLLBACK");throw e}
    audit(user.public_id,"placed_investment_order","investment_order",orderId,{amount,plan:plan.public_id},req);return json(res,201,{message:"Your order has been placed.",orderId});
  }
  return json(res,404,{error:"API endpoint not found."});
}

function staticFile(req,res,url) {
  let pathname=decodeURIComponent(url.pathname);
  if(pathname==="/")pathname="/index.html";
  if(!path.extname(pathname))pathname += ".html";
  const file=path.resolve(root, "."+pathname);
  if(!file.startsWith(root+path.sep))return json(res,403,{error:"Forbidden."});
  fs.stat(file,(error,stat)=>{
    if(error||!stat.isFile())return json(res,404,{error:"Page not found."});
    const type=mime[path.extname(file).toLowerCase()]||"application/octet-stream";
    const baseHeaders={"Content-Type":type,"Cache-Control":type.startsWith("text/html")?"no-cache":"public, max-age=3600","X-Content-Type-Options":"nosniff","Referrer-Policy":"strict-origin-when-cross-origin","X-Frame-Options":"SAMEORIGIN","Accept-Ranges":"bytes"};
    const range=req.headers.range;
    if(range&&type.startsWith("video/")){const match=/bytes=(\d*)-(\d*)/.exec(range),start=match?.[1]?Number(match[1]):0,end=match?.[2]?Math.min(Number(match[2]),stat.size-1):stat.size-1;if(!match||start>end||start>=stat.size){res.writeHead(416,{"Content-Range":`bytes */${stat.size}`});return res.end()}res.writeHead(206,{...baseHeaders,"Content-Range":`bytes ${start}-${end}/${stat.size}`,"Content-Length":end-start+1});if(req.method==="HEAD")return res.end();return fs.createReadStream(file,{start,end}).pipe(res)}
    res.writeHead(200,{...baseHeaders,"Content-Length":stat.size});if(req.method==="HEAD")return res.end();fs.createReadStream(file).pipe(res);
  });
}
const server=http.createServer(async(req,res)=>{
  const url=new URL(req.url,`http://${req.headers.host||"localhost"}`);
  try{if(url.pathname.startsWith("/api/"))await api(req,res,url);else if(req.method==="GET"||req.method==="HEAD")staticFile(req,res,url);else json(res,405,{error:"Method not allowed."})}
  catch(error){console.error(error);json(res,error.status||500,{error:error.status?error.message:"The server could not complete this request."})}
});
server.listen(port,()=>console.log(`Tesla Drives running at http://localhost:${port}`));
