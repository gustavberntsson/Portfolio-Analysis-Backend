# Portfolio Analytics API

Microservices backend for stock portfolio management. Three services that talk to each other via REST APIs.

Developed this locally over a few days with tons of messy commits, API keys accidentally pushed, "fix fix fix" commits, etc. Cleaned it up into one proper commit before making it public.

## What It Does

**Market Data Service** (3001) - Fetches stock prices from Alpha Vantage, caches in Redis

**Portfolio Service** (3002) - Manage portfolios, track holdings, calculate gains/losses

**Alert Service** (3003) - Price alerts with scheduled monitoring

## Quick Start
```bash
git clone 
cd portfolio-analytics-api
docker-compose up --build
```

That's it. Everything starts automatically on ports 3001, 3002, 3003.

Test it:
```bash
curl http://localhost:3001/api/quote/AAPL
curl http://localhost:3002/health
```

## API Examples

**Get stock price:**
```bash
curl http://localhost:3001/api/quote/AAPL
```

**Create portfolio:**
```bash
curl -X POST http://localhost:3002/api/portfolios \
  -H "Content-Type: application/json" \
  -d '{"name":"Tech Stocks"}'
```

**Add holding:**
```bash
curl -X POST http://localhost:3002/api/portfolios/{portfolio-id}/holdings \
  -H "Content-Type: application/json" \
  -d '{"symbol":"AAPL","quantity":10,"price":275}'
```

**View portfolio performance:**
```bash
curl http://localhost:3002/api/portfolios/{portfolio-id}
```

**Create price alert:**
```bash
curl -X POST http://localhost:3003/api/alerts \
  -H "Content-Type: application/json" \
  -d '{"symbol":"TSLA","type":"above","targetPrice":400}'
```

## Architecture
```
Market Data (3001) → Redis → Portfolio (3002)
                            ↘ Alert (3003)
```

Independent services communicating via REST. Redis caches API responses (free tier = 25 calls/day).

## Tech Stack

Node.js, Express, Redis, Docker Compose

No database - in-memory storage keeps it simple for this demo.

## Notes

- API has rate limits (free tier)
- Data resets on restart (in-memory only)
- No auth (backend demo)

Built to show microservices architecture, caching strategies, and Docker setup.