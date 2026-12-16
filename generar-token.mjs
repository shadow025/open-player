// Genera el developer token de Apple Music (válido ~6 meses).
// Requisitos: cuenta de Apple Developer y una llave de MusicKit (.p8).
// Instalar:  npm install jsonwebtoken
// Uso:       node generar-token.mjs TEAM_ID KEY_ID ruta/AuthKey_XXXX.p8

import { readFileSync } from 'node:fs';
import jwt from 'jsonwebtoken';

const [teamId, keyId, keyPath] = process.argv.slice(2);

if (!keyPath) {
  console.log('Uso: node generar-token.mjs TEAM_ID KEY_ID AuthKey_XXXX.p8');
  process.exit(1);
}

const token = jwt.sign({}, readFileSync(keyPath), {
  algorithm: 'ES256',
  expiresIn: '180d',
  issuer: teamId,
  header: { alg: 'ES256', kid: keyId }
});

console.log(token);
