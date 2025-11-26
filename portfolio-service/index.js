require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { randomUUID } = require('crypto');
const axios = require('axios');

const app = express();
const PORT = process.env.PORT || 3002;
const MARKET = process.env.MARKET_DATA_SERVICE_URL || 'http://localhost:3001';

app.use(cors());
app.use(express.json());

const portfolios = new Map();
const holdings = new Map();

const getPrice = async s => {
  const x = await axios.get(`${MARKET}/api/quote/${s}`);
  if (!x.data?.success) throw new Error('bad fetch');
  return x.data.data.price;
};

const calcMetrics = async pid => {
  const hs = [...holdings.values()].filter(h => h.portfolioId === pid);
  let totalVal = 0, totalCost = 0;
  const positions = [];

  for (const h of hs) {
    try {
      const p = await getPrice(h.symbol);
      const value = h.quantity * p;
      const cost = h.quantity * h.averagePrice;
      const diff = value - cost;
      const pct = cost > 0 ? ((diff / cost) * 100).toFixed(2) : '0';

      totalVal += value;
      totalCost += cost;

      positions.push({
        symbol: h.symbol,
        quantity: h.quantity,
        averagePrice: h.averagePrice,
        currentPrice: p,
        currentValue: value.toFixed(2),
        costBasis: cost.toFixed(2),
        gainLoss: diff.toFixed(2),
        gainLossPercent: `${pct}%`
      });
    } catch {
      console.log('metric fail for', h.symbol);
    }
  }

  const diff = totalVal - totalCost;
  const pct = totalCost > 0 ? ((diff / totalCost) * 100).toFixed(2) : '0';

  return {
    totalValue: totalVal.toFixed(2),
    totalCost: totalCost.toFixed(2),
    totalGainLoss: diff.toFixed(2),
    totalGainLossPercent: `${pct}%`,
    positions
  };
};

app.post('/api/portfolios', (req, res) => {
  try {
    const { name, description } = req.body;
    if (!name) return res.status(400).json({ success: false, error: 'name required' });

    const id = randomUUID();
    const p = {
      id,
      name,
      description: description || '',
      createdAt: new Date().toISOString()
    };
    portfolios.set(id, p);
    res.status(201).json({ success: true, data: p });
  } catch {
    res.status(500).json({ success: false, error: 'create fail' });
  }
});

app.get('/api/portfolios', (_, res) => {
  try {
    res.json({ success: true, data: [...portfolios.values()] });
  } catch {
    res.status(500).json({ success: false, error: 'get fail' });
  }
});

app.get('/api/portfolios/:id', async (req, res) => {
  try {
    const id = req.params.id;
    const p = portfolios.get(id);
    if (!p) return res.status(404).json({ success: false, error: 'not found' });

    const m = await calcMetrics(id);
    res.json({ success: true, data: { ...p, ...m } });
  } catch {
    res.status(500).json({ success: false, error: 'fetch fail' });
  }
});

app.post('/api/portfolios/:id/holdings', async (req, res) => {
  try {
    const id = req.params.id;
    const { symbol, quantity, price } = req.body;
    if (!portfolios.has(id)) return res.status(404).json({ success: false, error: 'no portfolio' });
    if (!symbol || !quantity || quantity <= 0) {
      return res.status(400).json({ success: false, error: 'invalid input' });
    }

    let p = price;
    if (!p) {
      try {
        p = await getPrice(symbol.toUpperCase());
      } catch {
        return res.status(400).json({ success: false, error: 'no price fetch, add manually' });
      }
    }

    const ex = [...holdings.values()].find(h => h.portfolioId === id && h.symbol === symbol.toUpperCase());
    if (ex) {
      const totalQ = ex.quantity + quantity;
      const totalC = (ex.quantity * ex.averagePrice) + (quantity * p);
      ex.quantity = totalQ;
      ex.averagePrice = totalC / totalQ;
      ex.updatedAt = new Date().toISOString();
      return res.json({ success: true, data: ex });
    }

    const hid = randomUUID();
    const h = {
      id: hid,
      portfolioId: id,
      symbol: symbol.toUpperCase(),
      quantity,
      averagePrice: p,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    holdings.set(hid, h);
    res.status(201).json({ success: true, data: h });
  } catch {
    res.status(500).json({ success: false, error: 'add fail' });
  }
});

app.get('/api/portfolios/:id/holdings', (req, res) => {
  try {
    const id = req.params.id;
    if (!portfolios.has(id)) return res.status(404).json({ success: false, error: 'no portfolio' });

    const hs = [...holdings.values()].filter(h => h.portfolioId === id);
    res.json({ success: true, data: hs });
  } catch {
    res.status(500).json({ success: false, error: 'fetch fail' });
  }
});

app.delete('/api/portfolios/:p/holdings/:h', (req, res) => {
  try {
    const { p, h } = req.params;
    if (!portfolios.has(p)) return res.status(404).json({ success: false, error: 'no portfolio' });
    if (!holdings.has(h)) return res.status(404).json({ success: false, error: 'no holding' });

    holdings.delete(h);
    res.json({ success: true, message: 'deleted' });
  } catch {
    res.status(500).json({ success: false, error: 'delete fail' });
  }
});

app.get('/health', (_, res) => {
  res.json({ status: 'ok', service: 'portfolio-service' });
});

app.listen(PORT, () => console.log('portfolio ->', PORT));
