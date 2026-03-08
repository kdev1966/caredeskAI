const XLSX = require('xlsx');
const wb = XLSX.readFile('C:/Users/SERVEUR/Desktop/Tauri_Projects/liste_amm.xls');
const ws = wb.Sheets[wb.SheetNames[0]];
const data = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
const headers = data[0];
const rows = data.slice(1);
const total = rows.length;

console.log('=== COLONNES DU FICHIER AMM (' + headers.length + ' colonnes, ' + total + ' lignes) ===\n');

headers.forEach(function(h, idx) {
  var filled = rows.filter(function(r) { return String(r[idx] || '').trim().length > 0; }).length;
  var pct = Math.round(filled / total * 100);
  var sample1 = String(rows[0][idx] || '').substring(0, 100);
  var sample2 = String(rows[3][idx] || '').substring(0, 100);
  console.log(pct + '%\t[' + h + ']');
  if (sample1) console.log('\t  ex1: ' + sample1);
  if (sample2 && sample2 !== sample1) console.log('\t  ex2: ' + sample2);
  console.log();
});
