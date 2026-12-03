// Extrae el vademécum ambulatorio de APTM (PDF "Normas APTM - Vademecum") y genera
// data/vademecum-aptm.json para el sitio.
//
// Uso (desde esta carpeta, una sola vez: npm install):
//   node extraer-aptm.mjs "C:\ruta\al\Normas APTM - Vademecum.pdf"
//
// El PDF es una tabla de 4 columnas (Grupo | Acción terapéutica | Monodrogas | Marcas
// comerciales) con celdas combinadas. Las celdas se reconstruyen con los bordes
// dibujados en el PDF:
//   - Cada celda de "Marcas comerciales" es una fila del listado (Producto).
//   - Su Droga es la celda de "Monodrogas" que la abarca. Si una página empieza con
//     marcas sin monodroga, siguen siendo de la monodroga de la página anterior.
//   - Filas donde Monodroga y Marca están unidas ("Prescriptos Por Especialistas…",
//     "Ver Antibióticos"…): Droga = la acción terapéutica, Producto = ese texto.
//   - Filas que ocupan todo el ancho: Droga vacía, Producto = el texto.
// APTM no informa presentación: queda vacía. No se corrige ortografía ni abreviaturas.

import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const pdfPath = process.argv[2];
const salida = process.argv[3] || path.join(aqui, '..', '..', 'data', 'vademecum-aptm.json');
if (!pdfPath) { console.error('Falta la ruta del PDF.\nUso: node extraer-aptm.mjs <archivo.pdf> [salida.json]'); process.exit(1); }

// Bordes verticales de la tabla (pt): Grupo | Acción | Monodroga | Marca
const X = { grupo: 32, accion: 123, mono: 220, marca: 329, fin: 534 };
const PROBE = { accion: 170, mono: 275, marca: 430 };

const doc = await getDocument({ data: new Uint8Array(fs.readFileSync(pdfPath)), verbosity: 0 }).promise;
const filas = [];
const avisos = [];
let monoPrevia = '';

/** Líneas de texto de una celda, de arriba abajo: [{ s, x0, x1 }]. */
function lineas(items) {
  const ls = [];
  for (const it of [...items].sort((a, b) => b.y - a.y || a.x - b.x)) {
    const l = ls.find(l => Math.abs(l.y - it.y) < 2);
    if (l) l.its.push(it); else ls.push({ y: it.y, its: [it] });
  }
  return ls.map(l => {
    let s = '', fin = null;
    const its = l.its.sort((a, b) => a.x - b.x);
    for (const it of its) {
      s += (fin !== null && it.x - fin > 1 && !s.endsWith(' ') ? ' ' : '') + it.s;
      fin = it.x + it.w;
    }
    return { s: s.replace(/\s+/g, ' ').trim(), x0: its[0].x, x1: fin };
  }).filter(l => l.s);
}

/** Une las líneas de una celda; una línea que termina en "-" sigue sin espacio. */
const juntar = ls => ls.reduce((out, l) => (!out ? l.s : /\S-$/.test(out) ? out + l.s : out + ' ' + l.s), '');
const unir = items => juntar(lineas(items));

/**
 * Celda de marcas con varias líneas: una línea es continuación de la anterior solo si
 * su primera palabra no entraba en el renglón de arriba (Word la pasó de línea).
 * Si entraba, son marcas distintas apiladas en la misma celda → filas separadas.
 */
function marcas(items, bordeDer) {
  const ls = lineas(items);
  const grupos = [];
  for (const l of ls) {
    const prev = grupos.at(-1)?.at(-1);
    if (prev) {
      const palabra = l.s.split(' ')[0];
      const anchoPalabra = (l.x1 - l.x0) * palabra.length / l.s.length;
      const cabia = prev.x1 + 3 + anchoPalabra < bordeDer - 5;
      if (!cabia || prev.s.endsWith('-') || prev.s.endsWith('/')) { grupos.at(-1).push(l); continue; }
    }
    grupos.push([l]);
  }
  return grupos.map(juntar);
}

