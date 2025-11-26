require('dotenv').config();
const express = require('express');
const cors = require('cors');
const axios = require('axios');
const redis = require('redis');

const app = express();
const PORT = process.env.PORT || 3001;

app.use(cors());
app.use(express.json());

let r = null;

(async () => {
  try {
    const c = redis.createClient({
      socket: {
        host: process.env.REDIS_HOST || 'localhost',
        port: process.env.REDIS_PORT || 6379,
        connectTimeout: 5000
      }
    });
    c.on('error', () => {});
    await c.connect();
    console.log('redis ok');
    r = c;
  } catch {
    console.log('no redis, skip caching');
  }
})();

const KEY = process.env.ALPHA_VANTAGE_API_KEY;
const BASE = 'https://www.alphavantage.co/query';

const withCache = async (key, fn, ttl = 3600) => {
  if (r) {
    try {
      const cached = await r.get(key);
      if (cached) {
        console.log('cache hit', key);
        return JSON.parse(cached);
      }
    } catch {}
  }

  console.log('fetch', key);
  const data = await fn();

  if (r) {
    try { await r.setEx(key, ttl, JSON.stringify(data)); } catch {}
  }

  return data;
};

app.get('/api/quote/:symbol', async (req, res) => {
  try {
    const sym = req.params.symbol.toUpperCase();
    const cacheKey = `quote:${sym}`;

    const data = await withCache(cacheKey, async () => {
      const x = await axios.get(BASE, {
        params: {
          function: 'GLOBAL_QUOTE',
          symbol: sym,
          apikey: KEY
        }
      });

      const q = x.data['Global Quote'];
      if (!q || !Object.keys(q).length) throw new Error('invalid symbol or API limit');

      return {
        symbol: q['01. symbol'],
        price: +q['05. price'],
        change: +q['09. change'],
        changePercent: q['10. change percent'],
        volume: +q['06. volume'],
        lastUpdated: q['07. latest trading day']
      };
    }, 300);

    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'quote failed' });
  }
});

app.get('/api/history/:symbol', async (req, res) => {
  try {
    const sym = req.params.symbol.toUpperCase();
    const interval = req.query.interval || 'daily';
    const cacheKey = `history:${sym}:${interval}`;

    const data = await withCache(cacheKey, async () => {
      const map = {
        daily: 'TIME_SERIES_DAILY',
        weekly: 'TIME_SERIES_WEEKLY',
        monthly: 'TIME_SERIES_MONTHLY'
      };

      const x = await axios.get(BASE, {
        params: {
          function: map[interval] || 'TIME_SERIES_DAILY',
          symbol: sym,
          apikey: KEY
        }
      });

      const key = Object.keys(x.data).find(k => k.includes('Time Series'));
      if (!key) throw new Error('invalid symbol or API limit');

      return Object.entries(x.data[key]).slice(0, 100).map(([date, v]) => ({
        date,
        open: +v['1. open'],
        high: +v['2. high'],
        low: +v['3. low'],
        close: +v['4. close'],
        volume: +v['5. volume']
      }));
    }, 3600);

    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'history failed' });
  }
});

app.get('/api/search/:keyword', async (req, res) => {
  try {
    const kw = req.params.keyword.toLowerCase();
    const cacheKey = `search:${kw}`;

    const data = await withCache(cacheKey, async () => {
      const x = await axios.get(BASE, {
        params: {
          function: 'SYMBOL_SEARCH',
          keywords: kw,
          apikey: KEY
        }
      });

      const m = x.data.bestMatches || [];
      return m.slice(0, 10).map(x => ({
        symbol: x['1. symbol'],
        name: x['2. name'],
        type: x['3. type'],
        region: x['4. region'],
        currency: x['8. currency']
      }));
    }, 3600);

    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'search failed' });
  }
});

app.get('/health', (_, res) => {
  res.json({ status: 'ok', service: 'market-data-service' });
});

app.listen(PORT, () => {
  console.log('market-data ->', PORT);
});
