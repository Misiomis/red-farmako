// Extrae las filas Droga / Producto / Presentación del PDF del vademécum de la
// Cámara de Tabaco y genera data/vademecum-camara-tabaco.json para el sitio.
//
// Uso (desde esta carpeta, una sola vez: npm install):
//   node extraer.mjs "C:\ruta\al\Vademecum_A4_doble.pdf"
//
// Formato del PDF: hojas A4 apaisadas con dos bloques (izquierdo y derecho). Cada
// bloque tiene el encabezado "Droga | Producto | Presentación" y filas debajo.
// Orden de lectura: hoja por hoja, primero el bloque izquierdo completo de arriba
// abajo y después el derecho. Si un texto ocupa dos líneas dentro de su celda
// (la segunda línea queda más pegada que la fila siguiente), se une con un espacio.
// No se corrige nada: se conservan ortografía, abreviaturas, repetidos y vacíos.

import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const pdfPath = process.argv[2];
const salida = process.argv[3] || path.join(aqui, '..', '..', 'data', 'vademecum-camara-tabaco.json');
if (!pdfPath) { console.error('Falta la ruta del PDF.\nUso: node extraer.mjs <archivo.pdf> [salida.json]'); process.exit(1); }

const COLS = ['Droga', 'Producto', 'Presentación'];
const SALTO_LINEA = 10;    // < 10 pt entre líneas: misma celda (≈8,7) · fila nueva ≈11,6

const doc = await getDocument({ data: new Uint8Array(fs.readFileSync(pdfPath)), verbosity: 0 }).promise;
const W = (await doc.getPage(1)).getViewport({ scale: 1 }).width;
const errores = [];
const filas = [];          // [droga, producto, presentación]
const bloques = [];        // { hoja, lado, filas, unidas }
let unidas = 0;

for (let n = 1; n <= doc.numPages; n++) {
  const { items } = await (await doc.getPage(n)).getTextContent();
  const heads = items.filter(i => COLS.includes(i.str.trim()));
  if (!heads.length) { errores.push(`Hoja ${n}: sin encabezados`); continue; }
  const headY = Math.max(...heads.map(i => i.transform[5]));
  for (const lado of ['izq', 'der']) {
    const enLado = i => (i.transform[4] < W / 2) === (lado === 'izq');
    const xs = COLS.map(c => heads.find(i => i.str.trim() === c && enLado(i))?.transform[4]);
    if (xs.some(x => x === undefined)) continue; // bloque sin encabezado
    const col = x => (x >= xs[2] - 1 ? 2 : x >= xs[1] - 1 ? 1 : 0);
    const datos = items.filter(i => enLado(i) && i.str.trim() !== '' && i.transform[5] < headY - 2);

    // Líneas: elementos con la misma altura
    const porY = new Map();
    for (const it of datos) {
      const y = Math.round(it.transform[5] * 2) / 2;
      if (!porY.has(y)) porY.set(y, []);
      porY.get(y).push(it);
    }
    const ys = [...porY.keys()].sort((a, b) => b - a);
    const filasBloque = [];
    let yPrev = null, nUnidas = 0;
    for (const y of ys) {
      const its = porY.get(y).sort((a, b) => a.transform[4] - b.transform[4]);
      const celdas = [0, 1, 2].map(c => its.filter(i => col(i.transform[4]) === c).map(i => i.str).join('').replace(/\s+/g, ' ').trim());
      const continua = yPrev !== null && yPrev - y < SALTO_LINEA;
      if (continua) {
        const f = filasBloque.at(-1);
        celdas.forEach((t, c) => { if (t) f[c] = f[c] ? f[c] + ' ' + t : t; });
        nUnidas++;
      } else {
        // Fila normal ≈11,6; ≈20,3 si el otro bloque tiene un texto en dos líneas
        // a esa altura (ambos bloques comparten el alto de fila). Más que eso: revisar.
        if (yPrev !== null && yPrev - y > 22) errores.push(`Hoja ${n} ${lado}: salto de ${(yPrev - y).toFixed(1)} antes de "${celdas.join(' | ')}"`);
        filasBloque.push([...celdas, y]);
      }
      yPrev = y;
    }
    bloques.push({ hoja: n, lado, filas: filasBloque.length, unidas: nUnidas });
    unidas += nUnidas;
    for (const [d, p, pr] of filasBloque) filas.push([d, p, pr]);
  }
}

const out = {
  fuente: path.basename(pdfPath),
  generado: new Date().toISOString().slice(0, 10),
  total: filas.length,
  columnas: ['droga', 'producto', 'presentacion'],
  filas,
};
fs.mkdirSync(path.dirname(salida), { recursive: true });
fs.writeFileSync(salida, JSON.stringify(out).replace(/\],\[/g, '],\n['), 'utf8');

const tam = bloques.map(b => b.filas);
console.log(`Hojas: ${doc.numPages} · bloques: ${bloques.length} · filas: ${filas.length}`);
console.log(`Filas por bloque: ${[...new Set(tam)].map(t => `${t} (×${tam.filter(x => x === t).length})`).join(', ')}`);
console.log(`Textos en dos líneas unidos: ${unidas}`);
console.log(`Vacíos → droga: ${filas.filter(f => !f[0]).length} · producto: ${filas.filter(f => !f[1]).length} · presentación: ${filas.filter(f => !f[2]).length}`);
console.log(`Primera: ${filas[0]?.join(' | ')}\nÚltima:  ${filas.at(-1)?.join(' | ')}`);
if (errores.length) { console.error('ATENCIÓN:\n' + errores.join('\n')); process.exitCode = 2; }
console.log(`Guardado en ${salida}`);