for (let n = 1; n <= doc.numPages; n++) {
  const page = await doc.getPage(n);
  const { items } = await page.getTextContent();
  const ol = await page.getOperatorList();
  const R = [];
  ol.fnArray.forEach((f, i) => {
    if (f !== OPS.constructPath) return;
    const [ops, args] = ol.argsArray[i];
    for (let k = 0, a = 0; k < ops.length; k++) {
      if (ops[k] === OPS.rectangle) { R.push(args.slice(a, a + 4)); a += 4; }
      else if (ops[k] === OPS.closePath) { /* sin argumentos */ }
      else a += 2;
    }
  });
  const H = R.filter(r => r[3] < 2 && r[2] > 3).map(r => ({ y: r[1] + r[3] / 2, x0: r[0], x1: r[0] + r[2] }));
  const V = R.filter(r => r[2] < 2 && r[3] > 3).map(r => ({ x: r[0] + r[2] / 2, y0: r[1], y1: r[1] + r[3] }));

  // Encabezado de la tabla (solo hoja 1) y número de página quedan afuera.
  const encabezado = n === 1 ? (items.find(i => i.str.trim() === 'Monodrogas')?.transform[5] ?? Infinity) - 8 : Infinity;
  const T = items.filter(i => i.str.trim() && i.transform[5] > 70 && i.transform[5] < encabezado)
    .map(i => ({ s: i.str, x: i.transform[4], y: i.transform[5], w: i.width }));

  // Marco de la tabla: la primera y la última fila de cada hoja usan el borde exterior.
  const techo = Math.max(...V.map(v => v.y1)), piso = Math.min(...V.map(v => v.y0));
  const bandas = px => {
    const ys = [techo, piso, ...H.filter(h => h.x0 - 1 <= px && px <= h.x1 + 1).map(h => h.y)].sort((a, b) => b - a);
    const u = ys.filter((y, k) => k === 0 || ys[k - 1] - y > 1.5);
    return u.slice(1).map((lo, k) => ({ hi: u[k], lo }));
  };
  const hayVertical = (x, y) => V.some(v => Math.abs(v.x - x) < 3 && v.y0 - 0.5 <= y && y <= v.y1 + 0.5);
  const en = (b, x0, x1) => T.filter(t => t.y < b.hi && t.y > b.lo && t.x >= x0 - 3 && t.x < x1 - 3);
  const bandaEn = (lista, y) => lista.find(b => b.lo < y && y < b.hi);

  const bMono = bandas(PROBE.mono), bAcc = bandas(PROBE.accion);
  for (const b of bandas(PROBE.marca)) {
    const ym = (b.hi + b.lo) / 2;
    // Algunas celdas no tienen dibujado el borde entre Monodroga y Marca: si hay texto
    // alineado al margen izquierdo de la columna de marcas, igual son dos celdas.
    const sepMarca = hayVertical(X.marca, ym) || T.some(t => t.y < b.hi && t.y > b.lo && Math.abs(t.x - (X.marca + 3.6)) < 1.5);
    const sepMono = hayVertical(X.mono, ym);
    if (!sepMarca && !sepMono && !hayVertical(X.accion, ym)) {
      // Fila de ancho completo
      const p = unir(en(b, X.grupo, X.fin + 10));
      if (p) filas.push(['', p, '']);
      continue;
    }
    if (!sepMarca) {
      // Monodroga y marca unidas: la droga es la acción terapéutica
      const p = unir(en(b, X.mono, X.fin + 10));
      if (!p) continue;
      const ba = bandaEn(bAcc, ym);
      const d = ba ? unir(en(ba, X.accion, X.mono)) : '';
      if (!d) avisos.push(`Hoja ${n}: "${p}" sin acción terapéutica`);
      filas.push([d, p, '']);
      continue;
    }
    const ps = marcas(en(b, X.marca, X.fin + 10), X.fin);
    if (!ps.length) continue;
    const bm = bandaEn(bMono, ym);
    let d = bm ? unir(en(bm, X.mono, X.marca)) : '';
    if (!d) {
      d = monoPrevia;
      avisos.push(`Hoja ${n}: "${ps[0]}" continúa la monodroga anterior "${d}"`);
    }
    if (ps.length > 1) avisos.push(`Hoja ${n}: celda con ${ps.length} marcas apiladas: ${ps.join(' | ')}`);
    monoPrevia = d;
    for (const p of ps) filas.push([d, p, '']);
  }
  // Texto que no cayó en ninguna celda: avisar
  const usados = new Set();
  for (const b of bandas(PROBE.marca)) en(b, X.mono, X.fin + 10).forEach(t => usados.add(t));
  const sueltos = T.filter(t => t.x >= X.mono - 3 && !usados.has(t));
  if (sueltos.length) avisos.push(`Hoja ${n}: texto fuera de celda: ${sueltos.map(t => t.s).join(' | ')}`);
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

console.log(`Hojas: ${doc.numPages} · filas: ${filas.length}`);
console.log(`Droga vacía: ${filas.filter(f => !f[0]).length}`);
console.log(`Primera: ${filas[0]?.join(' | ')}\nÚltima:  ${filas.at(-1)?.join(' | ')}`);
if (avisos.length) console.log('Revisar:\n' + avisos.join('\n'));
console.log(`Guardado en ${salida}`);
