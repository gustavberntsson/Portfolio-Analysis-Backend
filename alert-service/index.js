require('dotenv').config();
const express = require('express');
const cors = require('cors');
const axios = require('axios');
const cron = require('node-cron');
const { randomUUID } = require('crypto');

const app = express();
const PORT = process.env.PORT || 3003;
const API = process.env.MARKET_DATA_SERVICE_URL || 'http://localhost:3001';
const INTERVAL = process.env.CHECK_INTERVAL || '*/5 * * * *';

app.use(cors());
app.use(express.json());

// quick memory storage
const alerts = new Map();
const logs = [];

const TYPES = {
  ABOVE: 'above',
  BELOW: 'below',
  CHANGE_PERCENT: 'change_percent'
};

const getPrice = async symbol => {
  try {
    const r = await axios.get(`${API}/api/quote/${symbol}`);
    if (!r.data.success) throw new Error();
    return {
      price: r.data.data.price,
      change: r.data.data.change,
      changePercent: r.data.data.changePercent
    };
  } catch (e) {
    console.error(`price error ${symbol}:`, e.message);
    return null;
  }
};

const shouldFire = (alert, price, chgPercent) => {
  switch (alert.type) {
    case TYPES.ABOVE: return price >= alert.targetPrice;
    case TYPES.BELOW: return price <= alert.targetPrice;
    case TYPES.CHANGE_PERCENT:
      return Math.abs(parseFloat(chgPercent.replace('%', ''))) >= alert.changeThreshold;
    default: return false;
  }
};

const makeMsg = (a, p) => {
  if (a.type === TYPES.ABOVE) return `${a.symbol} is ${p.price} > ${a.targetPrice}`;
  if (a.type === TYPES.BELOW) return `${a.symbol} is ${p.price} < ${a.targetPrice}`;
  if (a.type === TYPES.CHANGE_PERCENT) return `${a.symbol} changed ${p.changePercent} (limit ${a.changeThreshold}%)`;
  return `Alert fired for ${a.symbol}`;
};

const runAlerts = async () => {
  console.log(`check ${alerts.size} alerts...`);

  for (const [id, a] of alerts) {
    if (!a.active) continue;

    const p = await getPrice(a.symbol);
    if (!p) continue;

    if (shouldFire(a, p.price, p.changePercent)) {
      console.log(`hit: ${a.symbol}`);

      const note = {
        alertId: a.id,
        symbol: a.symbol,
        type: a.type,
        currentPrice: p.price,
        targetPrice: a.targetPrice,
        changePercent: p.changePercent,
        message: makeMsg(a, p),
        triggeredAt: new Date().toISOString()
      };

      logs.unshift(note);
      if (logs.length > 100) logs.pop();
      if (!a.recurring) a.active = false;
    }
  }
};

app.post('/api/alerts', (req, res) => {
  try {
    const { symbol, type, targetPrice, changeThreshold, recurring } = req.body;
    if (!symbol || !type)
      return res.status(400).json({ success: false, error: 'symbol + type required' });

    if (type === TYPES.CHANGE_PERCENT && !changeThreshold)
      return res.status(400).json({ success: false, error: 'changeThreshold required' });

    if ((type === TYPES.ABOVE || type === TYPES.BELOW) && !targetPrice)
      return res.status(400).json({ success: false, error: 'targetPrice required' });

    const id = randomUUID();
    const a = {
      id,
      symbol: symbol.toUpperCase(),
      type,
      targetPrice: targetPrice ?? null,
      changeThreshold: changeThreshold ?? null,
      recurring: recurring ?? false,
      active: true,
      createdAt: new Date().toISOString()
    };

    alerts.set(id, a);
    res.status(201).json({ success: true, data: a });
  } catch {
    res.status(500).json({ success: false, error: 'create failed' });
  }
});

app.get('/api/alerts', (req, res) => {
  try {
    const { active } = req.query;
    let out = [...alerts.values()];
    if (active !== undefined) out = out.filter(x => x.active === (active === 'true'));
    res.json({ success: true, data: out });
  } catch {
    res.status(500).json({ success: false, error: 'fetch failed' });
  }
});

app.get('/api/alerts/:id', (req, res) => {
  const a = alerts.get(req.params.id);
  if (!a) return res.status(404).json({ success: false, error: 'not found' });
  res.json({ success: true, data: a });
});

app.patch('/api/alerts/:id', (req, res) => {
  const a = alerts.get(req.params.id);
  if (!a) return res.status(404).json({ success: false, error: 'not found' });
  if (req.body.active !== undefined) a.active = req.body.active;
  res.json({ success: true, data: a });
});

app.delete('/api/alerts/:id', (req, res) => {
  if (!alerts.has(req.params.id))
    return res.status(404).json({ success: false, error: 'not found' });
  alerts.delete(req.params.id);
  res.json({ success: true, message: 'deleted' });
});

app.get('/api/notifications', (req, res) => {
  const limit = parseInt(req.query.limit || 50);
  res.json({ success: true, data: logs.slice(0, limit), total: logs.length });
});

app.post('/api/alerts/check', async (_, res) => {
  await runAlerts();
  res.json({ success: true, message: 'check ok', triggeredCount: logs.length });
});

app.get('/health', (_, res) => {
  res.json({
    status: 'up',
    service: 'alert-service',
    activeAlerts: [...alerts.values()].filter(x => x.active).length,
    totalAlerts: alerts.size,
    notifications: logs.length
  });
});

cron.schedule(INTERVAL, async () => {
  console.log('cron run');
  await runAlerts();
});

app.listen(PORT, () => {
  console.log(`alert-service → ${PORT}`);
  console.log(`interval → ${INTERVAL}`);
});
