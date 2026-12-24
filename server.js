import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const INDEX_FILE = path.join(__dirname, 'index.html');
const MANIFEST_FILE = path.join(__dirname, 'manifest.json');
const SW_FILE = path.join(__dirname, 'sw.js');
const FIREBASE_SYNC_FILE = path.join(__dirname, 'public', 'firebase-sync.js');
const FIREBASE_CONFIG_FILE = path.join(__dirname, 'firebase-applet-config.json');
const IMAGES_DIR = path.join(__dirname, 'public', 'assets', 'images');

const ALLOWED_IMAGES = new Set([
  'Gemini_Generated_Image_0c5c8f708bca71e8.png',
  'icon-192.png',
  'icon-512.png',
  'icon-maskable-512.png',
  'apple-touch-icon.png',
]);

app.use((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return res.sendStatus(404);
  }
  if (req.path === '/favicon.ico') {
    res.type('image/png');
    res.set('Cache-Control', 'public, max-age=86400');
    return res.sendFile(path.join(IMAGES_DIR, 'icon-192.png'));
  }
  if (req.path === '/' || req.path === '/index.html') {
    res.set('Cache-Control', 'no-cache');
    return res.sendFile(INDEX_FILE);
  }
  if (req.path === '/manifest.json') {
    res.type('application/manifest+json');
    res.set('Cache-Control', 'no-cache');
    return res.sendFile(MANIFEST_FILE);
  }
  if (req.path === '/sw.js') {
    res.type('application/javascript');
    res.set('Service-Worker-Allowed', '/');
    res.set('Cache-Control', 'no-cache');
    return res.sendFile(SW_FILE);
  }
  if (req.path === '/firebase-sync.js' || req.path === '/public/firebase-sync.js') {
    res.type('application/javascript');
    res.set('Cache-Control', 'no-cache');
    return res.sendFile(FIREBASE_SYNC_FILE);
  }
  if (req.path === '/firebase-applet-config.json') {
    res.type('application/json');
    res.set('Cache-Control', 'no-cache');
    return res.sendFile(FIREBASE_CONFIG_FILE);
  }
  const imgMatch = req.path.match(/^\/(?:public\/)?assets\/images\/([a-zA-Z0-9._-]+\.png)$/);
  if (imgMatch && ALLOWED_IMAGES.has(imgMatch[1])) {
    res.type('image/png');
    res.set('Cache-Control', 'public, max-age=86400');
    return res.sendFile(path.join(IMAGES_DIR, imgMatch[1]));
  }
  return res.status(404).send('Not Found');
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Server listening on http://0.0.0.0:${PORT}`);
});
