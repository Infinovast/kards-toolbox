import assert from 'node:assert/strict';
import { cardHistory } from './cardHistory';

const v55CardIds = [
  'queens_own',
  '3rd_morskoi_pekhoty',
  'repel_the_attack',
  'form_battle_line',
  'out_of_the_sun',
  'rally_caledonia',
  '1st_airborne',
  'm24_chaffee',
  'sb2c_helldiver',
  'a5m4_claude',
  '73e_rgiment_dinfanterie',
  'commandos_kieffer',
];

for (const cardId of v55CardIds) {
  assert.ok(cardHistory(cardId).some(version => version.version === '2026年12月'), `${cardId} should have its v55-era history`);
}

console.log(`Card history indexes all ${v55CardIds.length} latest balance-change cards`);
