// Extrae los pares Droga/Producto del PDF del vademécum de la Cámara de Tabaco
// y genera data/vademecum.json para el sitio.
//
// Uso (desde esta carpeta, una sola vez: npm install):
//   node extraer.mjs "C:\ruta\al\Vademecum_A4_doble.pdf"
//
// Formato del PDF: hojas A4 apaisadas con dos medias páginas (bloques). Cada bloque
// tiene el encabezado "Droga | Producto", filas y el número de página "N / Total".
// Orden de lectura: hoja por hoja, primero el bloque izquierdo de arriba abajo y
// después el derecho. Cada droga se empareja con el producto de su misma fila.
// No se corrige nada: se conservan ortografía, abreviaturas, "+", repetidos y vacíos.

import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const pdfPath = process.argv[2];
const salida = process.argv[3] || path.join(aqui, '..', '..', 'data', 'vademecum.json');
if (!pdfPath) { console.error('Falta la ruta del PDF.\nUso: node extraer.mjs <archivo.pdf> [salida.json]'); process.exit(1); }

const doc = await getDocument({ data: new Uint8Array(fs.readFileSync(pdfPath)), verbosity: 0 }).promise;
const W = (await doc.getPage(1)).getViewport({ scale: 1 }).width;
const errores = [];
const filas = [];          // [droga, producto]
const bloques = [];        // { pagina, filas } para el control

for (let n = 1; n <= doc.numPages; n++) {
  const page = await doc.getPage(n);
  const { items } = await page.getTextContent();
  // Cada media página: columnas detectadas por los encabezados "Droga" y "Producto".
  const heads = items.filter(i => i.str.trim() === 'Droga' || i.str.trim() === 'Producto');
  const headY = Math.max(...heads.map(i => i.transform[5]));
  const mitad = W / 2;
  for (const lado of ['izq', 'der']) {
    const enLado = i => (i.transform[4] < mitad) === (lado === 'izq');
    const hD = heads.find(i => i.str.trim() === 'Droga' && enLado(i));
    const hP = heads.find(i => i.str.trim() === 'Producto' && enLado(i));
    if (!hD || !hP) continue; // bloque vacío (última hoja)
    const xP = hP.transform[4];
    const pag = items.find(i => enLado(i) && /^\s*\d+\s*\/\s*\d+\s*$/.test(i.str));
    const pieY = pag ? pag.transform[5] : -Infinity;
    // Filas de datos: entre el encabezado y el pie
    const datos = items.filter(i => enLado(i) && i.str !== '' && i.transform[5] < headY - 2 && i.transform[5] > pieY + 2);
    const porY = new Map();
    for (const it of datos) {
      const y = Math.round(it.transform[5] * 2) / 2;
      if (!porY.has(y)) porY.set(y, []);
      porY.get(y).push(it);
    }
    const ys = [...porY.keys()].sort((a, b) => b - a);
    const filasBloque = [];
    for (const y of ys) {
      const its = porY.get(y).sort((a, b) => a.transform[4] - b.transform[4]);
      const celda = col => its.filter(col).map(i => i.str).join('').trim();
      const d = celda(i => i.transform[4] < xP - 1);
      const p = celda(i => i.transform[4] >= xP - 1);
      if (d === '' && p === '') continue;
      filasBloque.push([d, p, y]);
    }
    // Control: interlineado constante, sin huecos (una fila faltante dejaría un salto doble)
    for (let k = 1; k < filasBloque.length; k++) {
      const paso = filasBloque[k - 1][2] - filasBloque[k][2];
      if (paso > 15 || paso < 8) errores.push(`Hoja ${n} ${lado}: salto de ${paso.toFixed(1)} entre filas ${k} y ${k + 1}`);
    }
    bloques.push({ pagina: pag ? pag.str.trim() : `hoja ${n} ${lado}`, filas: filasBloque.length });
    for (const [d, p] of filasBloque) filas.push([d, p]);
  }
}

const vaciasD = filas.filter(f => f[0] === '').length;
const vaciasP = filas.filter(f => f[1] === '').length;
const out = {
  fuente: path.basename(pdfPath),
  generado: new Date().toISOString().slice(0, 10),
  total: filas.length,
  columnas: ['droga', 'producto'],
  filas,
};
fs.mkdirSync(path.dirname(salida), { recursive: true });
fs.writeFileSync(salida, JSON.stringify(out).replace(/\],\[/g, '],\n['), 'utf8');

const tam = bloques.map(b => b.filas);
console.log(`Hojas: ${doc.numPages} · bloques: ${bloques.length} · filas: ${filas.length}`);
console.log(`Filas por bloque: ${[...new Set(tam)].map(t => `${t} (×${tam.filter(x => x === t).length})`).join(', ')}`);
console.log(`Droga vacía: ${vaciasD} · Producto vacío: ${vaciasP}`);
console.log(`Primera: ${filas[0]?.join(' | ')}  ·  Última: ${filas.at(-1)?.join(' | ')}`);
if (errores.length) { console.error('ATENCIÓN:\n' + errores.join('\n')); process.exitCode = 2; }
console.log(`Guardado en ${salida}`);
