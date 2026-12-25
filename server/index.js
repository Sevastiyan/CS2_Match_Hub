import express from 'express';
import { context, createServer, getServerPort, reddit } from '@devvit/web/server';
import { upgrade, getBoard, selectBoard, createBoard } from './tournaments.js';
import { today, importForm, importFixtures } from './matchdays.js';
import { syncDiscussion, removePost } from './discussions.js';
import { seriesForm, saveSeries, refreshSeries } from './updates.js';

async function requireModerator(_req, res, next) {
  const username = await reddit.getCurrentUsername();
  const subredditName = context.subredditName;
  if (!username || !subredditName) return res.status(403).json({ error: 'Moderator access required.' });
  const moderators = await reddit.getModerators({ subredditName, username, limit: 1 }).all();
  if (!moderators.some(mod => mod.username.toLowerCase() === username.toLowerCase())) {
    return res.status(403).json({ error: 'Moderator access required.' });
  }
  next();
}

const app = express();
app.use(express.json());

app.get('/api/board', getBoard);
app.post('/internal/upgrade', upgrade);
app.post('/internal/cron/pandascore', refreshSeries);
app.post('/internal/pandascore/form', requireModerator, seriesForm);
app.post('/internal/pandascore/save', requireModerator, saveSeries);
app.post('/internal/boards/select', selectBoard);
app.post('/internal/boards/create', requireModerator, createBoard);
app.post('/internal/matchday', today);
app.post('/internal/matchday/import', importForm);
app.post('/internal/matchday/save', requireModerator, importFixtures);
app.post('/internal/discussion', syncDiscussion);
app.post('/internal/delete', removePost);

createServer(app).listen(getServerPort());
